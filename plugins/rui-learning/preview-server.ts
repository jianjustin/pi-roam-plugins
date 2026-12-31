import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { allow, constant, deny, forbidden, uuidv7, withTicks, Workspace, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { BoardKind, type ItemId, type NewItem } from "@earendil-works/pi-roam/v1/canvas";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { LearningPreview, type Preview, type PreviewPlan, type PreviewProject } from "./preview-contract.ts";
import { INTERVIEW_VARIANT, STAGES } from "./preview-sample.ts";
import { createSession, isProject, projectLocation, type Scope } from "./session.ts";

const PROJECT_ID = "ai-returns-preview";
const projectBase = (folder: string) => join(folder, "projects", PROJECT_ID);
const recordPath = (folder: string) => join(projectBase(folder), "project", "learning.json");

async function readJson<T>(path: string): Promise<T | undefined> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

async function writeJson(path: string, value: unknown) {
  const temp = `${path}.${uuidv7()}.tmp`;
  await writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  await rename(temp, path);
}

export const readPreviewProject = (folder: string) => readJson<PreviewProject>(recordPath(folder));

async function snapshot(folder: string): Promise<Preview> {
  const active = await readPreviewProject(folder);
  return {
    folder: join(projectBase(folder), "project"), active,
    draft: active ? undefined : await readJson<PreviewPlan>(join(projectBase(folder), "draft.json")),
  };
}

function current(preview: Preview, stage?: number): PreviewProject {
  const active = preview.active;
  if (!active) throw new Error("请先确认项目");
  if (stage !== undefined && stage > active.current) throw new Error("请先交付上一项里程碑，解锁当前任务");
  return active;
}

function scenarioFor(stage: number, id: string) {
  const scenario = STAGES[stage]?.scenarios.find((item) => item.id === id);
  if (!scenario) throw new Error("请选择本里程碑的走查场景");
  return scenario;
}

function checkPlan(plan: PreviewPlan): PreviewPlan {
  const clean = { title: plan.title.trim(), goal: plan.goal.trim(), outcome: plan.outcome.trim(), milestones: plan.milestones.map((name) => name.trim()) };
  if (!clean.title || !clean.goal || !clean.outcome || clean.milestones.some((name) => !name)) throw new Error("请填写项目、目标、成果和三个里程碑的名称");
  return clean;
}

export function servePreview(host: FacetHost<PiRoamPrincipal>) {
  const pending = new Map<string, Promise<unknown>>();
  // Serialize writes across visitors to the same folder. Never overwrite another stage's saved evidence.
  async function update<T>(folder: string, operation: (preview: Preview) => Promise<T>): Promise<T> {
    const result = (pending.get(folder) ?? Promise.resolve()).catch(() => undefined).then(async () => operation(await snapshot(folder)));
    pending.set(folder, result);
    try {
      return await result;
    } finally {
      if (pending.get(folder) === result) pending.delete(folder);
    }
  }

  host.serve(LearningPreview, ({ project }, principal) => {
    if (principal.kind !== "person") throw forbidden("Learning preview is available to people only");
    const { person } = principal;
    const folderFor = async (ctx: Scope, write = false) => {
      if (!await isProject(project, ctx)) throw forbidden("请从 Learning 项目打开试用");
      if (write) {
        const workspace = await ctx.get(Workspace, { workspace: project });
        if (!workspace.makes?.value.includes(SessionWorkspace.name)) throw forbidden("当前账号没有在此项目创建会话的权限");
      }
      const { location } = await projectLocation(project, ctx);
      const local = await ctx.get(OneThing, { kind: ThisDevice.name });
      if (location.machine !== local.thing.value) throw forbidden("试用版仅支持绑定到此设备本地目录的项目");
      return location.folder;
    };
    const persist = async (folder: string, active: PreviewProject): Promise<Preview> => {
      await writeJson(recordPath(folder), active);
      return { folder: active.folder, active };
    };
    return {
      load: async (_args, ctx) => snapshot(await folderFor(ctx)),
      saveDraft: async (plan, ctx) => {
        const folder = await folderFor(ctx, true);
        return update(folder, async (preview) => {
          if (preview.active) return preview;
          const draft = checkPlan(plan);
          await mkdir(projectBase(folder), { recursive: true });
          await writeJson(join(projectBase(folder), "draft.json"), draft);
          return { ...preview, draft };
        });
      },
      confirm: async (plan, ctx) => {
        const folder = await folderFor(ctx, true);
        return update(folder, async (preview) => {
          if (preview.active) return preview;
          await mkdir(preview.folder, { recursive: true });
          return persist(folder, {
            id: PROJECT_ID, folder: preview.folder, plan: checkPlan(plan), current: 0, completed: false, records: [], canvases: [],
          });
        });
      },
      canvas: async ({ stage }, ctx) => {
        const folder = await folderFor(ctx, true);
        return update(folder, async (preview) => {
          const active = current(preview, stage);
          const existing = active.canvases.find((item) => item.stage === stage);
          if (existing) {
            const workspace = await ctx.get(Workspace, { workspace: existing.session });
            if (!workspace.info.value.present) throw forbidden("当前账号无法打开此里程碑的私有会话");
            return { session: existing.session, board: existing.board };
          }
          const { location } = await projectLocation(project, ctx);
          const session = await createSession(person, project, `${active.plan.milestones[stage]} · 导学`, null, ctx, {
            kind: "folder", location: { machine: location.machine, folder: preview.folder },
          });
          const things = await ctx.get(Things, {});
          const { thing: board } = await makeThing(things, BoardKind, {
            workspace: session, name: `${active.plan.milestones[stage]} · 系统图`, input: {}, by: { kind: "person", person },
          }, ctx);
          const drawing = withTicks(await ctx.get(BoardKind.contract, { workspace: session, thing: board }), "draw");
          if (!drawing) throw forbidden("这个会话的画布无法编辑");
          await drawing.add({ items: diagram(stage) }, ctx);
          await persist(folder, { ...active, canvases: [...active.canvases, { stage, session, board }] });
          return { session, board };
        });
      },
      savePrediction: async (entry, ctx) => {
        const folder = await folderFor(ctx, true);
        return update(folder, async (preview) => {
          const active = current(preview, entry.stage);
          if (active.completed || active.current !== entry.stage) return preview;
          scenarioFor(entry.stage, entry.scenario);
          const prediction = entry.prediction.trim();
          if (!prediction) throw new Error("请先写下你的预测");
          return persist(folder, { ...active, walkthroughDraft: { ...entry, prediction } });
        });
      },
      saveEvidence: async (entry, ctx) => {
        const folder = await folderFor(ctx, true);
        return update(folder, async (preview) => {
          const active = current(preview, entry.stage);
          const scenario = scenarioFor(entry.stage, entry.scenario);
          const prediction = entry.prediction.trim();
          const tradeoff = entry.tradeoff.trim();
          const observation = entry.observation?.trim() || undefined;
          if (!prediction || !tradeoff || (entry.kind === "experiment" && !observation)) throw new Error("请填写预测、设计取舍。运行实验还需要实际观察");
          const found = active.canvases.find((item) => item.stage === entry.stage);
          const canvas = found && { session: found.session, board: found.board };
          const details = { ...entry, prediction, tradeoff, observation, result: scenario.after, canvas };
          const last = active.records.at(-1);
          if (last && JSON.stringify({ ...details, at: last.at }) === JSON.stringify(last)) return preview;
          const record = { ...details, at: new Date().toISOString() };
          const draft = active.walkthroughDraft;
          const walkthroughDraft = draft?.stage === entry.stage && draft.scenario === entry.scenario ? undefined : draft;
          return persist(folder, { ...active, walkthroughDraft, records: [...active.records, record] });
        });
      },
      advance: async ({ stage }, ctx) => {
        const folder = await folderFor(ctx, true);
        return update(folder, async (preview) => {
          const active = current(preview, stage);
          if (active.current !== stage || active.completed) return preview;
          if (!active.records.some((item) => item.stage === stage && item.kind !== "pending")) throw new Error("请先保存本阶段已完成的走查或运行实验");
          const next = { ...active, walkthroughDraft: undefined };
          return persist(folder, stage < STAGES.length - 1 ? { ...next, current: stage + 1 } : { ...next, completed: true });
        });
      },
      practice: async ({ talk, reply }, ctx) => {
        const folder = await folderFor(ctx, true);
        return update(folder, async (preview) => {
          const active = current(preview);
          if (!active.completed) throw new Error("请先交付三个里程碑");
          const summary = talk.trim();
          const answer = reply?.trim();
          if (!summary || (reply !== undefined && !answer)) throw new Error("请输入自己的讲解和作答");
          const evidence = active.records.filter((item) => item.kind !== "pending");
          const citations = STAGES.flatMap((_stage, index) => {
            const item = evidence.findLast((record) => record.stage === index);
            return item ? [`${active.plan.milestones[index]}（${scenarioFor(index, item.scenario).label}）：${item.observation ?? item.result}`] : [];
          }).join("\n");
          const feedback = answer ? `按保存的证据复盘你的回答。先讲适用渠道与生效时间，再说明为什么冲突时停止自动答复。说清人工应看到哪两条依据，以及你在哪次走查验证了分流。\n${citations}`.slice(0, 6000) : undefined;
          return persist(folder, { ...active, interview: { talk: summary, variant: INTERVIEW_VARIANT, reply: answer, feedback } });
        });
      },
    };
  }, { admit: ({ project }, principal) => constant(principal.kind === "person" ? allow({ project }) : deny("people only")) });
}

function diagram(stage: number): NewItem[] {
  const items: NewItem[] = [];
  const id = () => uuidv7() as ItemId;
  const colors = ["gray", "blue", "violet"] as const;
  STAGES[stage]?.diagram.forEach((lane, column) => {
    const x = 18 + column * 228;
    const color = colors[column] ?? "ink";
    lane.forEach((text, row) => {
      const y = 16 + row * 76;
      if (row > 0) {
        items.push({ id: id(), x, y, w: 205, h: 58, rotation: 0, style: { color, stroke: "thin", fill: "tint" }, body: { kind: "rect" } });
        if (row > 1) items.push({ id: id(), x: x + 102, y: y - 18, w: 1, h: 17, rotation: 0, style: { color, stroke: "thin", fill: "none" }, body: { kind: "line", x1: 0, y1: 0, x2: 0, y2: 1, arrow: "end" } });
      }
      items.push({ id: id(), x: x + 9, y: y + (row ? 8 : 1), w: 187, h: row ? 43 : 48, rotation: 0, style: { color: "ink", stroke: "thin", fill: "none" }, body: { kind: "text", size: row ? 15 : 20, text } });
    });
  });
  return items;
}
