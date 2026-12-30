import { sessionOf, type RolePlaceRow, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { useAction, type Held } from "@earendil-works/pi-roam/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { useState } from "react";
import type { Roster } from "./contract.ts";
import { projectChoices, type ProjectList } from "./list.ts";
import type { Bot, Note } from "./policy.ts";
import styles from "./rail.module.css";

export type Panel = { kind: "new" | "task" | "manage"; bot?: Bot; version: number };
type Props = {
  panel: Panel;
  root: WorkspaceId;
  projectList: ProjectList<RolePlaceRow>;
  held: Held<typeof Roster, readonly ["snapshot"]>;
  close: (session?: WorkspaceId) => void;
};
const titles = { new: "新建 Bot", task: "新任务", manage: "管理 Bot" };
const tabs = ["档案", "项目", "记忆", "归档"] as const;
const privacy = "删除或撤权只停止新增引用，旧对话仍可能把历史内容发给模型。";
function toggle(items: string[], id: string) {
  return items.includes(id) ? items.filter((x) => x !== id) : [...items, id];
}

function ChangeModel({ workspace }: { workspace: WorkspaceId }) {
  const agent = useSessionAgent(sessionOf(workspace), ["model", "main"]);
  const offered = useSessionModels(workspace, "own");
  const action = useAction();
  if (agent.kind !== "ready") return <p>暂时无法读取主对话模型</p>;
  const change = agent.held.can.configure;
  const { main, model } = agent.held.data;
  return (
    <>
      <ModelPicker
        models={offered.kind === "ready" ? offered.rows : undefined}
        value={model}
        onChange={(choice) => {
          if (change)
            void action.run(async (ctx) => {
              await change.setModel({ model: choice }, ctx);
              if (main) await change.setModel({ conversation: main, model: choice }, ctx);
            });
        }}
      />
      <p className={styles.muted}>模型选择立即生效，用于主对话与新任务。仅选择已授权的远程模型。</p>
      {action.error && <p role="alert">{action.error}</p>}
    </>
  );
}

export function Editor({ panel, root, projectList, held, close }: Props) {
  const { kind, bot, version } = panel;
  const [tab, setTab] = useState<(typeof tabs)[number]>("档案");
  const [name, setName] = useState(kind === "manage" ? (bot?.name ?? "") : "");
  const [role, setRole] = useState(bot?.role ?? "");
  const [model, setModel] = useState<ModelChoice | null>(null);
  const [project, setProject] = useState("");
  const [allowed, setAllowed] = useState(bot?.projects ?? []);
  const [notes, setNotes] = useState<Note[]>(bot?.notes ?? []);
  const action = useAction(held.plain);
  const offered = useSessionModels(kind === "new" ? root : undefined, "new");
  const { projects, available, canRemove, notice } = projectChoices(projectList, allowed);
  function changeAllowed(next: string[]) {
    setAllowed(next);
    setNotes(notes.map((n) => ({ ...n, projects: n.projects.filter((id) => next.includes(id)) })));
  }
  const stale = held.data.snapshot.version !== version;
  const invalidProject = kind === "task" && project !== "" && !available.some((p) => p.workspace === project);
  const disabled =
    action.pending || stale || invalidProject || !name.trim() || notes.some((n) => !n.text.trim());
  const save = async () => {
    if (disabled) return;
    const result = await action.run(async (ctx) => {
      if (kind === "new")
        return held.plain.create({ version, name: name.trim(), role, ...(model ? { model } : {}) }, ctx);
      if (!bot) throw new Error("找不到 Bot");
      if (kind === "task")
        return held.plain.start(
          { id: bot.id, name: name.trim(), version, ...(project ? { project: project as WorkspaceId } : {}) },
          ctx,
        );
      await held.plain.edit(
        {
          version,
          id: bot.id,
          archived: tab === "归档" ? !bot.archived : bot.archived,
          name: name.trim(),
          role,
          projects: allowed,
          notes,
        },
        ctx,
      );
      return undefined;
    });
    if (result.kind === "done") close(result.value);
  };
  const update = (index: number, note: Note) => setNotes(notes.map((n, i) => (i === index ? note : n)));
  const archive = kind === "manage" && tab === "归档";
  let submitLabel = kind === "manage" ? "保存" : "创建";
  if (archive) submitLabel = bot?.archived ? "恢复 Bot" : "归档 Bot";
  return (
    <form
      className={styles.editor}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !action.pending && !e.defaultPrevented) {
          e.stopPropagation();
          close();
        }
      }}
    >
      <div className={styles.line}>
        <button type="button" disabled={action.pending} onClick={() => close()}>
          ‹ 返回
        </button>
        <strong className={styles.cut}>{kind === "manage" ? bot?.name : titles[kind]}</strong>
      </div>
      {kind === "manage" && (
        <div className={styles.buttons}>
          {tabs.map((t) => (
            <button
              type="button"
              key={t}
              aria-pressed={t === tab}
              className={t === tab ? styles.primary : ""}
              onClick={() => setTab(t)}
            >
              {t}
            </button>
          ))}
        </div>
      )}
      {tab === "档案" && (
        <>
          <label>
            {kind === "task" ? "任务标题" : "名称"}
            <input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          {kind === "task" ? (
            <label>
              工作位置
              <select value={project} onChange={(e) => setProject(e.target.value)}>
                <option value="">独立空目录</option>
                {invalidProject && (
                  <option value={project} disabled>
                    项目暂不可用
                  </option>
                )}
                {available.map((p) => (
                  <option value={p.workspace} key={p.workspace}>
                    {p.name}
                  </option>
                ))}
              </select>
              <small>只列出已授权项目。创建后在中间输入任务内容。</small>
            </label>
          ) : (
            <>
              <label>
                职责
                <textarea
                  rows={4}
                  maxLength={4000}
                  placeholder="希望这个 Bot 怎么帮你？"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                />
              </label>
              <p className={styles.muted}>项目管理员可能看到任务中的职责和记忆。</p>
              {bot ? (
                <ChangeModel workspace={bot.main as WorkspaceId} />
              ) : (
                <>
                  <ModelPicker
                    models={offered.kind === "ready" ? offered.rows : undefined}
                    value={model}
                    onChange={setModel}
                  />
                  <p className={styles.muted}>可以稍后选择已授权的远程模型。</p>
                </>
              )}
            </>
          )}
        </>
      )}
      {tab === "项目" && (
        <>
          <p className={styles.muted}>勾选后可在该项目创建任务。取消授权将清除对应的记忆勾选。{privacy}</p>
          {!notice && !projects.length && <p>暂无可用项目</p>}
          {projects.map((p) => (
            <label key={p.workspace}>
              <input
                type="checkbox"
                checked={allowed.includes(p.workspace)}
                onChange={() => changeAllowed(toggle(allowed, p.workspace))}
              />
              {p.name}
            </label>
          ))}
          {canRemove && (
            <button type="button" onClick={() => changeAllowed(available.map((p) => p.workspace))}>
              移除不可用项目
            </button>
          )}
        </>
      )}
      {tab === "记忆" && (
        <>
          <p className={styles.muted}>默认仅主对话使用。项目管理员可能看到勾选的记忆。{privacy}</p>
          {notes.map((note, i) => (
            <fieldset key={i}>
              <legend>记忆 {i + 1}</legend>
              <textarea
                required
                aria-label={`记忆 ${i + 1}`}
                maxLength={2000}
                rows={3}
                value={note.text}
                onChange={(e) => update(i, { ...note, text: e.target.value })}
              />
              {!note.projects.length && <small>仅主对话</small>}
              {available.map((p) => (
                <label key={p.workspace}>
                  <input
                    type="checkbox"
                    checked={note.projects.includes(p.workspace)}
                    onChange={() => update(i, { ...note, projects: toggle(note.projects, p.workspace) })}
                  />
                  {p.name}
                </label>
              ))}
              <button
                type="button"
                className={styles.muted}
                onClick={() => setNotes(notes.filter((_, j) => j !== i))}
              >
                删除此条
              </button>
            </fieldset>
          ))}
          <button type="button" onClick={() => setNotes([...notes, { text: "", projects: [] }])}>
            ＋ 添加记忆
          </button>
        </>
      )}
      {notice && (kind === "task" || tab === "记忆" || tab === "项目") && <p role="status">{notice}</p>}
      {invalidProject && !notice && <p role="alert">所选项目已不可用，请重新选择工作位置。</p>}
      {archive && (
        <p>
          {bot?.archived
            ? "恢复后重新启用 Bot 及已授权记忆。"
            : "归档后停止新增引用，保留原生会话，运行中的任务不会停止。"}
        </p>
      )}
      {stale && !action.pending && !action.error && <p role="alert">资料已更新，请返回后重新打开。</p>}
      {action.error && (
        <p role="alert" className={styles.error}>
          {action.error}。
          {kind === "manage"
            ? "请核对权限和档案。"
            : "请返回 Bots 查看「重试关联」。若没有该入口，请核对工作区中的同名会话后用原名称重试。"}
        </p>
      )}
      <div className={styles.buttons}>
        <button type="button" disabled={action.pending} onClick={() => close()}>
          取消
        </button>
        <button type="submit" className={`${styles.primary} ${styles.grow}`} disabled={disabled}>
          {action.pending ? "保存中…" : submitLabel}
        </button>
      </div>
    </form>
  );
}
