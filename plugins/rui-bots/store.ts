import {
  eq,
  type FacetHost,
  invalid,
  method,
  nullable,
  obj,
  opt,
  PersonId,
  type PiRoamPrincipal,
  queries,
  query,
  str,
  WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Snapshot } from "./contract.ts";
import { botsPlugin } from "./plugin.ts";
import { accept } from "./policy.ts";

const Profiles = botsPlugin.table("profiles", {
  version: 1,
  columns: { person: PersonId, data: str() },
  key: ["person"],
});
const Owners = botsPlugin.table("owners", {
  version: 1,
  columns: { session: WorkspaceId, person: PersonId },
  key: ["session"],
});
export const Store = botsPlugin.local("store", {
  version: 1,
  params: {},
  members: {
    rows: queries(obj({ data: str() }), { one: obj({ person: PersonId }) }),
    load: method(obj({ person: PersonId }), Snapshot),
    find: method(obj({ session: WorkspaceId }), nullable(PersonId)),
    save: method(obj({ person: PersonId, next: Snapshot, session: opt(WorkspaceId) })),
  },
});
export function decode(data?: string): Snapshot {
  return data === undefined ? { version: 0, bots: [] } : JSON.parse(data);
}
export function serveStore(host: FacetHost<PiRoamPrincipal>) {
  host.serve(Store, (_params, self) => {
    const profiles = self.table(Profiles),
      owners = self.table(Owners);
    return {
      rows: self.queries(
        profiles,
        { reads: ["data"], map: ({ data }) => ({ data }) },
        { one: ({ person }: { person: PersonId }) => query(Profiles).where((r) => eq(r.person, person)) },
      ),
      load: ({ person }, ctx) =>
        self.tx(async (tx) => decode((await tx.get(profiles, { person }))?.data), ctx),
      find: ({ session }, ctx) =>
        self.tx(async (tx) => (await tx.get(owners, { session }))?.person ?? null, ctx),
      save: ({ person, next, session }, ctx) =>
        self.tx(async (tx) => {
          const old = decode((await tx.get(profiles, { person }))?.data);
          if (old.version !== next.version) throw invalid("args", "stale version");
          const version = accept(old.version, next.version, next.bots);
          if (session) {
            if (await tx.get(owners, { session })) throw invalid("args", "already linked");
            tx.put(owners, { session, person });
          }
          tx.put(profiles, { person, data: JSON.stringify({ ...next, version }) });
          return null;
        }, ctx),
    };
  });
}
