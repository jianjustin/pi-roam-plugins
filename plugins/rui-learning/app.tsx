import { PI_WORKSPACE, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ErrorLine, homePath, useAction, useHeld, useMessages, useWorkspace, type AppProps } from "@earendil-works/pi-roam/v1/web";
import type { HomeTileProps } from "@earendil-works/pi-roam/v1/web/home";
import { SessionFrame } from "@earendil-works/pi-roam/v1/web/coding";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import { phaseOf } from "./route.ts";
import { isLocked } from "./workflow.ts";
import { Learning, LearningApp, type CourseState, type LessonData, type Snapshot } from "./contract.ts";
import { messages } from "./messages.ts";
import { LearningProjectPreview } from "./preview.tsx";
import styles from "./app.module.css";

const READ = ["snapshot"] as const;
const PROJECT_KIND = "pi.coding.project";

type Hold = Extract<ReturnType<typeof useHeld<typeof Learning, typeof READ>>, { kind: "ready" }>;
type T = ReturnType<ReturnType<typeof useMessages>["t"]>;
type Run = ReturnType<typeof useAction>;

// ===== 应用外壳 =====

export function LearningAppView({ path }: AppProps) {
  const { t } = useMessages(messages);
  const row = path.findLast((entry) => entry.kind === PROJECT_KIND);
  return row ? <ProjectLearning project={row.workspace} t={t} /> : <LearningProjects t={t} />;
}

function LearningProjects({ t }: { t: T }) {
  const home = useWorkspace(PI_WORKSPACE, ["children"]);
  const [selected, select] = useState<WorkspaceId>();
  if (home.kind === "loading") return <p className={styles.hint}>{t("loading")}</p>;
  if (home.kind !== "ready") return <p className={styles.hint}>{t("unavailable")}</p>;
  const projects = home.held.data.children.rows.filter((row) => row.kind === PROJECT_KIND);
  const learning = projects.find((row) => ["learning", "学习"].includes(row.name.toLowerCase()));
  const project = selected ?? learning?.workspace ?? (projects.length === 1 ? projects[0]?.workspace : undefined);
  if (project) return <ProjectLearning key={project} project={project} t={t} />;
  return <div className={styles.home}>
    <h1>{t("home")}</h1>
    <p>{projects.length ? t("chooseProject") : t("unavailable")}</p>
    {projects.map((entry) => <button key={entry.workspace} className={styles.outline} type="button" onClick={() => select(entry.workspace)}>{entry.name}</button>)}
  </div>;
}

function ProjectLearning({ project, t }: { project: WorkspaceId; t: T }) {
  const [courses, setCourses] = useState(false);
  return courses
    ? <CourseLearning project={project} t={t} openPreview={() => setCourses(false)} />
    : <LearningProjectPreview project={project} openCourses={() => setCourses(true)} />;
}

function CourseLearning({ project, t, openPreview }: { project: WorkspaceId; t: T; openPreview: () => void }) {
  const run = useAction();
  const api = useHeld(Learning, { project }, READ);
  if (api.kind === "loading") return <p className={styles.hint} role="status">{t("loading")}</p>;
  if (api.kind === "failed") return <ErrorLine text={api.error} />;
  if (api.kind === "unavailable") return <p className={styles.hint}>{t("unavailable")}</p>;
  return <div style={{ height: "100%", display: "grid", gridTemplateRows: "auto minmax(0, 1fr)" }}>
    <div><button className={styles.ghost} onClick={openPreview}>‹ 项目工作台</button></div>
    <Screen api={api} t={t} run={run} />
  </div>;
}

type Where =
  | { readonly view: "home" }
  | { readonly view: "plan" }
  | { readonly view: "course" }
  | { readonly view: "class"; readonly chapter: number; readonly lesson: number; readonly archive?: string }
  | { readonly view: "archived"; readonly course: string };

