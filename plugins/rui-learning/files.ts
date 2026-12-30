import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ActiveGoal, Course, CourseSessions, CourseState, Draft, LessonData, Outline, Progress, Snapshot } from "./contract.ts";
import { lessonKey, newCourse } from "./workflow.ts";

/** 把值当作人可读的 JSON 写到临时文件再原子改名，避免半写文件。 */
async function writeJson(path: string, value: unknown): Promise<void> {
	const temp = `${path}.tmp`;
	await writeFile(temp, `${JSON.stringify(value, null, "\t")}\n`, "utf8");
	await rename(temp, path);
}

async function readJson<T>(path: string): Promise<T> {
	return JSON.parse(await readFile(path, "utf8")) as T;
}

/**
 * learning 工作区内的学习文件（userflow §5）：
 *   goals/draft.json + goals/active.json   草稿与已确认目标
 *   courses/<id>/{draft,course,progress}.json、chapters/<章>/lessons/<节>/handout.md 与 sidecar-*.json
 * 草稿与正式分离（确认大纲才写 course/progress）、结构与内容分离（结构 JSON、讲义 Markdown）、进度可独立恢复（progress.json 自足）。
 */
export class LearningFiles {
	readonly #root: string;

	constructor(root: string) {
		this.#root = root;
	}

	#goals(): string {
		return join(this.#root, "goals");
	}

	#course(course: string): string {
		return join(this.#root, "courses", course);
	}

