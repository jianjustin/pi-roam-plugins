import type { Course, LessonData } from "./contract.ts";

/** 讲义生成器依赖的会话能力（服务端用 SessionControl 实现，测试里注入假件）。 */
export interface HandoutSession {
	/** 向课堂会话投递一条生成指令。 */
	send(text: string): Promise<void>;
	/** 读会话最新答案（idle：本轮已结束）。 */
	answer(): Promise<{ state: "working" | "idle"; answers: { text: string }[] }>;
	/** 两次轮询之间的等待。 */
	wait(ms?: number): Promise<void>;
	/** 最多轮询次数，超过即失败。 */
	attempts: number;
}

/** 讲义标记：AI 按这个约定输出，解析容错。 */
const MARK = "<!-- learning:handout -->";

function prompt(course: Course, chapter: number, lesson: number): string {
	const spec = course.outline.chapters[chapter];
	const title = spec?.lessons[lesson] ?? "";
	const milestone = spec?.milestone;
	const lines = [
		`请为《${course.outline.title}》第 ${chapter + 1} 章「${spec?.title ?? ""}」第 ${lesson + 1} 节「${title}」生成本节讲义。`,
		`课程目标：${course.goal.text}（学完能做什么：${course.goal.criteria}）`,
		"讲义用简体中文，直接输出以下结构，不要额外说明：",
		`${MARK}`,
		"# <本节标题>",
		"## 讲解",
		"（围绕本节问题的讲解，用可复现的例子）",
		"## 例子",
		"（至少一个能亲手做的例子）",
		"## 动手验证",
		"（步骤化：做什么、预期看到什么、如何确认）",
	];
	if (milestone) {
		lines.push("## 综合任务", `（本章综合任务：${milestone.task}；完成判据：${milestone.criteria}。请说明本节内容如何为综合任务做准备，并给出提交什么材料才算完成。）`);
	}
	return lines.join("\n");
}

function parse(text: string): string | undefined {
	const at = text.indexOf(MARK);
	if (at < 0) return undefined;
	return text.slice(at + MARK.length).trim() || undefined;
}

/** 讲义生成状态机：pending → loading → ready | failed；重试只影响本节。 */
export class HandoutEngine {
	readonly #session: HandoutSession;

	constructor(session: HandoutSession) {
		this.#session = session;
	}

	/**
	 * 进入某节时调用。已有讲义直接返回；否则向课堂会话发生成指令并轮询答案。
	 * 失败返回 failed（不抛错，不触碰课程结构与进度），重试即再调一次。
	 */
	async ensure(course: Course, chapter: number, lesson: number, existing: Pick<LessonData, "handout"> | undefined): Promise<{ state: "ready" | "failed"; handout?: string }> {
		if (existing?.handout && existing.handout.trim()) return { state: "ready", handout: existing.handout };
		await this.#session.send(prompt(course, chapter, lesson));
		for (let attempt = 0; attempt < this.#session.attempts; attempt += 1) {
			await this.#session.wait(attempt === 0 ? 400 : 1200);
			const { state, answers } = await this.#session.answer();
			if (state === "idle" && answers.length > 0) {
				const handout = parse(answers.at(-1)?.text ?? "");
				if (handout) return { state: "ready", handout };
				return { state: "failed" };
			}
		}
		return { state: "failed" };
	}
}

export { MARK, prompt as handoutPrompt, parse as parseHandout };
