import { eq, method, obj, queries, query, str, type FacetHost, type PiRoamPrincipal, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { Snapshot } from "./contract.ts";
import { learningPlugin } from "./plugin.ts";

/** 每个 learning project 一行：整个学习状态的快照（乐观并发用 version，文件层为主数据源）。 */
const States = learningPlugin.table("states", {
  version: 1,
  columns: { project: WorkspaceId, data: str() },
  key: ["project"],
});

export const Store = learningPlugin.local("store", {
  version: 1,
  params: {},
  members: {
    rows: queries(obj({ data: str() }), { one: obj({ project: WorkspaceId }) }),
    load: method(obj({ project: WorkspaceId }), str()),
    save: method(obj({ project: WorkspaceId, data: str() })),
  },
});

export function empty(): Snapshot {
  return { draft: undefined, goal: undefined, outline: undefined, active: undefined, archived: [], plan: undefined, pending: [] };
}

export function decode(data?: string): Snapshot {
  return data === undefined || data === "" ? empty() : (JSON.parse(data) as Snapshot);
}

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
  host.serve(Store, (_params, self) => {
    const states = self.table(States);
    return {
      rows: self.queries(
        states,
        { reads: ["data"], map: ({ data }) => ({ data }) },
        { one: ({ project }: { project: WorkspaceId }) => query(States).where((row) => eq(row.project, project)) },
      ),
      load: ({ project }, ctx) =>
        self.tx(async (tx) => (await tx.get(states, { project }))?.data ?? "", ctx),
      save: ({ project, data }, ctx) =>
        self.tx(async (tx) => {
          tx.put(states, { project, data });
          return null;
        }, ctx),
    };
  });
}