	async saveDraft(draft: Draft): Promise<void> {
		await mkdir(this.#goals(), { recursive: true });
		await writeJson(join(this.#goals(), "draft.json"), draft);
	}

	async readDraft(): Promise<Draft | undefined> {
		return readJson<Draft>(join(this.#goals(), "draft.json")).catch(() => undefined);
	}

	/** 门 1：聚焦一个候选目标，其余存为备选；只写 goals/active.json，不建课。 */
	async confirmGoal(selected: number): Promise<ActiveGoal> {
		const draft = await this.readDraft();
		if (!draft) throw new Error("请先说出你的学习目标，再确认");
		const goal = draft.candidates[selected];
		if (goal === undefined) throw new Error("请先选择一个候选目标再确认");
		const active: ActiveGoal = {
			goal,
			backlog: draft.candidates.filter((_, index) => index !== selected),
			draft: draft.id,
		};
		await this.saveGoal(active);
		return active;
	}

	async saveGoal(goal: ActiveGoal): Promise<void> {
		await mkdir(this.#goals(), { recursive: true });
		await writeJson(join(this.#goals(), "active.json"), goal);
	}

	async readGoal(): Promise<ActiveGoal | undefined> {
		return readJson<ActiveGoal>(join(this.#goals(), "active.json")).catch(() => undefined);
	}

	async saveOutline(draft: string, outline: Outline): Promise<void> {
		await mkdir(this.#course(draft), { recursive: true });
		await writeJson(join(this.#course(draft), "draft.json"), { draft, outline });
	}

	/**
	 * 门 2：唯一建课路径。要求目标已确认、大纲草稿在盘；
	 * 原子地把 draft.json 改名为 outline.json 并写初始 progress.json，幂等（重试返回同一门课）。
	 */
	async confirmCourse(): Promise<Course> {
		const goal = await this.readGoal();
		if (!goal) throw new Error("确认目标之后才能确认大纲");
		const courseFolder = this.#course(goal.draft);
		const existing = await this.readCourse(goal.draft);
		if (existing) {
			const progress = await this.readProgress(existing.id);
			if (progress?.archived) throw new Error("课程已归档");
			if (!progress) await this.saveProgress(existing.id, newCourse(existing.id, existing.goal, existing.outline).progress);
			return existing;
		}
		const draftPath = join(courseFolder, "draft.json");
		let outline: Outline;
		try {
			outline = (await readJson<{ draft: string; outline: Outline }>(draftPath)).outline;
		} catch {
			throw new Error("请先让 AI 拟出大纲草稿，再确认大纲");
		}
		const course: Course = { id: goal.draft, goal: goal.goal, outline };
		await writeJson(join(courseFolder, "course.json"), course);
		await rename(draftPath, join(courseFolder, "outline.json"));
		const progress: Progress = newCourse(course.id, course.goal, course.outline).progress;
		await writeJson(join(courseFolder, "progress.json"), progress);
		if (course.outline.project) await mkdir(join(courseFolder, "project"), { recursive: true });
		return course;
	}

	async readCourse(course: string): Promise<Course | undefined> {
		return readJson<Course>(join(this.#course(course), "course.json")).catch(() => undefined);
	}

	async readProgress(course: string): Promise<Progress | undefined> {
		return readJson<Progress>(join(this.#course(course), "progress.json")).catch(() => undefined);
	}

	async saveProgress(course: string, progress: Progress): Promise<void> {
		await writeJson(join(this.#course(course), "progress.json"), progress);
	}

	#lesson(course: string, chapter: number, lesson: number): string {
		const chapterName = `ch${String(chapter + 1).padStart(2, "0")}`;
		const lessonName = `${String(lesson + 1).padStart(2, "0")}.md`;
		return join(this.#course(course), "chapters", chapterName, "lessons", lessonName);
	}

	async saveHandout(course: string, chapter: number, lesson: number, handout: string): Promise<void> {
		const folder = this.#lesson(course, chapter, lesson);
		await mkdir(folder, { recursive: true });
		await writeFile(join(folder, "handout.md"), handout, "utf8");
	}

	async readHandout(course: string, chapter: number, lesson: number): Promise<string | undefined> {
		try {
			return await readFile(join(this.#lesson(course, chapter, lesson), "handout.md"), "utf8");
		} catch {
			return undefined;
		}
	}

	async saveSidecar(course: string, chapter: number, lesson: number, sidecar: { session: string; turns: { role: string; text: string }[] }): Promise<void> {
		const folder = this.#lesson(course, chapter, lesson);
		await mkdir(folder, { recursive: true });
		await writeJson(join(folder, `sidecar-${sidecar.session}.json`), sidecar);
	}

	async snapshot(): Promise<Snapshot> {
		const draft = await this.readDraft();
		const goal = await this.readGoal();
		const archived: CourseState[] = [];
		let active: CourseState | undefined;
		let outline: Outline | undefined;
		try {
			for (const id of await readdir(join(this.#root, "courses")).catch(() => [])) {
				const course = await this.readCourse(id);
				const progress = course ? await this.readProgress(id) : undefined;
				if (!course || !progress) continue;
				const state: CourseState = { course, progress };
				if (progress.archived) archived.push(state);
				else active = state;
			}
		} catch {
			// 没有 courses/ 目录：还没有建过课。
		}
		if (!active && goal?.draft) outline = (await readJson<{ draft: string; outline: Outline }>(join(this.#course(goal.draft), "draft.json")).catch(() => undefined))?.outline;
		return { draft, goal, outline, active, archived, plan: draft?.session, pending: [] };
	}

	async projectEntries(course: string): Promise<string[]> {
		return readdir(join(this.#course(course), "project")).then((names) => names.sort(), () => []);
	}

	/** 综合任务的评定记录（progress 里的 reviews 为主，镜像到章的 milestone.json 便于回看）。 */
	async saveReview(course: string, chapter: number, progress: Progress): Promise<void> {
		await this.saveProgress(course, progress);
		const folder = join(this.#course(course), "chapters", `ch${String(chapter + 1).padStart(2, "0")}`);
		await mkdir(folder, { recursive: true });
		await writeJson(join(folder, "milestone.json"), progress.reviews[chapter] ?? []);
	}

	#sessions(course: string): string {
		return join(this.#course(course), "sessions.json");
	}

	async #readSessions(course: string): Promise<CourseSessions> {
		return readJson<CourseSessions>(this.#sessions(course)).catch(() => ({ classrooms: [], sidecars: [] }));
	}

	/** 会话引用（课堂 + 支线）的只读视图（Brain 注入用）。 */
	classroomSessions(course: string): Promise<CourseSessions> {
		return this.#readSessions(course);
	}

	/** 登记课堂会话引用（classroom-ref.json + sessions.json）。 */
	async trackClassroom(course: string, chapter: number, lesson: number, session: WorkspaceId): Promise<void> {		const sessions = await this.#readSessions(course);
		if (!sessions.classrooms.some((c) => c.chapter === chapter && c.lesson === lesson)) {
			sessions.classrooms.push({ chapter, lesson, session });
			await writeJson(this.#sessions(course), sessions);
		}
		const folder = this.#lesson(course, chapter, lesson);
		await mkdir(folder, { recursive: true });
		await writeJson(join(folder, "classroom-ref.json"), { chapter, lesson, session });
	}

	/** 一节的数据：讲义 + 课堂会话 + 已登记支线（未发消息的支线不出现在这里）。 */
	async lessonData(course: string, chapter: number, lesson: number): Promise<LessonData> {
		const handout = await this.readHandout(course, chapter, lesson);
		const sessions = await this.#readSessions(course);
		const classroom = sessions.classrooms.find((c) => c.chapter === chapter && c.lesson === lesson)?.session;
		const sidecars = sessions.sidecars
			.filter((s) => s.registered && s.chapter === chapter)
			.map((s) => ({ session: s.session, title: s.title, chapter: s.chapter, lesson: s.lesson }));
		return { handout, classroom, sidecars };
	}

	/** 支线开支线后的暂存（未发首条消息不归入本章）。 */
	async addPendingSidecar(course: string, item: { session: WorkspaceId; courseId: string; chapter: number; lesson: number; at: number }): Promise<void> {
		const sessions = await this.#readSessions(course);
		if (!sessions.sidecars.some((s) => s.session === item.session)) {
			sessions.sidecars.push({ session: item.session, title: "", chapter: item.chapter, lesson: item.lesson, registered: false, at: item.at });
			await writeJson(this.#sessions(course), sessions);
		}
	}

	async pendingSidecars(course: string): Promise<{ session: WorkspaceId; chapter: number; lesson: number; at: number }[]> {
		const sessions = await this.#readSessions(course);
		return sessions.sidecars.filter((s) => !s.registered).map((s) => ({ session: s.session, chapter: s.chapter, lesson: s.lesson, at: s.at }));
	}

	/** 支线首条消息发出后归入本章：置 registered、写入标题，并从 pending 消失。 */
	async registerSidecar(course: string, item: { session: WorkspaceId; title: string; chapter: number; lesson: number; registered: boolean; at: number }): Promise<void> {
		const sessions = await this.#readSessions(course);
		const target = sessions.sidecars.find((s) => s.session === item.session);
		if (target && !target.registered) {
			target.registered = true;
			target.title = item.title;
			await writeJson(this.#sessions(course), sessions);
			const folder = join(this.#lesson(course, item.chapter, item.lesson), "sidecars");
			await mkdir(folder, { recursive: true });
			await writeJson(join(folder, `${item.session}.json`), { session: item.session, title: item.title, chapter: item.chapter, lesson: item.lesson });
		}
	}
}

export { lessonKey };
