import type { CourseState, Goal, Outline, Review } from "./contract.ts";

const keyOf = (chapter: number, lesson: number) => `${chapter}/${lesson}`;

/** 确认大纲那一刻的课程初始状态：主线定位第 1 章第 1 节，其余一切为空。 */
export function newCourse(courseId: string, goal: Goal, outline: Outline): CourseState {
	return {
		course: { id: courseId, goal, outline },
		progress: {
			chapter: 0,
			lesson: 0,
			read: [],
			experiments: [],
			reviews: outline.chapters.map(() => []),
			archived: false,
			completed: false,
		},
	};
}

/** 上一章的里程碑未通过也未跳过时，这一章锁定（第 1 章永不锁）。 */
export function isLocked(state: CourseState, chapter: number): boolean {
	if (chapter <= 0) return false;
	const gate = state.course.outline.chapters[chapter - 1]?.milestone;
	if (!gate) return false;
	const latest = state.progress.reviews[chapter - 1]?.at(-1);
	return latest === undefined || (latest.state !== "passed" && latest.state !== "skipped");
}

/** 该章综合任务是否已了结（通过或显式跳过）。 */
function settled(state: CourseState, chapter: number): boolean {
	return !isLocked(state, chapter + 1);
}

/**
 * 「已读，继续下一节」：只有当前主线节可以推进；讲义未生成成功不能推进；
 * 离开一章进入下一章需要该章里程碑通过或跳过；末章末节推进即课程完成。
 */
export function advance(state: CourseState, chapter: number, lesson: number, handoutReady: boolean): CourseState {
	const { progress } = state;
	if (chapter !== progress.chapter || lesson !== progress.lesson)
		throw new Error("只有主线当前节可以推进（回顾不改变主线位置）");
	if (!handoutReady) throw new Error("本节讲义尚未生成成功，请先重试生成，再继续下一节");
	const chapterSpec = state.course.outline.chapters[chapter];
	if (chapterSpec === undefined) throw new Error("已越过课程末章");
	const key = keyOf(chapter, lesson);
	if (progress.read.includes(key)) throw new Error("这一节已经读过了");
	const next: CourseState = {
		course: state.course,
		progress: { ...progress, read: [...progress.read, key] },
	};
	const isLastLesson = lesson + 1 >= chapterSpec.lessons.length;
	if (!isLastLesson) {
		next.progress.lesson = lesson + 1;
		return next;
	}
	if (chapter + 1 >= state.course.outline.chapters.length) {
		// 末章末节：读完即读（里程碑门槛只拦「下一章」与「完成宣告」，不拦读末节）。
		next.progress.completed = settled(state, chapter);
		return next;
	}
	if (!settled(state, chapter)) throw new Error("本章的综合任务未通过也未跳过，下一章保持锁定");
	next.progress.chapter = chapter + 1;
	next.progress.lesson = 0;
	return next;
}

/** 综合任务评定：追加一条记录；通过/跳过解锁下一章；末章已读完时同步完成标记；不移动主线位置。 */
export function recordReview(state: CourseState, milestone: number, review: Review): CourseState {
	if (state.course.outline.chapters[milestone]?.milestone === undefined)
		throw new Error("这一章没有综合任务");
	const reviews = state.progress.reviews.map((list, index) => (index === milestone ? [...list, review] : list));
	const next: CourseState = { course: state.course, progress: { ...state.progress, reviews } };
	const last = state.course.outline.chapters.length - 1;
	const lastChapter = state.course.outline.chapters[last];
	if (
		milestone === last &&
		lastChapter &&
		state.progress.chapter === last &&
		state.progress.lesson === lastChapter.lessons.length - 1 &&
		state.progress.read.includes(keyOf(last, state.progress.lesson))
	) {
		// 用写入本次评定后的 reviews 判断（末章 skip 正是这次写入）。
		const latest = next.progress.reviews[last]?.at(-1);
		next.progress.completed = latest?.state === "passed" || latest?.state === "skipped";
	}
	return next;
}

export const lessonKey = keyOf;
