import { PI_WORKSPACE, sessionOf, uuidv7, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import {
  navigate,
  plugin,
  slotOf,
  useHost,
  useHeld,
  useLinks,
  usePageSlot,
  useRolePlaces,
  useScreenId,
  useWorkspace,
  type Held,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionAgent, useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import {
  Composer,
  type ComposerButtonProps,
  type ComposerProps,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Roster } from "./contract.ts";
import { privateLink } from "./list.ts";
import type { Bot } from "./policy.ts";
import styles from "./start.module.css";

type Intent = { id: WorkspaceId; root: WorkspaceId; path: string };
const web = plugin("rui.bots");
const draft = web.pageSlot<Intent | undefined>("draft", { initial: undefined });
// Match the native composer's per-person, per-device lifetime without copying any text.
const attempt = web.pageSlot<string>("attempt", {
  initial: "",
  stored: {
    version: 1,
    evict: "last",
    parse: (value) => (typeof value === "string" && value.length <= 80 ? value : undefined),
  },
});
const filter = { makes: SessionWorkspace };
const snapshot = ["snapshot"] as const;
export function useNewChat() {
  const links = useLinks();
  const [, setDraft] = usePageSlot(draft);
  return (id: WorkspaceId, root: WorkspaceId) => {
    const at = { kind: "workspace" as const, workspace: id };
    const to = { kind: "piece" as const, piece: ["~new", root] };
    // The arrival URL is resolved to the full workspace path before the view mounts.
    const path = `/${id}/-/~new/${root}`;
    if (location.pathname.endsWith(path)) {
      const editor = document.querySelector<HTMLElement>("[data-rui-start] [contenteditable=true]");
      if (editor) {
        // Revisiting the resolved screen closes the phone rail's sheet without replacing the draft.
        if (document.querySelector("[data-coding-drawer]")) navigate(location.pathname + location.search);
        editor.focus();
        return;
      }
    }
    setDraft({ id, root, path });
    links.open(at, to);
  };
}

// Keep the built-in start screen mounted (and its ordinary draft intact). Only
// the explicitly opened history entry hosts a second, Bot-scoped Composer.
export function StartSlot({ where }: ComposerButtonProps) {
  const [arrival, setArrival] = usePageSlot(draft);
  const [saved, saveScreen] = usePageSlot(draft, useScreenId());
  const intent = saved ?? arrival;
  const anchor = useRef<HTMLSpanElement>(null);
  const [container, setContainer] = useState<HTMLElement | null>(null);
  const matches = intent && !where.session && location.pathname.endsWith(intent.path);
  useLayoutEffect(() => {
    if (!matches) return;
    const el = anchor.current?.closest<HTMLElement>("[data-coding-start]");
    if (!el) return;
    if (!saved) {
      saveScreen(intent);
      setArrival(undefined);
    }
    setContainer(el);
  }, [matches, intent, saved, saveScreen, setArrival]);
  if (!matches) return null;
  return (
    <>
      <span hidden ref={anchor} />
      {container?.isConnected && createPortal(<Draft key={intent.id} intent={intent} />, container)}
    </>
  );
}
function Draft({ intent }: { intent: Intent }) {
  const api = useHeld(Roster, {}, snapshot);
  const check = useWorkspace(intent.id, ["info"]);
  const links = useLinks();
  const cancel = () => links.open({ kind: "workspace", workspace: intent.id });
  const bot =
    api.kind === "ready"
      ? api.held.data.snapshot.bots.find((b) => b.main === intent.id && !b.archived)
      : undefined;
  const allowed =
    check.kind === "ready" && privateLink(check.held.data.info, intent.root, Boolean(check.held.can.share));
  const status =
    api.kind === "loading" || check.kind === "loading"
      ? "正在加载…"
      : "无法取得 Bot 上下文，请检查权限或归档状态。";
  return (
    <section className={styles.start} data-rui-start="">
      <div className={styles.inner}>
        <div className={styles.line}>
          <strong>{bot?.name} · 新会话</strong>
          <button type="button" onClick={cancel}>
            返回主对话
          </button>
        </div>
        {api.kind === "ready" && bot && allowed ? (
          <FirstMessage bot={bot} root={intent.root} held={api.held} />
        ) : (
          <p role="status">{status}</p>
        )}
      </div>
    </section>
  );
}
function FirstMessage({
  bot,
  root,
  held,
}: {
  bot: Bot;
  root: WorkspaceId;
  held: Held<typeof Roster, typeof snapshot>;
}) {
  const places = useRolePlaces(root, filter);
  const projects =
    places.kind === "ready"
      ? places.rows.filter((r) => r.kind === Project.name && bot.projects.includes(r.workspace))
      : [];
  const notice = places.kind === "loading" ? "项目加载中…" : "无法加载授权项目";
  const [project, setProject] = useState("");
  const selected = projects.find((p) => p.workspace === project);
  const workspace = selected?.workspace ?? root;
  const where = useMemo(() => ({ workspace }), [workspace]);
  const agent = useSessionAgent(sessionOf(bot.main as WorkspaceId), ["model"]);
  const offered = useSessionModels(workspace, "new");
  const models = offered.kind === "ready" ? offered.rows : undefined;
  const [choice, setChoice] = useState<ModelChoice | null>(null);
  const defaults = useNearestDefaults(workspace);
  const preset = defaults.kind === "ready" ? defaults.defaults?.model : null;
  const inherited = agent.kind === "ready" ? (agent.held.data.model ?? preset) : null;
  const candidate = choice ?? inherited;
  const valid =
    candidate &&
    models?.some(
      (p) => p.provider === candidate.provider && p.models.some((m) => m.model === candidate.model),
    );
  const model = valid ? candidate : null;
  const links = useLinks();
  const box = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const draftKey = `rui.bots/${bot.id}/${workspace}`;
  const retry = slotOf(useHost(), attempt, draftKey);
  const [storedId] = usePageSlot(attempt, draftKey);
  const restored =
    storedId && bot.tasks.find((t) => t.draftId === storedId && t.project === project)?.session;
  const [destination, setDestination] = useState("");
  const [sending, setSending] = useState(false);
  const active = useRef(true);
  useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useLayoutEffect(() => {
    box.current?.querySelector<HTMLElement>("[contenteditable=true]")?.focus();
  }, [workspace]);
  const send: ComposerProps["send"] = async (_parts, _how, ctx, handOver) => {
    if (!handOver || busy.current) throw new Error("请等待上一条消息发送完成。");
    if (project && !selected) throw new Error("所选项目不可用，请重新选择。");
    if (!model) throw new Error("请先选择已授权的模型。草稿已保留。");
    if (!retry.ready()) throw new Error("草稿正在恢复，请稍后重试。");
    if (restored && !destination) throw new Error("请先选择发送到哪个会话。");
    const resume = restored && destination === restored ? (restored as WorkspaceId) : undefined;
    const draftId = restored && destination === "new" ? uuidv7() : retry.read() || uuidv7();
    retry.set(draftId);
    busy.current = true;
    setSending(true);
    try {
      const session = await held.plain.start(
        {
          id: bot.id,
          version: held.data.snapshot.version,
          name: "新会话",
          draftId,
          ...(resume ? { resume } : {}),
          model,
          ...(selected ? { project: selected.workspace } : {}),
        },
        ctx,
      );
      handOver(sessionOf(session));
      retry.remove();
      if (active.current) links.open({ kind: "workspace", workspace: session });
    } catch (error) {
      busy.current = false;
      setSending(false);
      throw error;
    }
  };
  return (
    <>
      <div className={styles.line}>
        <select
          aria-label="工作位置"
          disabled={sending}
          value={project}
          onChange={(e) => {
            setChoice(null);
            setDestination("");
            setProject(e.target.value);
          }}
        >
          <option value="">独立会话</option>
          {project && !selected && (
            <option value={project} disabled>
              项目不可用
            </option>
          )}
          {projects.map((p) => (
            <option key={p.workspace} value={p.workspace}>
              {p.name}
            </option>
          ))}
        </select>
        <span>{project ? "仅使用该项目获授权的记忆" : "仅使用勾选了「独立会话可用」的记忆"}</span>
      </div>
      {places.kind !== "ready" && <p role="status">{notice}</p>}
      {restored && !sending && (!project || selected) && (
        <label className={styles.line}>
          <span>上次的会话已恢复，草稿仍在这里。</span>
          <select
            aria-label="草稿发送位置"
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
          >
            <option value="" disabled>
              选择发送位置
            </option>
            <option value={restored}>继续已恢复的会话</option>
            <option value="new">另开新会话</option>
          </select>
        </label>
      )}
      {project && !selected ? (
        <p role="alert">项目暂不可用，请重新选择。</p>
      ) : (
        <div ref={box}>
          <Composer
            key={workspace}
            draft={draftKey}
            where={where}
            location={project ? undefined : null}
            send={send}
            placeholder={`给 ${bot.name} 发消息…`}
            slots={["attach", "suggestions", "controls"]}
            footer={<ModelPicker models={models} value={model} onChange={setChoice} variant="ghost" />}
          />
        </div>
      )}
      {!model && offered.kind !== "loading" && <small>发送前请选择已授权的模型。</small>}
    </>
  );
}

export function ScopeLabel({ where }: ComposerButtonProps) {
  if (!where.session) return null;
  return <SessionScope session={where.session} conversation={where.conversation} />;
}
function SessionScope({
  session,
  conversation,
}: {
  session: NonNullable<ComposerButtonProps["where"]["session"]>;
  conversation: ComposerButtonProps["where"]["conversation"];
}) {
  const api = useHeld(Roster, {}, snapshot);
  const agent = useSessionAgent(session, ["main"]);
  if (
    api.kind !== "ready" ||
    agent.kind !== "ready" ||
    !conversation ||
    agent.held.data.main !== conversation
  )
    return null;
  const bot = api.held.data.snapshot.bots.find(
    (b) => b.main === session || b.tasks.some((t) => t.session === session),
  );
  if (!bot) return null;
  return <BoundScope bot={bot} session={session} />;
}
function BoundScope({ bot, session }: { bot: Bot; session: WorkspaceId }) {
  const check = useWorkspace(session, ["info"]);
  const task = bot.tasks.find((t) => t.session === session);
  const project = task?.project;
  const pi = useWorkspace(PI_WORKSPACE, ["info"]);
  const places = useRolePlaces(PI_WORKSPACE, filter);
  const root = pi.kind === "ready" ? pi.held.data.info.workspace : undefined;
  const selected =
    places.kind === "ready"
      ? places.rows.find((p) => p.workspace === project && p.kind === Project.name)
      : undefined;
  const parent = project || root;
  const available =
    check.kind === "ready" &&
    parent &&
    privateLink(check.held.data.info, parent, Boolean(check.held.can.share));
  const allowed = !project || (bot.projects.includes(project) && !!selected);
  const kind = task ? "独立会话" : "主对话";
  const label =
    bot.archived || !available || !allowed ? "Bot 上下文不可用" : `${bot.name} · ${selected?.name || kind}`;
  return (
    <span data-rui-scope="" className={styles.scope} title={label}>
      {label}
    </span>
  );
}
