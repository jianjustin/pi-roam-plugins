import type { SelectionRow, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
  namedContext,
  useAction,
  useHeld,
  useLinks,
  useRolePlaces,
  useSelection,
  useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import type { RailModel, RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { markOf } from "@earendil-works/pi-roam/v1/web/sessions";
import { useContext, useLayoutEffect, useRef, useState, type ComponentType } from "react";
import { useNewChat } from "./start.tsx";
import { Roster, Sessions } from "./contract.ts";
import { Editor, type Panel } from "./editor.tsx";
import { privateLink, taskRows } from "./list.ts";
import styles from "./rail.module.css";

type Row = SelectionRow<WorkspaceId>;
type NativeRow = Extract<RailRow, { kind: "workspace" }>;
const Bridge = namedContext<
  | {
      Row: ComponentType<{ row: NativeRow; model: RailModel; botExpanded?: boolean | undefined }>;
      register: (id: string) => () => void;
    }
  | undefined
>("rui.theme.bot-rows", undefined);
function Jump({
  model,
  row,
  name,
  unread = 0,
  visible = true,
  botExpanded,
}: {
  model: RailModel;
  row: Row;
  name?: string;
  unread?: number;
  visible?: boolean;
  botExpanded?: boolean;
}) {
  const bridge = useContext(Bridge);
  const links = useLinks();
  const check = useWorkspace(row.row, ["info"]);
  const live = check.kind === "ready" ? check.held : undefined;
  const { touchedAt, attention, summary, marks } = row;
  const native: NativeRow = {
    kind: "workspace",
    workspace: row.row,
    workspaceKind: row.kind,
    name: name ?? row.name,
    path: row.parent === model.root ? [...model.rootPath, row.row] : [...model.rootPath, row.parent, row.row],
    presence: { kind: "present", touchedAt, attention, summary, marks },
    access: undefined,
  };
  const active = model.state.useSelected(native);
  const usable = privateLink(live?.data.info, row.parent, Boolean(live?.can.share));
  useLayoutEffect(() => (usable ? bridge?.register(row.row) : undefined), [bridge, row.row, usable]);
  if (!visible) return null;
  if (!usable)
    return <span className={styles.hint}>{check.kind === "loading" ? "加载中…" : "会话不可用"}</span>;
  if (bridge)
    return (
      <div className={styles.native} data-bot-session={row.row}>
        <bridge.Row model={model} row={native} botExpanded={botExpanded} />
        {unread > 0 && <span className={styles.badge}>{unread} 未读</span>}
      </div>
    );
  const status =
    attention === "needs-you"
      ? "待回复"
      : { idle: "", working: "运行中", failed: "失败", unread: "未读" }[markOf(row)];
  return (
    <button
      type="button"
      className={styles.grow}
      title={name ?? row.name}
      aria-current={active ? "page" : undefined}
      onClick={() => links.open({ kind: "workspace", workspace: row.row })}
    >
      {name && (
        <span aria-hidden="true" className={styles.face}>
          {Array.from(name)[0]}
        </span>
      )}
      <span className={styles.cut}>{name ?? row.name}</span>
      {status && <span className={styles.badge}>{status}</span>}
      {unread > 0 && (
        <span role="status" className={styles.badge} aria-label={`${unread} 个未读会话`}>
          {unread}
        </span>
      )}
    </button>
  );
}
function BotActions({ name, expanded, onStart, onToggle }: {
  name: string;
  expanded: boolean;
  onStart: (() => void) | undefined;
  onToggle: () => void;
}) {
  return (
    <>
      <button
        type="button"
        className={styles.icon}
        aria-label={`为${name}新建会话`}
        title="新会话"
        disabled={!onStart}
        onClick={onStart}
      >
        <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M3 8h10M8 3v10" />
        </svg>
      </button>
      <button
        type="button"
        className={styles.icon}
        aria-label={`${name}的会话`}
        title={expanded ? "收起会话和子智能体" : "展开会话和子智能体"}
        aria-expanded={expanded}
        onClick={onToggle}
      >
        <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="m6 4 4 4-4 4" />
        </svg>
      </button>
    </>
  );
}

const read = ["snapshot"] as const;
const filter = { makes: SessionWorkspace };
export function BotRail({ model }: { model: RailModel }) {
  const root = model.rootPath[0] ?? model.root;
  const api = useHeld(Roster, {}, read);
  const sessions = useSelection(Sessions, { workspace: root });
  const places = useRolePlaces(root, filter);
  const startChat = useNewChat();
  const more = useAction();
  const resume = useAction();
  const links = useLinks();
  const [expanded, setExpanded] = useState<string[]>([]);
  const [folded, setFolded] = useState(false);
  const [archives, setArchives] = useState(false);
  const [panel, setPanel] = useState<Panel>();
  const focus = useRef("");
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (panel?.kind === "new") return;
    if (panel) box.current?.querySelector<HTMLElement>("input, button[aria-pressed]")?.focus();
    else if (focus.current) {
      const button = Array.from(box.current?.querySelectorAll("button") ?? []).find(
        (el) => el.dataset.origin === focus.current,
      );
      (button ?? box.current?.querySelector("button"))?.focus();
      focus.current = "";
    }
  }, [panel]);
  if (api.kind !== "ready") return api.kind === "loading" ? null : <p>无法加载 Bots</p>;
  const { version, bots, pending } = api.held.data.snapshot;
  const retryLink = async (session: WorkspaceId) => {
    const result = await resume.run((ctx) => api.held.plain.retryLink({ version, session }, ctx));
    if (result.kind === "done") close(result.value);
  };
  const projects = places.kind === "ready" ? places.rows.filter((p) => p.kind === Project.name) : [];
  const rows = sessions.kind === "ready" ? sessions.rows : [];
  function open(editor: Panel, origin: string) {
    focus.current = origin;
    setPanel(editor);
  }
  function close(workspace?: WorkspaceId) {
    if (workspace) {
      setFolded(false);
      setArchives(false);
      links.open({ kind: "workspace", workspace });
    }
    setPanel(undefined);
  }
  return (
    <div className={styles.bots} ref={box} data-rui-bots="">
      {panel && (
        <Editor
          panel={panel}
          root={root}
          projectList={
            places.kind === "ready"
              ? { kind: "ready", rows: projects }
              : { kind: places.kind === "loading" ? "loading" : "error" }
          }
          held={api.held}
          close={close}
        />
      )}
      <div hidden={panel?.kind === "manage"}>
        <div className={styles.line}>
          <button
            type="button"
            className={`${styles.heading} ${styles.grow}`}
            aria-expanded={!folded}
            onClick={() => setFolded(!folded)}
          >
            <span aria-hidden="true">{folded ? "▸" : "▾"}</span>Bots
          </button>
          <button
            type="button"
            className={styles.icon}
            aria-label="新建 Bot"
            title="新建 Bot"
            data-origin="new"
            onClick={() => open({ kind: "new", version }, "new")}
          >
            ＋
          </button>
        </div>
        <div hidden={folded}>
          {pending?.map((item) => (
            <div key={item.session}>
              <p className={styles.hint}>工作区已创建原生会话，尚未关联。</p>
              <button
                type="button"
                className={styles.cut}
                disabled={resume.pending}
                onClick={() => void retryLink(item.session)}
              >
                重试关联「{item.name}」
              </button>
            </div>
          ))}
          {resume.error && <p role="alert">关联失败，请检查会话是否仍为私有，且位于原工作区。</p>}
          {!bots.length && (
            <button
              type="button"
              className={styles.muted}
              onClick={() => open({ kind: "new", version }, "new")}
            >
              创建第一个 Bot
            </button>
          )}
          {bots
            .filter((b) => b.archived === archives)
            .map((bot) => {
              const main = rows.find((r) => r.row === bot.main && r.parent === root);
              const tasks = taskRows(
                bot.tasks,
                rows,
                projects.filter((p) => bot.projects.includes(p.workspace)).map((p) => p.workspace),
                root,
              );
              const show = expanded.includes(bot.id);
              return (
                <div key={bot.id}>
                  <div className={styles.line} data-bot-main="">
                    {main && !archives ? (
                      <Jump
                        model={model}
                        row={main}
                        name={bot.name}
                        botExpanded={show && !folded}
                        unread={tasks.filter((t) => markOf(t) === "unread").length}
                      />
                    ) : (
                      <span className={styles.cut}>
                        {bot.name}
                        {!archives && (sessions.kind === "loading" ? " · 加载中" : " · 不可用")}
                      </span>
                    )}
                    {!archives && (
                      <BotActions
                        name={bot.name}
                        expanded={show}
                        onStart={main ? () => {
                          if (!show) setExpanded([...expanded, bot.id]);
                          startChat(main.row, root);
                        } : undefined}
                        onToggle={() =>
                          setExpanded(show ? expanded.filter((x) => x !== bot.id) : [...expanded, bot.id])
                        }
                      />
                    )}
                    <button
                      type="button"
                      className={styles.icon}
                      aria-label={`管理${bot.name}`}
                      title="管理 Bot"
                      data-origin={bot.id}
                      onClick={() => open({ kind: "manage", version, bot }, bot.id)}
                    >
                      ⋯
                    </button>
                  </div>
                  {!archives && (
                    <div className={styles.tasks} hidden={!show}>
                      {tasks.map((row) => (
                        <Jump key={row.row} model={model} row={row} visible={show && !folded} />
                      ))}
                      {!bot.tasks.length && <p className={styles.hint}>暂无会话</p>}
                      {tasks.length < bot.tasks.length && (
                        <p className={styles.hint}>部分会话未加载或不可用</p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          {sessions.kind === "ready" && sessions.moreAfter && (
            <button
              type="button"
              className={styles.muted}
              onClick={() => void more.run((ctx) => sessions.more(ctx))}
            >
              加载更早的会话
            </button>
          )}
          {(archives || bots.some((b) => b.archived)) && (
            <button type="button" className={styles.muted} onClick={() => setArchives(!archives)}>
              {archives ? "‹ 返回 Bots" : "已归档的 Bot"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