function Screen({ api, t, run }: { api: Hold; t: T; run: Run }) {
  const snapshot = api.held.data.snapshot;
  const call = api.held.plain;
  const [where, setWhere] = useState<Where>({ view: "home" });
  const start = async () => {
    const result = await run.run(async (ctx) => call.startPlan({}, ctx));
    if (result.kind === "done") setWhere({ view: "plan" });
  };
  const home = <Home
    snapshot={snapshot}
    t={t}
    onStart={() => void start()}
    onContinuePlan={() => setWhere({ view: "plan" })}
    onContinueCourse={() => {
      const active = snapshot.active;
      if (!active) return;
      setWhere(active.progress.completed ? { view: "course" } : { view: "class", chapter: active.progress.chapter, lesson: active.progress.lesson });
    }}
    onOpenArchived={(course) => setWhere({ view: "archived", course })}
  />;
  switch (where.view) {
    case "home":
      return home;
    case "plan":
      return <PlanView api={api} t={t} run={run} onDone={() => setWhere({ view: "class", chapter: 0, lesson: 0 })} onHome={() => setWhere({ view: "home" })} />;
    case "course":
      return snapshot.active
        ? <CourseHome state={snapshot.active} t={t} run={run} api={api} onHome={() => setWhere({ view: "home" })} onOpenLesson={(chapter, lesson) => setWhere({ view: "class", chapter, lesson })} onPlannedNext={() => setWhere({ view: "plan" })} />
        : home;
    case "class": {
      const archive = where.archive;
      const active = archive ? snapshot.archived.find(({ course }) => course.id === archive) : snapshot.active;
      if (!active) return home;
      return (
        <ClassView
          key={`${active.course.id}/${where.chapter}/${where.lesson}`}
          state={active}
          api={api}
          t={t}
          run={run}
          chapter={where.chapter}
          lesson={where.lesson}
          onHome={() => setWhere({ view: "home" })}
          onCourseHome={() => setWhere(archive ? { view: "archived", course: archive } : { view: "course" })}
          onOpenLesson={(chapter, lesson) => setWhere({ view: "class", chapter, lesson, archive })}
        />
      );
    }
    case "archived": {
      const state = snapshot.archived.find((entry) => entry.course.id === where.course);
      if (!state) return home;
      return <CourseHome state={state} t={t} run={run} api={api} onHome={() => setWhere({ view: "home" })} onOpenLesson={(chapter, lesson) => setWhere({ view: "class", chapter, lesson, archive: state.course.id })} />;
    }
  }
}

// ===== 首页三态卡（H1–H3、H5、R8 归档分组） =====

