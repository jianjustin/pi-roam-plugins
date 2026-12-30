import type { SelectionRow, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
  namedContext,
  useAction,
  useHeld,
  useLinks,
  useMessages,
  useRolePlaces,
  useScreenId,
  useSelection,
  type PagedHold,
  useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import type { RailModel, RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { markOf, TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { useContext, useLayoutEffect, useRef, useState, type ComponentType } from "react";
import { useNewChat } from "./start.tsx";
import { Roster, Sessions } from "./contract.ts";
import { Editor, type Panel } from "./editor.tsx";
import { messages } from "./messages.ts";
import { privateLink, taskRows, sessionNotice, sessionPageKey } from "./list.ts";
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
  const { t } = useMessages(messages);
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
    return <span className={styles.hint}>{t(check.kind === "loading" ? "loading" : "unavailable")}</span>;
  if (bridge)
    return (
      <div className={styles.native} data-bot-session={row.row}>
        <bridge.Row model={model} row={native} botExpanded={botExpanded} />
        {unread > 0 && <span className={styles.badge}>{t("count", unread)}</span>}
      </div>
    );
  const status =
    attention === "needs-you"
      ? t("needsYou")
      : { idle: "", working: t("working"), failed: t("runFailed"), unread: t("unread") }[markOf(row)];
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
        <span role="status" className={styles.badge} aria-label={t("count", unread)}>
          {unread}
        </span>
      )}
    </button>
  );
}
function BotActions({
  name,
  expanded,
  onStart,
  onToggle,
}: {
  name: string;
  expanded: boolean;
  onStart: (() => void) | undefined;
  onToggle: () => void;
}) {
  const { t } = useMessages(messages);
  return (
    <>
      <button
        type="button"
        className={styles.icon}
        aria-label={t("start", name)}
        title={t("newSession")}
        disabled={!onStart}
        onClick={onStart}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        >
          <path d="M3 8h10M8 3v10" />
        </svg>
      </button>
      <button
        type="button"
        className={styles.icon}
        aria-label={t("sessions", name)}
        title={t(expanded ? "collapse" : "expand")}
        aria-expanded={expanded}
        onClick={onToggle}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        >
          <path d="m6 4 4 4-4 4" />
        </svg>
      </button>
    </>
  );
}

type LoadMore = Extract<PagedHold<Row>, { kind: "ready" }>["more"];
function OlderSessions({ load }: { load: LoadMore }) {
  const { t } = useMessages(messages);
  const more = useAction();
  const notice = sessionNotice("ready", Boolean(more.error));
  return (
    <>
      {notice && (
        <p className={styles.hint} role="alert">
          {t(notice)}
        </p>
      )}
      <button
        type="button"
        className={styles.muted}
        disabled={more.pending}
        onClick={() => void more.run(load)}
      >
        {t("more")}
      </button>
    </>
  );
}

const read = ["snapshot"] as const;
const filter = { makes: SessionWorkspace };
export function BotRail({ model }: { model: RailModel }) {
  const { t } = useMessages(messages);
  const root = model.rootPath[0] ?? model.root;
  const api = useHeld(Roster, {}, read);
  const sessions = useSelection(Sessions, { workspace: root });
  const places = useRolePlaces(root, filter);
  const startChat = useNewChat();
  const screen = useScreenId();
  const pageKey = sessionPageKey(root, screen, sessions);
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
  if (api.kind !== "ready") return api.kind === "loading" ? null : <p>{t("loadBots")}</p>;
  const notice = sessionNotice(sessions.kind, false);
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
        <div className={styles.line} data-rui-heading="">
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
            aria-label={t("create")}
            title={t("create")}
            data-origin="new"
            onClick={() => open({ kind: "new", version }, "new")}
          >
            ＋
          </button>
        </div>
        <div hidden={folded}>
          {!archives && notice && (
            <p className={styles.hint} role="alert">
              {t(notice)}
            </p>
          )}
          {pending?.map((item) => (
            <div key={item.session}>
              <p className={styles.hint}>{t("pending")}</p>
              <button
                type="button"
                className={styles.cut}
                disabled={resume.pending}
                onClick={() => void retryLink(item.session)}
              >
                {t("retry", item.name)}
              </button>
            </div>
          ))}
          {resume.error && <p role="alert">{t("linkFailed")}</p>}
          {!bots.length && (
            <button
              type="button"
              className={styles.muted}
              onClick={() => open({ kind: "new", version }, "new")}
            >
              {t("first")}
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
                        {!archives && sessions.kind === "loading" && ` · ${t("loading")}`}
                        {!archives &&
                          sessions.kind === "ready" &&
                          !sessions.moreAfter &&
                          ` · ${t("unavailable")}`}
                      </span>
                    )}
                    {!archives && (
                      <BotActions
                        name={bot.name}
                        expanded={show}
                        onStart={
                          main
                            ? () => {
                                if (!show) setExpanded([...expanded, bot.id]);
                                startChat(main.row, root);
                              }
                            : undefined
                        }
                        onToggle={() =>
                          setExpanded(show ? expanded.filter((x) => x !== bot.id) : [...expanded, bot.id])
                        }
                      />
                    )}
                    <div className={styles.manage}>
                      {!archives && main && markOf(main) === "idle" && (
                        <TimeAgo at={main.touchedAt} data-bot-time="" />
                      )}
                      <button
                        type="button"
                        className={styles.icon}
                        aria-label={t("manage", bot.name)}
                        title={t("manageBot")}
                        data-bot-manage=""
                        data-origin={bot.id}
                        onClick={() => open({ kind: "manage", version, bot }, bot.id)}
                      >
                        <svg
                          aria-hidden="true"
                          width="16"
                          height="16"
                          viewBox="0 0 16 16"
                          fill="none"
                          stroke="currentColor"
                          strokeLinecap="round"
                          strokeWidth="1.3"
                        >
                          <path d="M2 5h2m3 0h7M2 11h7m3 0h2" />
                          <circle cx="5.5" cy="5" r="1.5" />
                          <circle cx="10.5" cy="11" r="1.5" />
                        </svg>
                      </button>
                    </div>
                  </div>
                  {!archives && (
                    <div className={styles.tasks} hidden={!show}>
                      {tasks.map((row) => (
                        <Jump key={row.row} model={model} row={row} visible={show && !folded} />
                      ))}
                      {!bot.tasks.length && sessions.kind === "ready" && (
                        <p className={styles.hint}>{t("empty")}</p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          {!archives && sessions.kind === "ready" && pageKey && (
            <OlderSessions key={pageKey} load={sessions.more} />
          )}
          {(archives || bots.some((b) => b.archived)) && (
            <button type="button" className={styles.muted} onClick={() => setArchives(!archives)}>
              {t(archives ? "back" : "archived")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
