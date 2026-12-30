import {
  allow,
  constant,
  defineFacet,
  deny,
  forbidden,
  invalid,
  type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { serveSelections } from "@earendil-works/pi-roam/v1/server";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { linkSession, type Request } from "./recovery.ts";
import { Brain, Roster, Sessions, type Pending, type Snapshot } from "./contract.ts";
import { contextFor, restrict } from "./policy.ts";
import { canMake, createSession, inspect, modelOf, sessionAgent, type Scope } from "./session.ts";
import { decode, serveStore, Store } from "./store.ts";

export default defineFacet((host) => {
  const uncommitted = new Map<string, Map<string, Pending>>();
  const queues = new Map<string, Promise<void>>();
  serveStore(host);
  serveSelections(host, [Sessions]);
  host.serve(
    Roster,
    (_params, _principal, { person }, self) => {
      const store = self.get(Store, {});
      const row = self.liveQuery(store.rows.one, { person }, { first: 1 });
      // Serialize creation across this person's tabs before making a native session.
      function mutate<T>(version: number, ctx: Scope, fn: (next: Snapshot) => Promise<T>) {
        const run = (queues.get(person) ?? Promise.resolve()).then(async () => {
          const next = await store.load({ person }, ctx);
          if (next.version !== version) throw invalid("args", "stale version");
          return fn(next);
        });
        const cleanup = () => {
          if (queues.get(person) === tail) queues.delete(person);
        };
        const tail: Promise<void> = run.then(cleanup, cleanup);
        queues.set(person, tail);
        return run;
      }
      async function link(
        next: Snapshot,
        request: Request,
        ctx: Scope,
        model?: ModelChoice,
        retry = false,
        resume?: WorkspaceId,
      ) {
        const { id, project, name } = request;
        if (id !== undefined) {
          const bot = next.bots.find((b) => b.id === id);
          if (!bot || bot.archived || (project && !bot.projects.includes(project)))
            throw forbidden("unavailable task");
          const main = await inspect(person, bot.main as WorkspaceId, ctx);
          if (!main.private || main.project) throw forbidden("main unavailable");
        }
        const memory = uncommitted.get(person) ?? new Map<string, Pending>();
        try {
          return await linkSession(
            next,
            request,
            memory,
            {
              create: async () => {
                if (retry) throw forbidden("missing retry");
                const choice = model ?? (id ? await modelOf(id as WorkspaceId, ctx) : null);
                return createSession(person, name, project, choice, ctx, request.draftId !== undefined);
              },
              verify: async (session) => {
                const info = await inspect(person, session, ctx);
                if (!info.private || !info.allowed || info.project !== (project ?? ""))
                  throw forbidden("session unavailable");
              },
              save: (snapshot, session) =>
                store.save({ person, next: snapshot, ...(session ? { session } : {}) }, ctx),
            },
            resume,
          );
        } finally {
          if (memory.size) uncommitted.set(person, memory);
          else uncommitted.delete(person);
        }
      }
      return {
        snapshot: self.derive([row], ([{ rows }]) => decode(rows[0]?.data)),
        create: ({ name, role, model, version }, ctx) =>
          mutate(version, ctx, (next) => link(next, { name: name.trim(), role }, ctx, model)),
        start: ({ id, name, version, project, draftId, model, resume }, ctx) =>
          mutate(version, ctx, (next) =>
            link(
              next,
              { id, name: name.trim(), ...(project ? { project } : {}), ...(draftId ? { draftId } : {}) },
              ctx,
              model,
              false,
              resume,
            ),
          ),
        retryLink: ({ session, version }, ctx) =>
          mutate(version, ctx, async (next) => {
            const item = next.pending?.find((p) => p.session === session);
            if (!item) throw forbidden("missing retry");
            return link(next, item, ctx, undefined, true);
          }),
        edit: ({ id, version, name, role, archived, notes, projects }, ctx) =>
          mutate(version, ctx, async (next) => {
            const index = next.bots.findIndex((b) => b.id === id);
            const old = next.bots[index];
            if (!old || !name.trim() || notes.some((n) => !n.text.trim()))
              throw invalid("args", "invalid profile");
            for (const project of projects)
              if (!(await canMake(person, project as WorkspaceId, ctx)))
                throw forbidden("project access required");
            next.bots[index] = restrict({ ...old, name: name.trim(), role, archived, notes }, projects);
            await store.save({ person, next }, ctx);
            return null;
          }),
      };
    },
    { admit: (_, p) => constant(p.kind === "person" ? allow({ person: p.person }) : deny("people only")) },
  );
  host.serve(
    Brain,
    (_params, _principal, { session }, self) => {
      const store = self.get(Store, {});
      return {
        render: async ({ conversation }, ctx) => {
          const person = await store.find({ session }, ctx);
          if (!person) return "";
          const access = await inspect(person, session, ctx);
          const agent = await sessionAgent(session, ctx);
          if (agent.main.value !== conversation) return "";
          const { bots } = await store.load({ person }, ctx);
          const bot = bots.find((b) => b.main === session || b.tasks.some((t) => t.session === session));
          return bot ? contextFor(bot, access) : "";
        },
      };
    },
    {
      admit: (_, p) =>
        constant(p.kind === "worker" ? allow({ session: p.session }) : deny("session workers only")),
    },
  );
});
