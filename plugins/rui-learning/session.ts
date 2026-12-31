import {
  callerKeyOf,
  type Ctx,
  forbidden,
  idOf,
  type PersonId,
  type PiRoamPrincipal,
  sessionOf,
  ThingsList,
  until,
  Workspace,
  withTicks,
  type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation, AgentKind, SessionControl, SessionWorkspace, type LocationChoiceInput } from "@earendil-works/pi-roam/v1/sessions";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { learningPlugin } from "./plugin.ts";

export type Scope = Ctx<PiRoamPrincipal>;

/** 这个 workspace 是否是「project 工作区」（Learning 应用锚定在 project 上）。 */
export async function isProject(workspace: WorkspaceId, ctx: Scope): Promise<boolean> {
  const kind = await ctx.get(Workspace, { workspace });
  const info = kind.info.value;
  return info.present && info.kind === Project.name;
}

/** project 的学习文件夹：它的 fixed Session defaults 的 location（无文件夹的项目拒绝服务）。 */
export async function projectFolder(project: WorkspaceId, ctx: Scope): Promise<string> {
  return (await projectLocation(project, ctx)).location.folder;
}

export async function projectLocation(project: WorkspaceId, ctx: Scope) {
  const info = (await ctx.get(Workspace, { workspace: project })).info.value;
  if (!info.present) throw forbidden("learning: missing project");
  const defaults = await nearestDefaults(project, ctx);
  if (defaults.location === null || defaults.location.kind !== "folder")
    throw forbidden("learning: project has no folder");
  return defaults.location;
}

/** 在 project 下建一个私有会话（课堂 / 定课 / 支线共用）。 */
export async function createSession(
  person: PersonId,
  project: WorkspaceId,
  title: string,
  model: ModelChoice | null | undefined,
  ctx: Scope,
  location?: LocationChoiceInput,
): Promise<WorkspaceId> {
  const things = await ctx.get(Things, {});
  const made = await makeWorkspace(
    things,
    SessionWorkspace,
    {
      workspace: project,
      name: title,
      input: { shared: false, ...(model ? { model } : {}), ...(location ? { location } : {}) },
      by: { kind: "person", person },
    },
    ctx,
  );
  return made.workspace;
}

/** 服务端以插件身份向会话投一条消息。 */
export async function sendToSession(session: WorkspaceId, text: string, requestId: string, ctx: Scope): Promise<void> {
  const control = await ctx.get(SessionControl, { session: sessionOf(session) });
  await control.send({
    text,
    author: { kind: "plugin", plugin: learningPlugin.name, name: "Learning" },
    requestId,
  }, ctx);
}

/** 读会话最新答案（不启动工作）。 */
export async function latestAnswer(session: WorkspaceId, ctx: Scope): Promise<{ state: "working" | "idle"; text: string }> {
  const control = await ctx.get(SessionControl, { session: sessionOf(session) });
  const answer = await control.answer({}, ctx);
  return { state: answer.state, text: answer.answers.at(-1)?.text ?? "" };
}

/** 检查 caller 是本人且可读该 workspace（admission 用）。 */
export async function admitPerson(person: PersonId, workspace: WorkspaceId, ctx: Scope): Promise<void> {
  const things = await ctx.get(Things, {});
  const answer = await things.answerOf(
    { workspace, thing: workspace, callerKey: callerKeyOf({ kind: "person", person }) },
    ctx,
  );
  if (!answer?.ticks.includes("read")) throw forbidden("learning: inaccessible workspace");
}

/** Agent 的存在早于第一条输入，支线登记以课堂记录中的用户消息为准。 */
export async function hasUserInput(session: WorkspaceId, ctx: Scope): Promise<boolean> {
  const list = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
  const { rows } = await until(list.list, () => true, ctx);
  const thing = rows[0] && idOf(AgentKind, rows[0]);
  if (!thing) return false;
  const agent = await ctx.get(AgentKind.contract, { workspace: session, thing });
  const conversation = await until(agent.main, () => true, ctx);
  if (!conversation) return false;
  const feed = await ctx.get(AgentConversation, { session: sessionOf(session), conversation });
  const read = withTicks(feed, "read");
  if (!read) return false;
  const { items } = await read.entries({ limit: 50, order: "ascending" }, ctx);
  return items.some((entry) => {
    const input = entry as { kind?: string; data?: { author?: { kind?: string } } };
    return input.kind === "pi.harness.input" && input.data?.author?.kind === "person";
  });
}
