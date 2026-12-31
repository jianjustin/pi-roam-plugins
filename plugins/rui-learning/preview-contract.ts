import { arr, bool, int, method, obj, oneOf, opt, Server, str, ThingId, WorkspaceId, type Static } from "@earendil-works/pi-roam/v1";
import { learningPlugin } from "./plugin.ts";

const line = str({ min: 1, max: 160 });
const text = str({ min: 1, max: 6000 });
const stageIndex = int({ min: 0, max: 2 });
const Stage = obj({ stage: stageIndex });
export const PreviewPlan = obj({ title: line, goal: text, outcome: text, milestones: arr(line, { min: 3, max: 3 }) });
export type PreviewPlan = Static<typeof PreviewPlan>;
const canvasFields = { session: WorkspaceId, board: ThingId };
export const CanvasRef = obj(canvasFields);
export type CanvasRef = Static<typeof CanvasRef>;
const CanvasLink = obj({ stage: stageIndex, ...canvasFields });
const evidenceFields = { stage: stageIndex, scenario: line, prediction: text, tradeoff: text, kind: oneOf("design", "experiment", "pending"), observation: opt(text) };
const EvidenceInput = obj(evidenceFields);
export type EvidenceInput = Static<typeof EvidenceInput>;
const Evidence = obj({ ...evidenceFields, result: text, canvas: opt(CanvasRef), at: line });
const WalkthroughDraft = obj({ stage: stageIndex, scenario: line, prediction: text });
const Interview = obj({ talk: text, variant: text, reply: opt(text), feedback: opt(text) });
export const PreviewProject = obj({
  id: line, plan: PreviewPlan, folder: text, current: stageIndex, completed: bool(),
  canvases: arr(CanvasLink), records: arr(Evidence), interview: opt(Interview), walkthroughDraft: opt(WalkthroughDraft),
});
export type PreviewProject = Static<typeof PreviewProject>;
const Preview = obj({ folder: text, draft: opt(PreviewPlan), active: opt(PreviewProject) });
export type Preview = Static<typeof Preview>;

export const LearningPreview = learningPlugin.remote("preview", {
  version: 1,
  params: { project: WorkspaceId },
  hostAddress: () => Server(),
  admission: obj({ project: WorkspaceId }),
  state: {},
  methods: {
    load: method(obj({}), Preview),
    saveDraft: method(PreviewPlan, Preview),
    confirm: method(PreviewPlan, Preview),
    canvas: method(Stage, CanvasRef),
    savePrediction: method(WalkthroughDraft, Preview),
    saveEvidence: method(EvidenceInput, Preview),
    advance: method(Stage, Preview),
    practice: method(obj({ talk: text, reply: opt(text) }), Preview),
  },
});