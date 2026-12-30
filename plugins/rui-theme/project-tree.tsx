import { SideNavigation } from "@earendil-works/elanor-react";
import { sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useLinks } from "@earendil-works/pi-roam/v1/web";
import { type RailModel, type RailRow, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { createContext, useContext, useId, useState } from "react";
import { visibleSessions } from "./bot-list.ts";
import { subagentDestination, subagentStatus } from "./subagent-view.ts";
import styles from "./rail.module.css";

export const ShownBots = createContext<ReadonlySet<string>>(new Set());
type WorkspaceRow = Extract<RailRow, { readonly kind: "workspace" }>;

type LevelProps = {
  readonly model: RailModel;
  readonly workspace: WorkspaceId;
  readonly path: readonly WorkspaceId[];
};

export function ProjectTree(props: LevelProps) {
  return (
    <>
      <h3 className={styles.heading}>工作区</h3>
      <ProjectLevel {...props} />
    </>
  );
}

function ProjectLevel({ model, workspace, path }: LevelProps) {
  const shown = useContext(ShownBots);
  const answer = model.source.useLevel(workspace, path);
  if (answer.kind === "loading" || (answer.kind === "ready" && !answer.value.children)) {
    return (
      <p className={styles.hint} role="status">
        正在加载…
      </p>
    );
  }
  if (answer.kind !== "ready") {
    return <p className={styles.hint}>{answer.kind === "failed" ? "无法加载工作区" : "无权查看工作区"}</p>;
  }

  const { places, sessions: all } = model.level(answer.value);
  const sessions = visibleSessions(all, shown);
  if (places.length === 0 && sessions.length === 0) {
    return <p className={styles.hint}>{all.length ? "会话已在 Bots 中显示" : "暂无项目或会话"}</p>;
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

export function SessionItem({ row, model, botExpanded }: {
  readonly row: WorkspaceRow;
  readonly model: RailModel;
  readonly botExpanded?: boolean | undefined;
}) {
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
            aria-label={`${row.name}的子智能体`}
            className={styles.disclosure}
            onClick={() => setOpen(!expanded)}
            title={expanded ? "收起子智能体" : "展开子智能体"}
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

function Subagents({ workspace, hideEmpty }: { readonly workspace: WorkspaceId; readonly hideEmpty: boolean }) {
  const agent = useSessionAgent(sessionOf(workspace), ["subagents"]);
  const links = useLinks();

  if (agent.kind === "loading")
    return (
      <p className={styles.hint} role="status">
        正在加载子智能体…
      </p>
    );
  if (agent.kind !== "ready") return <p className={styles.hint}>无法查看子智能体</p>;
  const subagents = agent.held.data.subagents.rows;
  if (subagents.length === 0) return hideEmpty ? null : <p className={styles.hint}>暂无子智能体</p>;

  return (
    <ul className={styles.helpers} aria-label="子智能体">
      {subagents.map(({ conversation, name, run }) => (
        <li key={conversation}>
          <a className={styles.helper} href={links.href(...subagentDestination(workspace, conversation))}>
            <span aria-hidden="true" className={styles.dot} data-state={run.kind} />
            <span className={styles.helperName} title={name}>
              {name}
            </span>
            <span className={styles.status}>{subagentStatus(run.kind)}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
