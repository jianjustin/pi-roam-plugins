import { allow, constant, defineFacet, deny, sessionOf, uuidv7, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ServerRuntime, serveSelections } from "@earendil-works/pi-roam/v1/server";
import type { Ctx, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { Brain, Learning, type CourseState, type Draft, type Snapshot } from "./contract.ts";
import { HandoutEngine } from "./handout.ts";
import { classPrompt, goalPrompt, parseGoals, parseOutline, parseReview, reviewPrompt, sidecarPrompt } from "./protocol.ts";
import { LearningFiles } from "./files.ts";
import { advance as advanceState, isLocked, lessonKey, recordReview } from "./workflow.ts";
import { createSession, hasUserInput, latestAnswer, projectFolder, sendToSession } from "./session.ts";
import { serveStore, decode, empty, Store } from "./store.ts";
import { readPreviewProject, servePreview } from "./preview-server.ts";
import { STAGES } from "./preview-sample.ts";

type Scope = Ctx<PiRoamPrincipal>;
type StoreClient = {
  load: (args: { project: WorkspaceId }, ctx: Scope) => Promise<string>;
  save: (args: { project: WorkspaceId; data: string }, ctx: Scope) => Promise<null>;
};

async function readSnapshot(store: StoreClient, project: WorkspaceId, ctx: Scope): Promise<Snapshot> {
  const folder = await projectFolder(project, ctx);
  const files = new LearningFiles(folder);
  const fromFiles = await files.snapshot();
  const cached = decode(await store.load({ project }, ctx));
  if (JSON.stringify(cached) !== JSON.stringify(fromFiles)) await store.save({ project, data: JSON.stringify(fromFiles) }, ctx);
  return fromFiles;
}

async function writeSnapshot(store: StoreClient, project: WorkspaceId, next: Snapshot, ctx: Scope): Promise<Snapshot> {
  await store.save({ project, data: JSON.stringify(next) }, ctx);
  return next;
}

async function courseState(files: LearningFiles, courseId: string): Promise<CourseState> {
  const course = await files.readCourse(courseId);
  const progress = course ? await files.readProgress(courseId) : undefined;
  if (!course || !progress) throw new Error("课程不存在");
  return { course, progress };
}

function requireWritable(state: CourseState): void {
  if (state.progress.archived) throw new Error("课程已归档，仅可回看");
}

function requireLesson(state: CourseState, chapter: number, lesson: number): void {
  if (!state.course.outline.chapters[chapter]?.lessons[lesson]) throw new Error("课程没有这一节");
  if (!state.progress.archived && isLocked(state, chapter)) throw new Error("本章尚未解锁");
}

/**
 * Learning 服务（每 project 一个对象）：页面的状态机入口（确认门在服务端强制），worker 的 prompt 注入数据源。
 * 建课只在 confirmCourse；讲义/支线/评定都不动课程结构。
 */
export default defineFacet((host) => {
  serveStore(host);
  servePreview(host);
  serveSelections(host, []);
  host.serve(
    Learning,
    ({ project }, principal, _admission, self) => {
      if (principal.kind !== "person") throw new Error("learning: people only");
      const person = principal.person;
      const store = self.get(Store, {});
      const runtime = self.registry(ServerRuntime);
      const row = self.liveQuery(store.rows.one, { project }, { first: 1 });
      const filesFor = async (ctx: Scope) => new LearningFiles(await projectFolder(project, ctx));
      const classrooms = new Map<string, Promise<WorkspaceId>>();
      const classroomFor = async (files: LearningFiles, state: CourseState, chapter: number, lesson: number, ctx: Scope) => {
        const { id, outline } = state.course;
        const key = `${id}/${lessonKey(chapter, lesson)}`;
        const pending = classrooms.get(key);
        if (pending) return pending;
        const ensure = async () => {
          const existing = (await files.lessonData(id, chapter, lesson)).classroom;
          if (existing) return existing;
          const session = await createSession(person, project, `${outline.chapters[chapter]?.lessons[lesson]} · 课堂`, null, ctx);
          await files.trackClassroom(id, chapter, lesson, session);
          return session;
        };
        const creating = ensure();
        classrooms.set(key, creating);
        try {
          return await creating;
        } finally {
          classrooms.delete(key);
        }
      };
      const newPlan = async (files: LearningFiles, ctx: Scope): Promise<Draft> => {
        const session = await createSession(person, project, "定课", null, ctx);
        const draft = { id: `plan-${uuidv7()}`, turns: [], candidates: [], session };
        await files.saveDraft(draft);
        return draft;
      };
      const requestOutline = (session: WorkspaceId, draft: string, ctx: Scope) => runtime.value.host.root(
        (root) => sendToSession(session, "目标已确认，请根据对话和已确认的目标拟出课程大纲。", `outline:${draft}`, root), ctx,
      );

      return {
        snapshot: self.derive([row], ([{ rows }]) => decode(rows[0]?.data)),
        startPlan: async (_args, ctx) => {
          const files = await filesFor(ctx);
          const snapshot = await readSnapshot(store, project, ctx);
          if (snapshot.active) throw new Error("已有进行中的课程；定新课请先完成当前课程");
          if (snapshot.draft && !snapshot.archived.some(({ course }) => course.id === snapshot.draft?.id)) return snapshot;
          const draft = await newPlan(files, ctx);
          return writeSnapshot(store, project, { ...snapshot, draft, plan: draft.session }, ctx);
        },

        syncPlan: async ({ draft: draftId }, ctx) => {
          const files = await filesFor(ctx);
          const initial = await readSnapshot(store, project, ctx);
          const session = initial.draft?.session;
          if (initial.active || initial.draft?.id !== draftId || !session) return initial;
          const answer = await runtime.value.host.root((root) => latestAnswer(session, root), ctx);
          const snapshot = await readSnapshot(store, project, ctx);
          const current = snapshot.draft;
          if (!current || current.id !== draftId || snapshot.active || answer.state !== "idle" || !answer.text) return snapshot;
          const text = answer.text.slice(0, 16000);
          if (current.turns.at(-1)?.text === text) return snapshot;
          const confirmed = snapshot.goal?.draft === draftId;
          const goals = confirmed ? [] : parseGoals(answer.text);
          const outline = confirmed ? parseOutline(answer.text) : undefined;
          const draft = {
            ...current,
            turns: [...current.turns, { role: "assistant", text } as const],
            candidates: goals.length ? goals : current.candidates,
            selected: goals.length && current.selected !== undefined && !goals[current.selected] ? undefined : current.selected,
          };
          if (outline) await files.saveOutline(draftId, outline);
          await files.saveDraft(draft);
          return writeSnapshot(store, project, { ...snapshot, draft, outline: outline ?? snapshot.outline }, ctx);
        },

        selectGoal: async ({ draft: draftId, index }, ctx) => {
          const snapshot = await readSnapshot(store, project, ctx);
          const current = snapshot.draft;
          if (!current || current.id !== draftId) throw new Error("定课草稿不存在");
          if (!current.candidates[index]) throw new Error("请选择一个候选目标");
          const draft = { ...current, selected: index };
          const folder = await projectFolder(project, ctx);
          await new LearningFiles(folder).saveDraft(draft);
          return writeSnapshot(store, project, { ...snapshot, draft }, ctx);
        },

        confirmGoal: async ({ draft: draftId, index }, ctx) => {
          const files = await filesFor(ctx);
          const snapshot = await readSnapshot(store, project, ctx);
          const current = snapshot.draft;
          if (!current || current.id !== draftId) throw new Error("定课草稿不存在");
          if (snapshot.goal && snapshot.goal.draft === draftId) return writeSnapshot(store, project, snapshot, ctx);
          if (current.candidates.length === 0) throw new Error("请先与 AI 沟通，得到候选目标再确认");
          if (!current.candidates[index]) throw new Error("请选择一个候选目标再确认");
          const goal = await files.confirmGoal(index);
          const next = await writeSnapshot(store, project, { ...snapshot, goal }, ctx);
          if (current.session) await requestOutline(current.session, draftId, ctx);
          return next;
        },

        confirmCourse: async ({ draft: draftId }, ctx) => {
          const files = await filesFor(ctx);
          const snapshot = await readSnapshot(store, project, ctx);
          const goal = snapshot.goal;
          if (!goal || goal.draft !== draftId) throw new Error("确认目标之后才能确认大纲");
          if (snapshot.archived.some(({ course }) => course.id === draftId)) throw new Error("课程已归档");
          if (snapshot.active?.course.id === draftId) return snapshot;
          if (snapshot.active) throw new Error("已有进行中的课程");
          if (snapshot.outline === undefined) throw new Error("请先让 AI 拟出大纲草稿，再确认大纲");
          const course = await files.confirmCourse();
          const progress = await files.readProgress(course.id);
          if (!progress) throw new Error("课程初始化失败");
          const active: CourseState = { course, progress };
          return writeSnapshot(store, project, { ...snapshot, active, outline: undefined }, ctx);
        },

        lesson: async ({ course: courseId, chapter, lesson }, ctx) => {
          const files = await filesFor(ctx);
          const state = await courseState(files, courseId);
          requireLesson(state, chapter, lesson);
          if (!state.progress.archived && !state.progress.completed) await classroomFor(files, state, chapter, lesson, ctx);
          return files.lessonData(courseId, chapter, lesson);
        },

        projectEntries: async ({ course: courseId }, ctx) => {
          const files = await filesFor(ctx);
          await courseState(files, courseId);
          return files.projectEntries(courseId);
        },

        generate: async ({ course: courseId, chapter, lesson }, ctx) => {
          const files = await filesFor(ctx);
          const state = await courseState(files, courseId);
          requireWritable(state);
          requireLesson(state, chapter, lesson);
          const session = await classroomFor(files, state, chapter, lesson, ctx);
          const data = await files.lessonData(courseId, chapter, lesson);
          if (data.handout?.trim()) return data;
          const result = await runtime.value.host.root(async (root) => {
            const control = await root.get(SessionControl, { session: sessionOf(session) });
            const previous = (await control.answer({}, root)).answers.at(-1)?.at;
            const engine = new HandoutEngine({
              send: (text) => sendToSession(session, text, `handout:${uuidv7()}`, root),
              answer: async () => {
                const answer = await control.answer({}, root);
                return { ...answer, answers: answer.answers.filter((entry) => previous === undefined || entry.at > previous) };
              },
              wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
              attempts: 12,
            });
            return engine.ensure(state.course, chapter, lesson, data);
          }, ctx);
          if (result.state === "ready" && result.handout) await files.saveHandout(courseId, chapter, lesson, result.handout);
          return files.lessonData(courseId, chapter, lesson);
        },

        advance: async ({ course: courseId, chapter, lesson }, ctx) => {
          const files = await filesFor(ctx);
          const state = await courseState(files, courseId);
          requireWritable(state);
          const handout = await files.readHandout(courseId, chapter, lesson);
          const next = advanceState(state, chapter, lesson, handout !== undefined);
          await files.saveProgress(courseId, next.progress);
          const snapshot = await readSnapshot(store, project, ctx);
          return writeSnapshot(store, project, { ...snapshot, active: next }, ctx);
        },

        experiment: async ({ course: courseId, chapter, lesson, checked }, ctx) => {
          const files = await filesFor(ctx);
          const state = await courseState(files, courseId);
          requireWritable(state);
          requireLesson(state, chapter, lesson);
          const key = lessonKey(chapter, lesson);
          const experiments = checked
            ? state.progress.experiments.includes(key) ? state.progress.experiments : [...state.progress.experiments, key]
            : state.progress.experiments.filter((k) => k !== key);
          const next: CourseState = { ...state, progress: { ...state.progress, experiments } };
          await files.saveProgress(courseId, next.progress);
          const snapshot = await readSnapshot(store, project, ctx);
          return writeSnapshot(store, project, { ...snapshot, active: next }, ctx);
        },

        review: async ({ course: courseId, chapter, lesson, text, path }, ctx) => {
          const files = await filesFor(ctx);
          const state = await courseState(files, courseId);
          requireWritable(state);
          requireLesson(state, chapter, lesson);
          if (state.course.outline.chapters[chapter]?.milestone === undefined) throw new Error("这一章没有综合任务");
          const session = await classroomFor(files, state, chapter, lesson, ctx);
          const verdict = await runtime.value.host.root(async (root) => {
            const control = await root.get(SessionControl, { session: sessionOf(session) });
            const previous = (await control.answer({}, root)).answers.at(-1)?.at;
            await sendToSession(session, reviewPrompt(state.course, chapter, text, path), `review:${uuidv7()}`, root);
            for (let attempt = 0; attempt < 12; attempt += 1) {
              await new Promise((resolve) => setTimeout(resolve, attempt === 0 ? 500 : 1500));
              const answer = await control.answer({}, root);
              const latest = answer.answers.at(-1);
              if (answer.state === "idle" && latest && latest.at !== previous) return parseReview(latest.text);
            }
            return undefined;
          }, ctx);
          if (!verdict) throw new Error("评定尚未完成，请稍后重试");
          const latest = await courseState(files, courseId);
          requireWritable(latest);
          const next = recordReview(latest, chapter, { state: verdict.state, feedback: verdict.feedback, submitted: text, path });
          await files.saveReview(courseId, chapter, next.progress);
          const snapshot = await readSnapshot(store, project, ctx);
          return writeSnapshot(store, project, { ...snapshot, active: next }, ctx);
        },

        skip: async ({ course: courseId, chapter, lesson }, ctx) => {
          const files = await filesFor(ctx);
          const state = await courseState(files, courseId);
          requireWritable(state);
          requireLesson(state, chapter, lesson);
          if (state.course.outline.chapters[chapter]?.milestone === undefined) throw new Error("这一章没有综合任务");
          const next = recordReview(state, chapter, { state: "skipped", feedback: "", submitted: "", path: undefined });
          await files.saveReview(courseId, chapter, next.progress);
          const snapshot = await readSnapshot(store, project, ctx);
          return writeSnapshot(store, project, { ...snapshot, active: next }, ctx);
        },

        openSidecar: async ({ course: courseId, chapter, lesson }, ctx) => {
          const files = await filesFor(ctx);
          const state = await courseState(files, courseId);
          requireWritable(state);
          requireLesson(state, chapter, lesson);
          const data = await files.lessonData(courseId, chapter, lesson);
          if (!data.handout?.trim()) throw new Error("请先生成本节讲义");
          const session = await createSession(person, project, `第 ${chapter + 1} 章 · 支线`, null, ctx);
          await files.addPendingSidecar(courseId, { session, courseId, chapter, lesson, at: Date.now() });
          return { ...data, openedSidecar: session };
        },

        checkSidecar: async ({ course: courseId, chapter, lesson }, ctx) => {
          const files = await filesFor(ctx);
          const state = await courseState(files, courseId);
          requireLesson(state, chapter, lesson);
          const pending = state.progress.archived ? [] : await files.pendingSidecars(courseId);
          for (const item of pending.filter((p) => p.chapter === chapter)) {
            if (await hasUserInput(item.session, ctx)) {
              await files.registerSidecar(courseId, { session: item.session, title: `第 ${chapter + 1} 章 · 支线`, chapter: item.chapter, lesson: item.lesson, registered: true, at: item.at });
            }
          }
          return files.lessonData(courseId, chapter, lesson);
        },

        nextCourse: async ({ course: courseId }, ctx) => {
          const files = await filesFor(ctx);
          const { course, progress } = await courseState(files, courseId);
          const snapshot = await readSnapshot(store, project, ctx);
          if (progress.archived && snapshot.draft?.id !== courseId) return snapshot;
          if (!progress.completed) throw new Error("课程完成后才能定新课");
          const draft = await newPlan(files, ctx);
          const goal = { goal: course.goal, backlog: snapshot.goal?.backlog ?? [], draft: draft.id };
          await files.saveGoal(goal);
          await files.saveProgress(courseId, { ...progress, archived: true });
          const next = await readSnapshot(store, project, ctx);
          if (draft.session) await requestOutline(draft.session, draft.id, ctx);
          return next;
        },
      };
    },
    {
      admit: (params: { project: WorkspaceId }, principal: PiRoamPrincipal) =>
        principal.kind === "person"
          ? constant(allow({ project: params.project, person: principal.person }))
          : constant(deny("people only")),
    },
  );

  /** worker 的 prompt 注入：按会话身份（定课/课堂/支线）返回阶段上下文；普通会话返回空。 */
  host.serve(
    Brain,
    (_params, _principal, { session }, self) => {
      const store = self.get(Store, {});
      return {
        render: async ({ conversation }, ctx) => {
          void conversation;
          const things = await ctx.get(Things, {});
          const pi = await things.pi({}, ctx);
          const ref = await ctx.get(Workspace, { workspace: pi });
          const listed = await ref.children.watch(ctx);
          const rows = listed.value.rows.filter((row) => row.kind === Project.name);
          await listed.stop();
          for (const row of rows) {
            let snapshot: Snapshot;
            try {
              const folder = await projectFolder(row.workspace, ctx);
              const preview = await readPreviewProject(folder).catch(() => undefined);
              const canvas = preview?.canvases.find((item) => sessionOf(item.session) === session);
              const stage = canvas && STAGES[canvas.stage];
              if (preview && stage) {
                return `你是「${preview.plan.title}」的技术导学。目标：${preview.plan.goal}\n当前机制：${stage.concept}。${stage.explain}\n${stage.action}\n如果收到原生画布圈选，先指出圈中的节点或分支，再请学习者用相同输入做一次对照走查并记录取舍。样例订单及政策均为虚构。`;
              }
              snapshot = await readSnapshot(store, row.workspace, ctx);
            } catch {
              continue;
            }
            const plan = snapshot.draft?.session;
            if (plan !== undefined && sessionOf(plan) === session && snapshot.active === undefined) {
              return goalPrompt(snapshot.goal?.draft === snapshot.draft?.id ? snapshot.goal?.goal : undefined);
            }
            const active = snapshot.active;
            if (active) {
              const courseId = active.course.id;
              const files = new LearningFiles(await projectFolder(row.workspace, ctx).catch(() => ""));
              const sessions = await files.classroomSessions(courseId);
              for (const classroom of sessions.classrooms) {
                if (sessionOf(classroom.session) !== session) continue;
                const handout = await files.readHandout(courseId, classroom.chapter, classroom.lesson);
                return classPrompt(active.course, classroom.chapter, classroom.lesson, handout);
              }
              for (const sidecar of sessions.sidecars) {
                if (sessionOf(sidecar.session) !== session) continue;
                const handout = await files.readHandout(courseId, sidecar.chapter, sidecar.lesson);
                return sidecarPrompt(active.course, sidecar.chapter, sidecar.lesson, handout);
              }
            }
          }
          return "";
        },
      };
    },
    { admit: (_params, principal) => constant(principal.kind === "worker" ? allow({ session: principal.session }) : deny("session workers only")) },
  );
});

export { empty };