function Home({ snapshot, t, onStart, onContinuePlan, onContinueCourse, onOpenArchived }: {
  snapshot: Snapshot;
  t: T;
  onStart: () => void;
  onContinuePlan: () => void;
  onContinueCourse: () => void;
  onOpenArchived: (course: string) => void;
}) {
  const phase = phaseOf(snapshot);
  const active = snapshot.active;
  const goalText = snapshot.goal?.draft === snapshot.draft?.id ? snapshot.goal?.goal.text : snapshot.draft?.candidates[snapshot.draft?.selected ?? 0]?.text;
  return (
    <div className={styles.home}>
      <header className={styles.welcome}>
        <h1>{t("home")}</h1>
        <p className={styles.muted}>{t("homeDesc")}</p>
      </header>
      <div className={styles.tiles}>
        <section className={styles.tile} data-phase={phase}>
          {phase === "none" && (
            <>
              <h2>{t("home")}</h2>
              <p className={styles.muted}>{t("homeDesc")}</p>
              <button type="button" className={styles.primary} onClick={onStart}>{t("noGoal")}</button>
            </>
          )}
          {phase === "planning" && (
            <>
              <span className={`${styles.badge} ${styles.badgeBlue}`}>{t("planning")}</span>
              {goalText && <p className={styles.goalQuote}>{clip(goalText)}</p>}
              <button type="button" className={styles.primary} onClick={snapshot.draft ? onContinuePlan : onStart}>{t("continuePlan")}</button>
            </>
          )}
          {phase === "active" && active && (
            <>
              <p className={styles.goalQuote}>{clip(active.course.goal.text)}</p>
              <h2>{active.course.outline.title}</h2>
              <p className={styles.muted}>{t("chapterLesson", active.progress.chapter, active.progress.lesson)}</p>
              <button type="button" className={styles.primary} onClick={onContinueCourse}>{t("continueCourse")}</button>
            </>
          )}
        </section>
      </div>
      {snapshot.archived.length > 0 && (
        <section className={styles.archivedGroup} data-archived="">
          <h3 className={styles.muted}>{t("archivedGroup")}</h3>
          <ul>
            {snapshot.archived.map((entry) => (
              <li key={entry.course.id}>
                <button type="button" className={styles.ghost} onClick={() => onOpenArchived(entry.course.id)}>
                  {entry.course.outline.title} · <span className={styles.badge}>{t("archivedBadge")}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function clip(text: string, max = 40): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

// ===== 定课视图（两段确认门，D1–D11） =====

function PlanView({ api, t, run, onDone, onHome }: {
  api: Hold;
  t: T;
  run: Run;
  onDone: () => void;
  onHome: () => void;
}) {
  const snapshot = api.held.data.snapshot;
  const draft = snapshot.draft;
  const goal = snapshot.goal?.draft === draft?.id ? snapshot.goal : undefined;
  const stage = goal ? "outline" : "goal";
  const draftId = draft?.id;
  const sync = api.held.plain.syncPlan;
  const { overlap } = useAction();
  useEffect(() => {
    if (!draftId) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const result = await overlap((ctx) => sync({ draft: draftId }, ctx));
      if (!stopped && (result.kind !== "done" || !result.value.active)) timer = setTimeout(() => void poll(), 1500);
    };
    void poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [draftId, overlap, sync]);
  return (
    <div className={styles.plan}>
      <header className={styles.planHead}>
        <button type="button" className={styles.ghost} onClick={onHome}>‹ {t("home")}</button>
        <h1>{t("planTitle")}</h1>
        <span className={`${styles.badge} ${styles.badgeBlue}`}>{stage === "goal" ? t("stageGoal") : t("stageOutline")}</span>
      </header>
      <div className={styles.planBody}>
        <div className={styles.chatCol} data-plan-chat="">
          {draft?.session !== undefined && <SessionFrame session={sessionOf(draft.session)} />}
          {draft?.session === undefined && <p className={styles.hint}>{t("loading")}</p>}
        </div>
        <aside className={styles.cardsCol}>
          {stage === "goal" && draft && <GoalCard draft={draft} t={t} api={api} run={run} />}
          {stage === "outline" && goal && <OutlineCard outline={snapshot.outline} t={t} api={api} run={run} draftId={goal.draft} onDone={onDone} />}
          {stage === "outline" && !snapshot.outline && <p className={styles.muted}>{t("loading")}</p>}
        </aside>
      </div>
    </div>
  );
}

function GoalCard({ draft, t, api, run }: {
  draft: NonNullable<Snapshot["draft"]>;
  t: T;
  api: Hold;
  run: Run;
}) {
  const call = api.held.plain;
  const selected = draft.selected ?? 0;
  return (
    <div className={styles.card} data-goal-card="">
      <h3>{t("stageGoal")}</h3>
      {draft.candidates.length === 0 && <p className={styles.muted}>{t("loading")}</p>}
      <ul className={styles.candidates}>
        {draft.candidates.map((goal, index) => (
          <li key={goal.text}>
            <label className={index === selected ? styles.chosen : undefined}>
              <input
                type="radio"
                name="goal"
                checked={index === selected}
                onChange={() => void run.run(async (ctx) => call.selectGoal({ draft: draft.id, index }, ctx))}
              />
              <span>
                <strong>{goal.text}</strong>
                <small className={styles.muted}>{goal.criteria}</small>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {draft.candidates.length > 1 && <p className={styles.muted}>{t("backlogNote")}</p>}
      <button
        type="button"
        className={styles.primary}
        data-confirm-goal
        disabled={draft.candidates.length === 0 || run.pending}
        onClick={() => void run.run(async (ctx) => call.confirmGoal({ draft: draft.id, index: selected }, ctx))}
      >
        {t("confirmGoal")}
      </button>
    </div>
  );
}

function OutlineCard({ outline, t, api, run, draftId, onDone }: {
  outline: Snapshot["outline"];
  t: T;
  api: Hold;
  run: Run;
  draftId: string;
  onDone: () => void;
}) {
  const call = api.held.plain;
  if (!outline) return null;
  return (
    <div className={styles.card} data-outline-card="">
      <h3>{outline.title}</h3>
      <p>{outline.outcome}</p>
      <p className={styles.muted}>{outline.why}</p>
      {outline.project && <p className={styles.muted}>{t("project")}：{outline.project.name} — {outline.project.description}</p>}
      <ol className={styles.tree}>
        {outline.chapters.map((chapter) => (
          <li key={chapter.title}>
            <strong>{chapter.title}</strong>
            <span className={styles.muted}>{chapter.lessons.join(" · ")}</span>
            {chapter.milestone && <span className={styles.flag}>⚑ {chapter.milestone.task}</span>}
          </li>
        ))}
      </ol>
      <p className={styles.note}>{t("outlineNote")}</p>
      <button
        type="button"
        className={styles.primary}
        data-confirm-outline
        disabled={run.pending}
        onClick={async () => {
          const result = await run.run((ctx) => call.confirmCourse({ draft: draftId }, ctx));
          if (result.kind === "done" && result.value.active) onDone();
        }}
      >
        {t("confirmOutline")}
      </button>
    </div>
  );
}

// ===== 课程主页（R1–R7、R9） =====

function CourseHome({ state, t, run, api, onHome, onOpenLesson, onPlannedNext }: {
  state: CourseState;
  t: T;
  run: Run;
  api: Hold;
  onHome: () => void;
  onOpenLesson: (chapter: number, lesson: number) => void;
  onPlannedNext?: () => void;
}) {
  const { course, progress } = state;
  const call = api.held.plain;
  const completed = progress.completed || progress.archived;
  const milestones = course.outline.chapters.flatMap((chapter, index) => (chapter.milestone ? [{ index }] : []));
  const delivered = milestones.filter((m) => progress.reviews[m.index]?.at(-1)?.state === "passed").length;
  const [projectEntries, setProjectEntries] = useState<string[] | undefined>();
  const projectStarted = delivered > 0 || progress.experiments.length > 0 || progress.read.length > 0;
  return (
    <div className={styles.courseHome} data-course-home="" data-archived-course={progress.archived ? "" : undefined}>
      <header className={styles.courseHead}>
        <button type="button" className={styles.ghost} onClick={onHome}>‹ {t("home")}</button>
        <h1>{course.outline.title}</h1>
        <p>{course.outline.outcome}</p>
        <p className={styles.goalQuote}>{course.goal.text} · {course.goal.criteria}</p>
        {progress.archived && <span className={styles.badge}>{t("archivedBadge")}</span>}
        {completed && !progress.archived && <span className={styles.badge}>{t("courseDone")}</span>}
      </header>
      <ol className={styles.tree} data-chapter-tree="">
        {course.outline.chapters.map((chapter, index) => {
          const locked = !completed && isLocked(state, index);
          const current = !completed && index === progress.chapter;
          const done = completed || index < progress.chapter;
          const marker = locked ? "🔒" : current ? "●" : done ? "✓" : "";
          const review = progress.reviews[index]?.at(-1);
          return (
            <li key={index} data-chapter={index} data-state={locked ? "locked" : current ? "current" : done ? "done" : "todo"}>
              <strong>{marker && <span aria-hidden="true">{marker} </span>}{chapter.title}</strong>
              {chapter.milestone && (
                <span
                  className={review?.state === "skipped" ? `${styles.flag} ${styles.skipped}` : review?.state === "passed" ? `${styles.flag} ${styles.passed}` : styles.flag}
                  data-milestone={index}
                >
                  ⚑ {review?.state === "passed" ? t("milestoneDone") : review?.state === "skipped" ? t("milestoneSkipped") : t("milestonePending")}
                </span>
              )}
              {locked && (
                <span className={styles.muted} data-locked="">🔒 {t("unlockHint")}</span>
              )}
              <span className={styles.lessonLinks}>
                {chapter.lessons.map((lesson, lessonIndex) => {
                  const disabled = locked;
                  return (
                    <button
                      key={lesson}
                      type="button"
                      className={styles.ghost}
                      disabled={disabled}
                      title={disabled ? t("unlockHint") : undefined}
                      onClick={() => onOpenLesson(index, lessonIndex)}
                    >
                      {lesson}
                    </button>
                  );
                })}
              </span>
            </li>
          );
        })}
      </ol>
      {course.outline.project && (
        <section className={styles.project} data-project="">
          <h3>{t("project")}：{course.outline.project.name}</h3>
          <p className={styles.muted}>{course.outline.project.description}</p>
          <p className={styles.muted}>{delivered > 0 ? t("projectState", delivered, milestones.length) : projectStarted ? t("projectInProgress") : t("projectTodo")}</p>
          <button type="button" className={styles.outline} aria-expanded={projectEntries !== undefined} onClick={async () => {
            if (projectEntries) { setProjectEntries(undefined); return; }
            const result = await run.run((ctx) => call.projectEntries({ course: course.id }, ctx));
            if (result.kind === "done") setProjectEntries(result.value);
          }}>{t("viewProject")}</button>
          {projectEntries && <div data-project-files="">
            <p><code>{`courses/${course.id}/project/`}</code></p>
            {projectEntries.length ? <ul>{projectEntries.map((entry) => <li key={entry}>{entry}</li>)}</ul> : <p>{t("emptyProject")}</p>}
          </div>}
        </section>
      )}
      {!completed && (
        <footer>
          <button type="button" className={styles.primary} data-resume onClick={() => onOpenLesson(progress.chapter, progress.lesson)}>{t("resume")}</button>
        </footer>
      )}
      {completed && !progress.archived && (
        <footer>
          <button
            type="button"
            className={styles.primary}
            data-plan-next
            disabled={run.pending}
            onClick={async () => {
              const result = await run.run((ctx) => call.nextCourse({ course: course.id }, ctx));
              if (result.kind === "done") onPlannedNext?.();
            }}
          >
            {t("planNext")}
          </button>
        </footer>
      )}
    </div>
  );
}

// ===== 课堂视图（L1–L12、S1–S6） =====

function ClassView({ state, api, t, run, chapter, lesson, onHome, onCourseHome, onOpenLesson }: {
  state: CourseState;
  api: Hold;
  t: T;
  run: Run;
  chapter: number;
  lesson: number;
  onHome: () => void;
  onCourseHome: () => void;
  onOpenLesson: (chapter: number, lesson: number) => void;
}) {
  const { course, progress } = state;
  const call = api.held.plain;
  const completed = progress.completed || progress.archived;
  const isMain = chapter === progress.chapter && lesson === progress.lesson && !completed;
  const locked = !completed && isLocked(state, chapter);
  const [data, setData] = useState<LessonData | undefined>();
  const [busy, setBusy] = useState(true);
  const [task, setTask] = useState("");
  const [taskPath, setTaskPath] = useState("");
  const [skipOpen, setSkipOpen] = useState(false);
  const [sidecar, setSidecar] = useState<WorkspaceId | undefined>();
  const [panel, setPanel] = useState<"chat" | "paper" | "nav">("chat");
  const frame = useRef<HTMLDivElement>(null);
  const { overlap } = useAction();
  const chapterSpec = course.outline.chapters[chapter];
  const lessonTitle = chapterSpec?.lessons[lesson] ?? "";
  const courseId = course.id;
  const lessonCommand = call.lesson;
  const generateCommand = call.generate;
  const checkSidecar = call.checkSidecar;
  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!locked) {
        const key = { course: courseId, chapter, lesson };
        const result = await overlap((ctx) => lessonCommand(key, ctx));
        if (cancelled) return;
        if (result.kind === "done") {
          setData(result.value);
          if (!completed && !result.value.handout?.trim()) {
            const generated = await overlap((ctx) => generateCommand(key, ctx));
            if (cancelled) return;
            if (generated.kind === "done") setData(generated.value);
          }
        }
      }
      if (!cancelled) setBusy(false);
    }
    void load();
    return () => { cancelled = true; };
  }, [chapter, completed, courseId, generateCommand, lesson, lessonCommand, locked, overlap]);
  useEffect(() => {
    if (locked || progress.archived) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      const result = await overlap((ctx) => checkSidecar({ course: courseId, chapter, lesson }, ctx));
      if (stopped) return;
      if (result.kind === "done") setData((current) => current && { ...current, sidecars: result.value.sidecars });
      if (sidecar) timer = setTimeout(() => void check(), 1500);
    };
    void check();
    return () => { stopped = true; clearTimeout(timer); };
  }, [chapter, checkSidecar, courseId, lesson, locked, overlap, progress.archived, sidecar]);
  const generate = async () => {
    setBusy(true);
    const result = await overlap((ctx) => generateCommand({ course: courseId, chapter, lesson }, ctx));
    if (result.kind === "done") setData(result.value);
    setBusy(false);
  };
  const openSidecar = async () => {
    const result = await run.run((ctx) => call.openSidecar({ course: courseId, chapter, lesson }, ctx));
    if (result.kind === "done") {
      setData(result.value);
      setSidecar(result.value.openedSidecar);
      setPanel("chat");
    }
  };
  const focusClassroom = () => {
    setSidecar(undefined);
    setPanel("chat");
    requestAnimationFrame(() => frame.current?.querySelector<HTMLElement>("[contenteditable='true'][role='textbox'], textarea, [contenteditable='true']")?.focus());
  };
  if (!chapterSpec) return <p className={styles.hint}>{t("unavailable")}</p>;
  const ready = !!data?.handout?.trim();
  const latestReview = progress.reviews[chapter]?.at(-1);
  const needsMilestone = lesson === chapterSpec.lessons.length - 1 && chapter < course.outline.chapters.length - 1 && isLocked(state, chapter + 1);
  const reviewing = progress.archived || progress.completed || chapter < progress.chapter;
  const chatSession = sidecar ?? data?.classroom;
  return (
    <div className={styles.class} data-class="" data-panel={panel}>
      <aside className={styles.classNav}>
        <header className={styles.classHead}>
          <button type="button" className={styles.ghost} onClick={onHome}>‹ {t("home")}</button>
          <button type="button" className={styles.ghost} onClick={onCourseHome}>{t("courseHome")}</button>
          <div className={styles.panelSwitch}>
            <button type="button" className={`${styles.ghost} ${styles.navSwitch}`} aria-pressed={panel === "nav"} onClick={() => setPanel("nav")}>{t("chapters")}</button>
            <button type="button" className={styles.ghost} aria-pressed={panel === "chat"} onClick={() => setPanel("chat")}>{t("classTitle")}</button>
            <button type="button" className={styles.ghost} aria-pressed={panel === "paper"} onClick={() => setPanel("paper")}>{t("handoutTitle")}</button>
          </div>
        </header>
        <nav className={styles.chapterNav} data-chapter-nav="">
          {course.outline.chapters.map((entry, index) => {
            const chapterLocked = !completed && isLocked(state, index);
            return (
              <div key={index} data-nav-chapter={index} data-state={chapterLocked ? "locked" : index === chapter ? "current" : "other"}>
                <span className={chapterLocked ? styles.muted : undefined}>
                  {chapterLocked ? "🔒" : completed || index < progress.chapter ? "✓" : index === progress.chapter ? "●" : ""} {entry.title} {entry.milestone && "⚑"}
                </span>
                <span className={styles.lessonLinks}>
                  {entry.lessons.map((title, lessonIndex) => (
                    <button
                      key={title}
                      type="button"
                      className={styles.ghost}
                      disabled={chapterLocked}
                      title={chapterLocked ? t("unlockHint") : title}
                      onClick={() => onOpenLesson(index, lessonIndex)}
                    >
                      {title}
                    </button>
                  ))}
                </span>
              </div>
            );
          })}
        </nav>
        {progress.archived && <p className={styles.muted} data-archived-badge="">{t("archivedBadge")}</p>}
      </aside>
      <section className={styles.chatCol} data-classroom="">
        <header className={styles.classHead}>
          <span>{t("chapterLesson", chapter, lesson)}</span>
          <div className={styles.panelSwitch}>
            <button type="button" className={`${styles.ghost} ${styles.navSwitch}`} aria-pressed={panel === "nav"} onClick={() => setPanel("nav")}>{t("chapters")}</button>
            <button type="button" className={styles.ghost} aria-pressed={panel === "chat"} onClick={() => setPanel("chat")}>{t("classTitle")}</button>
            <button type="button" className={styles.ghost} aria-pressed={panel === "paper"} onClick={() => setPanel("paper")}>{t("handoutTitle")}</button>
          </div>
        </header>
        {sidecar && <header className={styles.classHead} data-sidecar="">
          <strong>{t("sidecarTitle", chapter)}</strong>
          {!progress.archived && <small>{t("sidecarHint")}</small>}
          <button type="button" className={styles.ghost} data-back-classroom onClick={() => setSidecar(undefined)}>{t("backToCourse")}</button>
        </header>}
        <div className={styles.sessionPane} ref={frame}>
          {chatSession !== undefined && (progress.archived
            ? <ArchivedTranscript key={chatSession} workspace={chatSession} t={t} />
            : <SessionFrame key={chatSession} session={sessionOf(chatSession)} />)}
          {chatSession === undefined && <p className={styles.hint}>{t(busy ? "loading" : "noTranscript")}</p>}
        </div>
      </section>
      <article className={styles.paperCol}>
        <header>
          <h2>{lessonTitle}</h2>
          {locked && <p className={styles.muted} data-locked="">🔒 {t("unlockHint")}</p>}
        </header>
        {busy && <p className={styles.muted} role="status">{t("handoutLoading")}</p>}
        {!busy && !ready && !locked && !completed && (
          <div className={styles.errorBar} role="alert" data-handout-failed="">
            <p>{t("handoutFailed")}</p>
            <button type="button" className={styles.outline} data-retry onClick={() => void generate()}>{t("retryHandout")}</button>
          </div>
        )}
        {ready && (
          <div className={styles.handout} data-handout="">
            {(data?.handout ?? "").split("\n").map((line, index) =>
              line.startsWith("#") ? <h3 key={index}>{line.replace(/^#+\s*/, "")}</h3> : line.trim() ? <p key={index}>{line}</p> : null,
            )}
          </div>
        )}
        {!busy && !ready && completed && <p className={styles.hint}>{t("noHandout")}</p>}
        {reviewing && <section className={styles.task} data-chapter-review="">
          <h3>{t("reviewCourse")} · {chapterSpec.title}</h3>
          <ul>{chapterSpec.lessons.map((title, index) => <li key={index}>{title}</li>)}</ul>
          {chapterSpec.milestone && <p>{chapterSpec.milestone.task} · {chapterSpec.milestone.criteria}</p>}
          {!progress.archived && <button type="button" className={styles.outline} disabled={!ready || run.pending} onClick={openSidecar}>{t("newSessionHere")}</button>}
        </section>}
        {chapterSpec.milestone && !completed && !locked && (
          <section className={styles.task} data-milestone-task="">
            <h3>⚑ {t("taskTitle")}</h3>
            <p>{chapterSpec.milestone.task}</p>
            <p className={styles.muted}>{t("taskCriteria")}：{chapterSpec.milestone.criteria}</p>
            {latestReview?.state === "passed" && <p className={styles.passedLine}>{t("reviewPassed")}</p>}
            {latestReview?.state === "rework" && <p className={styles.reworkLine} data-rework="">{t("reviewRework")}：{latestReview.feedback}</p>}
            {latestReview?.state === "skipped" && <p className={styles.skippedLine} data-skipped="">{t("milestoneSkipped")}</p>}
            {latestReview?.state !== "passed" && latestReview?.state !== "skipped" && (
              <div className={styles.taskForm}>
                <textarea className={styles.input} data-task-text placeholder={t("submit")} value={task} onChange={(event) => setTask(event.target.value)} />
                <input className={styles.input} data-task-path placeholder="path/to/code" value={taskPath} onChange={(event) => setTaskPath(event.target.value)} />
                <div className={styles.taskActions}>
                  <button
                    type="button"
                    className={styles.primary}
                    data-submit-task
                    disabled={busy || !task.trim() || run.pending}
                    onClick={() =>
                      void run.run(async (ctx) => call.review({ course: course.id, chapter, lesson, text: task.trim(), path: taskPath.trim() || undefined }, ctx))
                    }
                  >
                    {t("submit")}
                  </button>
                  <button type="button" className={styles.ghost} data-skip-open onClick={() => setSkipOpen(true)}>{t("skipMilestone")}</button>
                </div>
              </div>
            )}
            {skipOpen && (
              <div className={styles.skipSheet} role="dialog" aria-label={t("skipMilestone")} data-skip-sheet="">
                <p>{t("skipConfirm")}</p>
                <div className={styles.taskActions}>
                  <button type="button" className={styles.outline} onClick={() => setSkipOpen(false)}>{t("backToCourse")}</button>
                  <button
                    type="button"
                    className={styles.primary}
                    data-skip-confirm
                    onClick={() => {
                      setSkipOpen(false);
                      void run.run(async (ctx) => call.skip({ course: course.id, chapter, lesson }, ctx));
                    }}
                  >
                    {t("skipYes")}
                  </button>
                </div>
              </div>
            )}
          </section>
        )}
        {!chapterSpec.milestone && course.outline.project && (!completed || progress.experiments.includes(`${chapter}/${lesson}`)) && (
          <label className={styles.experiment} data-experiment="">
            <input
              type="checkbox"
              data-experiment-check
              disabled={completed || locked}
              checked={progress.experiments.includes(`${chapter}/${lesson}`)}
              onChange={(event) =>
                void run.run(async (ctx) => call.experiment({ course: course.id, chapter, lesson, checked: event.target.checked }, ctx))
              }
            />
            <span>{t("experiment")}</span>
            <small className={styles.muted}>{t("experimentHint")}</small>
          </label>
        )}
        {!!data?.sidecars.length && <section className={styles.sidecars} data-sidecars="">
          <h3>{t("chapterSessions")}</h3>
          {data.sidecars.map((entry) => (
            <button key={entry.session} type="button" className={styles.ghost} onClick={() => { setSidecar(entry.session); setPanel("chat"); }}>
              {entry.title} · {chapterSpec.lessons[entry.lesson]}
            </button>
          ))}
        </section>}
        {!progress.archived && !locked && <footer className={styles.classFoot}>
          <button type="button" className={styles.outline} data-ask-focus disabled={!data?.classroom} onClick={focusClassroom}>{t("askFocus")}</button>
          <button type="button" className={styles.outline} data-open-sidecar disabled={!ready || run.pending} title={t("sidecarHint")} onClick={openSidecar}>{t("openSidecar")}</button>
          {isMain && (
            <button
              type="button"
              className={styles.primary}
              data-read-next
              disabled={!ready || run.pending || needsMilestone}
              title={needsMilestone ? t("unlockHint") : undefined}
              onClick={async () => {
                const result = await run.run((ctx) => call.advance({ course: courseId, chapter, lesson }, ctx));
                if (result.kind !== "done" || !result.value.active) return;
                const next = result.value.active.progress;
                if (next.completed) onCourseHome();
                else onOpenLesson(next.chapter, next.lesson);
              }}
            >
              {t("readNext")}
            </button>
          )}
        </footer>}
      </article>
    </div>
  );
}

function ArchivedTranscript({ workspace, t }: { workspace: WorkspaceId; t: T }) {
  const session = sessionOf(workspace);
  const main = useMainConversation(session);
  return main.kind === "ready"
    ? <SessionFrame key={session} session={session} />
    : <p className={styles.hint}>{t(main.kind === "loading" ? "loading" : "noTranscript")}</p>;
}

// ===== Home tile =====

const TILE_GLYPH = {
  columns: 7,
  cells: [
    [0, 3, "blue"],
    [1, 2, "blue"],
    [1, 4, "blue"],
    [2, 1, "coral"],
    [2, 3, "blue"],
    [2, 5, "coral"],
    [3, 0, "coral"],
    [3, 2, "coral"],
    [3, 4, "coral"],
    [3, 6, "coral"],
    [4, 1, "coral"],
    [4, 5, "coral"],
  ],
} as const;

/** Home 的 Learning tile：标题 + 像素图标 + 应用地址；三态文案由应用打开时呈现。 */
export function Tile({ onTile }: HomeTileProps) {
  const { t } = useMessages(messages);
  const title = t("home");
  useLayoutEffect(() => {
    onTile({ title, glyph: TILE_GLYPH, path: homePath([], LearningApp) });
  }, [onTile, title]);
  return null;
}
