import { arr, bool, int, method, obj, oneOf, opt, Server, SessionId, str, type Static, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { learningPlugin } from "./plugin.ts";

const index = int({ min: 0 });
const id = str({ min: 1, max: 80, pattern: "^[a-z0-9][a-z0-9-]*$" });
const short = str({ min: 1, max: 200 });
const detail = str({ min: 1, max: 4000 });
export const Goal = obj({ text: short, criteria: detail });
export type Goal = Static<typeof Goal>;
const Turn = obj({ role: oneOf("user", "assistant"), text: str({ max: 16000 }) });
export type Turn = Static<typeof Turn>;
export const Draft = obj({ id, turns: arr(Turn), candidates: arr(Goal), session: opt(WorkspaceId), selected: opt(index) });
export type Draft = Static<typeof Draft>;
export const ActiveGoal = obj({ goal: Goal, backlog: arr(Goal), draft: id });
export type ActiveGoal = Static<typeof ActiveGoal>;
const Milestone = obj({ task: detail, criteria: detail });
const Chapter = obj({ title: short, lessons: arr(short), milestone: opt(Milestone) });
export const Outline = obj({
  title: short, outcome: detail, why: detail, chapters: arr(Chapter),
  project: opt(obj({ name: short, description: detail })),
});
export type Outline = Static<typeof Outline>;
export const Course = obj({ id, goal: Goal, outline: Outline });
export type Course = Static<typeof Course>;
export const Review = obj({ state: oneOf("passed", "rework", "skipped"), feedback: str({ max: 4000 }), submitted: str({ max: 8000 }), path: opt(str({ max: 1000 })) });
export type Review = Static<typeof Review>;
const Position = { chapter: index, lesson: index };
export const Progress = obj({ ...Position, read: arr(str()), experiments: arr(str()), reviews: arr(arr(Review)), archived: bool(), completed: bool() });
export type Progress = Static<typeof Progress>;
export const CourseState = obj({ course: Course, progress: Progress });
export type CourseState = Static<typeof CourseState>;
const PendingSidecar = obj({ session: WorkspaceId, course: id, chapter: index, lesson: index, at: int({ min: 0 }) });
export type PendingSidecar = Static<typeof PendingSidecar>;

export const Snapshot = obj({
  draft: opt(Draft), goal: opt(ActiveGoal), outline: opt(Outline), active: opt(CourseState), archived: arr(CourseState),
  plan: opt(WorkspaceId), pending: arr(PendingSidecar),
});
export type Snapshot = Static<typeof Snapshot>;
const Chat = obj({ session: opt(WorkspaceId), turns: arr(Turn) });
export type Chat = Static<typeof Chat>;/** 已登记的支线会话（首条消息后归入本章）。 */
export const Sidecar = obj({ session: WorkspaceId, title: short, chapter: index, lesson: index });
export type Sidecar = Static<typeof Sidecar>;
/** 一节的数据：讲义 + 课堂会话（页面内嵌原生会话帧）+ 已登记支线 + 刚开支线未发首条消息的会话（页面直进新建态）。 */
export const LessonData = obj({ handout: opt(str({ max: 48000 })), classroom: opt(WorkspaceId), sidecars: arr(Sidecar), openedSidecar: opt(WorkspaceId) });
export type LessonData = Static<typeof LessonData>;
/** 未发首条消息的支线（页面可直接打开；不产生章节记录）。 */
/** 定课/支线待登记会话列表文件的结构（sessions.json，每门课一份）。 */
export const CourseSessions = obj({
  classrooms: arr(obj({ chapter: index, lesson: index, session: WorkspaceId })),
  sidecars: arr(obj({ session: WorkspaceId, title: short, chapter: index, lesson: index, registered: bool(), at: int({ min: 0 }) })),
});
export type CourseSessions = Static<typeof CourseSessions>;
const LessonKey = { course: id, ...Position };
export type LessonKey = { course: string; chapter: number; lesson: number };
const CourseCommand = obj({ course: id });
/**
 * Learning（每 project 一个对象）：页面持有 snapshot（状态机权威视图），方法驱动确认门、
 * 讲义、推进、里程碑与支线。project 从 params 来，方法不再携带。
 */
export const Learning = learningPlugin.remote("learning", {
  version: 1,
  params: { project: WorkspaceId },
  hostAddress: () => Server(),
  admission: obj({ project: WorkspaceId }),
  state: { snapshot: Snapshot },
  methods: {
    /** 开始定课：建定课会话与草稿，注入目标阶段指令。 */
    startPlan: method(obj({}), Snapshot),
    /** 读定课会话最新 AI 回复，解析结构化块（候选目标 / 大纲），更新草稿与大纲。 */
    syncPlan: method(obj({ draft: id }), Snapshot),
    selectGoal: method(obj({ draft: id, index }), Snapshot),
    confirmGoal: method(obj({ draft: id, index }), Snapshot),
    /** 门 2：唯一建课路径（course.json + progress.json 落盘，幂等）。 */
    confirmCourse: method(obj({ draft: id }), Snapshot),
    lesson: method(obj(LessonKey), LessonData),
    projectEntries: method(CourseCommand, arr(str())),
    /** 进入某节触发讲义生成（已有讲义直接返回）；失败重试只影响本节。 */
    generate: method(obj(LessonKey), LessonData),
    advance: method(obj(LessonKey), Snapshot),
    experiment: method(obj({ ...LessonKey, checked: bool() }), Snapshot),
    /** 综合任务提交：课堂会话评定，通过/返工；不移动主线位置。 */
    review: method(obj({ ...LessonKey, text: detail, path: opt(str({ max: 1000 })) }), Snapshot),
    skip: method(obj(LessonKey), Snapshot),
    /** 带讲义开支线：建支线会话（未发消息不产生记录）。 */
    openSidecar: method(obj(LessonKey), LessonData),
    /** 支线首条消息发出后归入本章。 */
    checkSidecar: method(obj(LessonKey), LessonData),
    /** 课程完成后定新课：归档当前课，保留目标回定课。 */
    nextCourse: method(CourseCommand, Snapshot),
  },
});
/** 课堂/定课/支线的 prompt 注入（worker 调，服务端按会话身份作答）。 */
export const Brain = learningPlugin.remote("brain", {
  version: 1,
  params: {},
  hostAddress: () => Server(),
  admission: obj({ session: SessionId }),
  state: {},
  methods: { render: method(obj({ conversation: ConversationKey }), str()) },
});
export const LearningApp = learningPlugin.app("app");
