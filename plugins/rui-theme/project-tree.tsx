import { SideNavigation } from "@earendil-works/elanor-react";
import { sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useLinks, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type RailModel, type RailRow, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { createContext, useContext, useId, useState } from "react";
import { visibleSessions } from "./bot-list.ts";
import { messages } from "./messages.ts";
import { subagentDestination, subagentStatus } from "./subagent-view.ts";
import styles from "./rail.module.css";

export const ShownBots = createContext<ReadonlySet<string>>(new Set());
type WorkspaceRow = Extract<RailRow, { readonly kind: "workspace" }>;

type LevelProps = {
  readonly model: RailModel;
  readonly workspace: WorkspaceId;
  readonly path: readonly WorkspaceId[];
};

export function ProjectTree({ add, ...props }: LevelProps & { add: (() => void) | undefined }) {
  const { t } = useMessages(messages);
  const [open, setOpen] = useState(true);
  const panel = useId();
  return (
    <>
      <div data-rui-heading="">
        <button type="button" aria-expanded={open} aria-controls={panel} onClick={() => setOpen(!open)}>
          <span aria-hidden="true">{open ? "▾" : "▸"}</span>
          {t("workspace")}
        </button>
        {add && (
          <button type="button" onClick={add} title={t("add")} aria-label={t("add")}>
            ＋
          </button>
        )}
      </div>
      <div hidden={!open} id={panel}>
        {open && <ProjectLevel {...props} />}
      </div>
    </>
  );
}

function ProjectLevel({ model, workspace, path }: LevelProps) {
  const { t } = useMessages(messages);
  const shown = useContext(ShownBots);
  const answer = model.source.useLevel(workspace, path);
  if (answer.kind === "loading" || (answer.kind === "ready" && !answer.value.children)) {
    return (
      <p className={styles.hint} role="status">
        {t("loading")}
      </p>
    );
  }
  if (answer.kind !== "ready") {
    return <p className={styles.hint}>{t(answer.kind === "failed" ? "failed" : "denied")}</p>;
  }

  const { places, sessions: all } = model.level(answer.value);
  const sessions = visibleSessions(all, shown);
  if (places.length === 0 && sessions.length === 0) {
    return all.length ? null : <p className={styles.hint}>{t("empty")}</p>;
  }

  return (
    <SideNavigation.Root>
      <SideNavigation.List className={styles.rows}>
        {places.map(
          (row) => row.kind === "workspace" && <PlaceItem key={row.workspace} row={row} model={model} />,
        )}
        {sessions.map(
          (row) => row.kind === "workspace" && <SessionItem key={row.workspace} row={row} model={model} />,
        )}
      </SideNavigation.List>
    </SideNavigation.Root>
  );
}

function PlaceItem({ row, model }: { readonly row: WorkspaceRow; readonly model: RailModel }) {
  const opening = model.state.useOpening(row.workspace);
  const expanded = row.presence.kind === "inert" || opening !== "folded";

  return (
    <SideNavigation.Item data-rui-place={row.workspace}>
      <RailRowView row={row} model={model} />
      {expanded && (
        <div className={styles.branch}>
          <ProjectLevel model={model} workspace={row.workspace} path={row.path} />
        </div>
      )}
    </SideNavigation.Item>
  );
}

export function SessionItem({
  row,
  model,
  botExpanded,
}: {
  readonly row: WorkspaceRow;
  readonly model: RailModel;
  readonly botExpanded?: boolean | undefined;
}) {
  const { t } = useMessages(messages);
  const [open, setOpen] = useState(false);
  const expanded = botExpanded ?? open;
  const panel = useId();

  return (
    <SideNavigation.Item data-rui-session={row.workspace}>
      <div className={styles.sessionLine}>
        <RailRowView row={row} model={model} />
        {botExpanded === undefined && row.presence.kind === "present" && (
          <button
            aria-controls={expanded ? panel : undefined}
            aria-expanded={expanded}
            aria-label={t("agentsFor", row.name)}
            className={styles.disclosure}
            onClick={() => setOpen(!expanded)}
            title={t(expanded ? "collapse" : "expand")}
            type="button"
          >
            <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="m6 4 4 4-4 4" />
            </svg>
          </button>
        )}
      </div>
      {expanded && row.presence.kind === "present" && (
        <div id={panel} className={styles.branch}>
          <Subagents workspace={row.workspace} hideEmpty={botExpanded !== undefined} />
        </div>
      )}
    </SideNavigation.Item>
  );
}

function Subagents({
  workspace,
  hideEmpty,
}: {
  readonly workspace: WorkspaceId;
  readonly hideEmpty: boolean;
}) {
  const { t } = useMessages(messages);
  const agent = useSessionAgent(sessionOf(workspace), ["subagents"]);
  const links = useLinks();

  if (agent.kind === "loading")
    return (
      <p className={styles.hint} role="status">
        {t("agentsLoading")}
      </p>
    );
  if (agent.kind !== "ready") return <p className={styles.hint}>{t("agentsFailed")}</p>;
  const subagents = agent.held.data.subagents.rows;
  if (subagents.length === 0) return hideEmpty ? null : <p className={styles.hint}>{t("noAgents")}</p>;

  return (
    <ul className={styles.helpers} aria-label={t("agents")}>
      {subagents.map(({ conversation, name, run }) => (
        <li key={conversation}>
          <a className={styles.helper} href={links.href(...subagentDestination(workspace, conversation))}>
            <span aria-hidden="true" className={styles.dot} data-state={run.kind} />
            <span className={styles.helperName} title={name}>
              {name}
            </span>
            <span className={styles.status}>{t(subagentStatus(run.kind))}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
