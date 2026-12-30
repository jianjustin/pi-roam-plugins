import {
  arr,
  bool,
  int,
  method,
  obj,
  opt,
  PersonId,
  Server,
  SessionId,
  type Static,
  str,
  WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { botsPlugin } from "./plugin.ts";

export const Sessions = botsPlugin.selection("sessions", {
  kinds: [SessionWorkspace],
  depth: "below",
  sort: [{ by: "touchedAt", dir: "desc" }],
});

const version = int({ min: 0 });
const name = str({ min: 1, max: 80 });
const profile = { name, role: str({ max: 4000 }) };
const fields = {
  ...profile,
  archived: bool(),
  projects: arr(str()),
  notes: arr(obj({ text: str({ min: 1, max: 2000 }), independent: opt(bool()), projects: arr(str()) })),
};
const draftId = opt(str({ min: 1, max: 80 }));
const record = obj({
  ...fields,
  id: str(),
  main: str(),
  tasks: arr(obj({ session: str(), project: str(), draftId })),
});
const pending = obj({
  draftId,
  session: WorkspaceId,
  name,
  role: opt(profile.role),
  id: opt(str()),
  project: opt(WorkspaceId),
});
export type Pending = Static<typeof pending>;
export const Snapshot = obj({ version, bots: arr(record), pending: opt(arr(pending)) });
export type Snapshot = Static<typeof Snapshot>;
export const Roster = botsPlugin.remote("roster", {
  version: 3,
  params: {},
  hostAddress: () => Server(),
  admission: obj({ person: PersonId }),
  state: { snapshot: Snapshot },
  methods: {
    create: method(obj({ ...profile, version, model: opt(ModelChoice) }), WorkspaceId),
    start: method(
      obj({
        version,
        id: str(),
        name,
        project: opt(WorkspaceId),
        draftId,
        resume: opt(WorkspaceId),
        model: opt(ModelChoice),
      }),
      WorkspaceId,
    ),
    retryLink: method(obj({ version, session: WorkspaceId }), WorkspaceId),
    edit: method(obj({ ...fields, version, id: str() })),
  },
});
export const Brain = botsPlugin.remote("brain", {
  version: 2,
  params: {},
  hostAddress: () => Server(),
  admission: obj({ session: SessionId }),
  state: {},
  methods: { render: method(obj({ conversation: ConversationKey }), str()) },
});
