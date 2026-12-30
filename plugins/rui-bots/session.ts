import {
  callerKeyOf,
  type Ctx,
  forbidden,
  idOf,
  invalid,
  type PersonId,
  type PiRoamPrincipal,
  ThingsList,
  until,
  Workspace,
  type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { makeWorkspace, Things, WorkspaceKindOf } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { sessionInput, type Access } from "./policy.ts";
export type Scope = Ctx<PiRoamPrincipal>;

async function access(person: PersonId, workspace: WorkspaceId, ctx: Scope) {
  const things = await ctx.get(Things, {});
  return things.answerOf(
    { workspace, thing: workspace, callerKey: callerKeyOf({ kind: "person", person }) },
    ctx,
  );
}
export async function canMake(person: PersonId, workspace: WorkspaceId, ctx: Scope) {
  const row = await access(person, workspace, ctx);
  return (
    row?.makes?.includes(SessionWorkspace.name) === true &&
    (await ctx.get(WorkspaceKindOf, { workspace })).kind.value === Project.name
  );
}
export async function inspect(person: PersonId, session: WorkspaceId, ctx: Scope): Promise<Access> {
  const things = await ctx.get(Things, {});
  const pi = await things.pi({}, ctx);
  const row = await access(person, session, ctx);
  if (!row?.ticks.includes("share")) throw forbidden("inaccessible session");
  const info = (await ctx.get(Workspace, { workspace: session })).info.value;
  if (!info.present || info.kind !== SessionWorkspace.name || !info.parent)
    throw forbidden("missing session");
  const project = info.parent === pi ? "" : info.parent;
  return {
    session,
    project,
    private: info.private,
    allowed: !project || (await canMake(person, project, ctx)),
  };
}
export async function sessionAgent(main: WorkspaceId, ctx: Scope) {
  const list = await ctx.get(ThingsList, { workspace: main, kind: AgentKind.name, from: "" });
  const own = (await until(list.list, () => true, ctx)).rows.find((r) => r.from === null);
  const thing = own && idOf(AgentKind, own);
  if (!thing) throw invalid("args", "missing session agent");
  return ctx.get(AgentKind.contract, { workspace: main, thing });
}
export async function modelOf(main: WorkspaceId, ctx: Scope) {
  return (await sessionAgent(main, ctx)).model.value;
}
export async function createSession(
  person: PersonId,
  title: string,
  project: WorkspaceId | undefined,
  model: ModelChoice | null | undefined,
  ctx: Scope,
  fromFirstMessage = false,
) {
  const things = await ctx.get(Things, {});
  const workspace = project ?? (await things.pi({}, ctx));
  const allowed = project
    ? await canMake(person, workspace, ctx)
    : (await access(person, workspace, ctx))?.makes?.includes(SessionWorkspace.name);
  if (!allowed) throw forbidden("cannot make session here");
  if (!title.trim()) throw invalid("args", "empty name");
  const made = await makeWorkspace(
    things,
    SessionWorkspace,
    {
      workspace,
      name: title.trim(),
      input: {
        ...sessionInput(project ?? ""),
        ...(model ? { model } : {}),
        ...(fromFirstMessage ? { nameFromFirstMessage: true } : {}),
      },
      by: { kind: "person", person },
    },
    ctx,
  );
  return made.workspace;
}
