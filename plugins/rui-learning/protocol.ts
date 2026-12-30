import type { Course, Goal, LessonData, Outline, Review, Snapshot, Turn } from "./contract.ts";
import { lessonKey } from "./workflow.ts";

/**
 * 定课协议：定课会话里 AI 按约定输出结构化块，服务端解析后驱动状态机。
 * 块标记刻意用 HTML 注释，讲义渲染与普通阅读都不显示。
 */
const CANDIDATES = "<!-- learning:goals ";
const OUTLINE = "<!-- learning:outline ";
const TAG_END = "-->";

function blocks(text: string, mark: string): string[] {
  const found: string[] = [];
  let at = text.indexOf(mark);
  while (at >= 0) {
    const end = text.indexOf(TAG_END, at + mark.length);
    if (end < 0) break;
    found.push(text.slice(at + mark.length, end));
    at = text.indexOf(mark, end);
  }
  return found;
}

function lastBlock(text: string, mark: string): string | undefined {
  return blocks(text, mark).at(-1);
}

/** 解析候选目标块：每行一个 JSON（text/criteria）。 */
export function parseGoals(text: string): Goal[] {
  const raw = lastBlock(text, CANDIDATES);
  if (raw === undefined) return [];
  const goals: Goal[] = [];
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const goal = JSON.parse(trimmed) as Goal;
      if (typeof goal.text === "string" && goal.text.trim() && typeof goal.criteria === "string") goals.push(goal);
    } catch {
      // 不是 JSON 的行忽略（AI 的说明文字）。
    }
  }
  return goals;
}

/** 解析大纲块：一个 JSON（Outline）。 */
export function parseOutline(text: string): Outline | undefined {
  const raw = lastBlock(text, OUTLINE);
  if (raw === undefined) return undefined;
  try {
    const outline = JSON.parse(raw) as Outline;
    return Array.isArray(outline.chapters) && outline.chapters.length > 0 ? outline : undefined;
  } catch {
    return undefined;
  }
}

/** 定课会话的系统指令：目标阶段。 */
export function goalPrompt(goal: Goal | undefined): string {
  return [
    "你是定课助手。帮用户把想法变成明确的学习目标，再一起定出一门课。",
    goal ? `当前已确认目标：${goal.text}（判据：${goal.criteria}）。` : "",
    "用户想法模糊时，用背景、动机、基础、时间四类问题追问，3 轮内给出候选；想法明确时复述一次即可。",
    "给出候选目标时，输出一个块（每个候选一行 JSON，不要其他内容在里面）：",
    `${CANDIDATES}${JSON.stringify({ text: "目标一句话", criteria: "学完能做什么" })}${TAG_END}`,
    "给出完整课程大纲时，输出一个块：",
    `${OUTLINE}{"title":"课程名","outcome":"学完能做什么","why":"为什么这样安排","chapters":[{"title":"章名","lessons":["节名"],"milestone":{"task":"综合任务","criteria":"完成判据"}}],"project":{"name":"实验项目名","description":"一句话"}}${TAG_END}`,
    "项目类课程 2-4 个里程碑挂在章上；非项目类不要 project、不要 milestone。大纲随对话调整实时重发整个块。其余回复正常对话，不要重复输出块。",
  ].filter(Boolean).join("\n");
}

/** 上课会话的系统指令：讲义已同步为上下文，课堂对答围绕本节。 */
export function classPrompt(course: Course, chapter: number, lesson: number, handout: string | undefined): string {
  const spec = course.outline.chapters[chapter];
  const milestone = spec?.milestone;
  return [
    `你在给用户上一对一的课：《${course.outline.title}》第 ${chapter + 1} 章「${spec?.title ?? ""}」第 ${lesson + 1} 节「${spec?.lessons[lesson] ?? ""}」。`,
    `课程目标：${course.goal.text}（学完能做什么：${course.goal.criteria}）`,
    handout ? `本节讲义（右栏正在展示，回答与它一致）：\n${handout.slice(0, 4000)}` : "本节讲义尚未生成。",
    milestone ? `本章有综合任务：${milestone.task}（判据：${milestone.criteria}）。用户的提问若与综合任务相关，提醒对照判据。` : "",
    "用简体中文，讲解给可复现的例子；追问留在本节课堂内。用户说「已读，继续下一节」时提醒他们在界面上点按钮推进。",
  ].filter(Boolean).join("\n");
}

/** 支线会话的系统指令：带本节讲义深挖。 */
export function sidecarPrompt(course: Course, chapter: number, lesson: number, handout: string | undefined): string {
  const spec = course.outline.chapters[chapter];
  return [
    `这是《${course.outline.title}》第 ${chapter + 1} 章「${spec?.title ?? ""}」第 ${lesson + 1} 节「${spec?.lessons[lesson] ?? ""}」的支线讨论：用户带着本节讲义来深挖，主线进度不受影响。`,
    handout ? `本节讲义（回答可引用它）：\n${handout.slice(0, 4000)}` : "",
    "用简体中文，比课堂更深入，但围绕本节主题。",
  ].filter(Boolean).join("\n");
}

/** 综合任务的评定指令与结果解析（passed/rework）。 */
export const REVIEW_MARK = "<!-- learning:review ";

export function reviewPrompt(course: Course, chapter: number, submitted: string, path: string | undefined): string {
  const milestone = course.outline.chapters[chapter]?.milestone;
  return [
    "请评定用户提交的综合任务。对照完成判据严格评定：达成判据才算通过；证据不足给返工意见。",
    `课程：《${course.outline.title}》；目标：${course.goal.text}`,
    `综合任务：${milestone?.task ?? ""}`,
    `完成判据：${milestone?.criteria ?? ""}`,
    `用户提交说明：${submitted}`,
    path ? `代码/文件路径：${path}` : "",
    "评定后输出一个块：",
    `${REVIEW_MARK}${JSON.stringify({ state: "passed 或 rework", feedback: "一两句理由；返工时给出要补什么" })}${TAG_END}`,
  ].filter(Boolean).join("\n");
}

export function parseReview(text: string): { state: "passed" | "rework"; feedback: string } | undefined {
  const raw = lastBlock(text, REVIEW_MARK);
  if (raw === undefined) return undefined;
  try {
    const review = JSON.parse(raw) as { state: string; feedback: string };
    if (review.state === "passed" || review.state === "rework") return { state: review.state, feedback: review.feedback };
    return undefined;
  } catch {
    return undefined;
  }
}

/** 定课会话的对话记录形状（对齐 contract 的 Chat）。 */
export function chatOf(turns: Turn[]): { session?: string; turns: Turn[] } {
  return { turns };
}

export { lessonKey };
export type { Course, Goal, Review, Snapshot };
