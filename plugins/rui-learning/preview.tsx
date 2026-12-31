import { sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { BoardView } from "@earendil-works/pi-roam/v1/canvas";
import { ErrorLine, ThingPart, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { SessionFrame } from "@earendil-works/pi-roam/v1/web/coding";
import { useEffect, useState, type FormEvent } from "react";
import { LearningPreview, type CanvasRef, type EvidenceInput, type Preview, type PreviewPlan, type PreviewProject } from "./preview-contract.ts";
import { SAMPLE_PLAN, STAGES } from "./preview-sample.ts";
import styles from "./preview.module.css";

type Held = Extract<ReturnType<typeof useHeld<typeof LearningPreview, readonly []>>, { kind: "ready" }>;
type Page = "home" | "plan" | "overview" | "work" | "interview";
type Mode = "lab" | "canvas" | "guide";
const LABELS = { design: "设计走查", experiment: "运行实验", pending: "待验证" } as const;

export function LearningProjectPreview({ project, openCourses }: { project: WorkspaceId; openCourses: () => void }) {
  const api = useHeld(LearningPreview, { project }, []);
  if (api.kind === "failed") return <ErrorLine text={api.error} />;
  if (api.kind === "unavailable") return <p>此项目无法打开 Learning 试用。</p>;
  if (api.kind === "loading") return <p role="status">正在打开 Learning…</p>;
  return <PreviewPages key={project} api={api} openCourses={openCourses} />;
}

function PreviewPages({ api, openCourses }: { api: Held; openCourses: () => void }) {
  const call = api.held.plain;
  const run = useAction();
  const [data, setData] = useState<Preview>();
  const [page, setPage] = useState<Page>("home");
  const [stage, setStage] = useState(0);
  const [mode, setMode] = useState<Mode>("lab");
  const [canvas, setCanvas] = useState<CanvasRef>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const load = async () => {
    const result = await run.run((ctx) => call.load({}, ctx));
    if (result.kind === "done") setData(result.value);
    if (result.kind === "failed") setError(String(result.error));
  };
  useEffect(() => { void load(); }, [call]);
  const change = async <T,>(action: Parameters<typeof run.run<T>>[0], onDone: (value: T) => void) => {
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const result = await run.run(action);
      if (result.kind === "done") onDone(result.value);
      if (result.kind === "failed") setError(String(result.error));
    } finally {
      setBusy(false);
    }
  };
  const go = (next: Page) => { setPage(next); setError(""); setStatus(""); };
  const open = (index: number) => {
    go("work"); setStage(index); setMode("lab"); setCanvas(undefined);
  };
  const showRecordedBoard = (index: number, link: CanvasRef) => {
    go("work"); setStage(index); setCanvas(link); setMode("canvas");
  };
  const active = data?.active;
  const latest = active?.records.at(-1);
  const openCanvas = (next: Mode) => {
    if (canvas) { setMode(next); return; }
    void change((ctx) => call.canvas({ stage }, ctx), (link) => { setCanvas(link); setMode(next); });
  };

  return <div className={styles.shell}>
    <header className={styles.appHeader}>
      <button className={styles.brand} type="button" onClick={() => go("home")}>Learning</button>
      <span className={styles.muted}>项目工作台</span>
      <div className={styles.headerLinks}>
        {active && <button type="button" onClick={() => go("overview")}>项目总览</button>}
        <button type="button" onClick={openCourses}>旧版课程</button>
      </div>
    </header>
    {error && <div className={styles.feedback} role="alert">{error} {!data && <button onClick={() => { setError(""); void load(); }}>重试</button>}</div>}
    {status && <div className={styles.feedback} role="status">{status}</div>}
    {!data && !error && <p className={styles.main} role="status">正在读取学习项目…</p>}
    {data && page === "home" && <main className={styles.main}>
      <section className={styles.hero}>
        <p className={styles.kicker}>{active ? active.completed ? "已交付三个里程碑" : "进行中的项目" : "系统设计练习"}</p>
        <h1>{active?.plan.title ?? "把 AI 退货客服系统讲清楚"}</h1>
        <p>{active?.plan.goal ?? "从退货政策问答开始，用同一张系统设计逐步推演检索、订单工具和人工接管。"}</p>
        {active && <div className={styles.current}>
          <strong>{active.completed ? "下一步 · 面试演练" : `接下来 · ${active.plan.milestones[active.current]}`}</strong>
          {active.walkthroughDraft && <p>上次预测 · {active.walkthroughDraft.prediction}</p>}
          {latest && <p>最近记录 · {latest.tradeoff}</p>}
        </div>}
        <div className={styles.actions}>
          {active ? <>
            <button className={styles.primary} onClick={() => active.completed ? go("interview") : open(active.current)}>{active.completed ? "继续面试演练" : "继续项目"}</button>
            <button onClick={() => go("overview")}>查看项目总览</button>
          </> : <button className={styles.primary} onClick={() => go("plan")}>{data.draft ? "继续项目草稿" : "开始示例项目"}</button>}
        </div>
      </section>
      {!active && <ol className={styles.steps}>{STAGES.map((item, index) => <li key={item.concept}><h2>{SAMPLE_PLAN.milestones[index]}</h2><p>{item.problem}</p></li>)}</ol>}
    </main>}
    {data && page === "plan" && <Plan initial={data.draft ?? SAMPLE_PLAN} folder={data.folder} busy={busy}
      save={(plan) => void change((ctx) => call.saveDraft(plan, ctx), (next) => { setData(next); setStatus("草稿已保存"); })}
      confirm={(plan) => void change((ctx) => call.confirm(plan, ctx), (next) => { setData(next); open(next.active?.current ?? 0); })} />}
    {active && page === "overview" && <main className={styles.main}>
      <h1>{active.plan.title}</h1><p>{active.plan.outcome}</p>
      <Directory folder={active.folder} />
      <Nav active={active} open={open} />
      <section className={styles.block}><h2>已保存成果</h2>
        {active.records.length ? <Records active={active} viewBoard={showRecordedBoard} /> : <p className={styles.muted}>完成第一次走查后，设计取舍和场景结果会出现在这里。</p>}
      </section>
      {active.completed && <button className={styles.primary} onClick={() => go("interview")}>进入面试演练</button>}
    </main>}
    {active && page === "work" && <main className={styles.work}>
      <aside className={styles.rail}>
        <button onClick={() => go("overview")}>返回项目总览</button>
        <h2>{active.plan.title}</h2>
        <Nav active={active} open={open} selected={stage} />
      </aside>
      <section className={styles.workBody}>
        <header className={styles.workHeader}>
          <h1>{active.plan.milestones[stage]}</h1>
          <div className={styles.actions} aria-label="工作台视图">
            <button aria-pressed={mode === "lab"} onClick={() => setMode("lab")}>任务与走查</button>
            <button aria-pressed={mode === "canvas"} disabled={busy} onClick={() => openCanvas("canvas")}>原生画布</button>
            <button aria-pressed={mode === "guide"} disabled={busy} onClick={() => openCanvas("guide")}>导学会话</button>
          </div>
        </header>
        <div hidden={mode !== "lab"}><Walkthrough key={stage} active={active} stage={stage} busy={busy}
          savePrediction={(scenario, prediction) => void change((ctx) => call.savePrediction({ stage, scenario, prediction }, ctx), (next) => { setData(next); setStatus("预测已保存，可以稍后继续"); })}
          save={(form) => void change((ctx) => call.saveEvidence(form, ctx), (next) => { setData(next); setStatus("走查记录已保存"); })}
          advance={() => void change((ctx) => call.advance({ stage }, ctx), (next) => {
            setData(next);
            if (next.active?.completed) go("interview");
            else open(next.active?.current ?? stage);
          })} /></div>
        {mode !== "lab" && canvas && <div className={mode === "canvas" ? styles.studio : styles.guideOnly}>
          <p className={styles.canvasNote}>用画笔圈出节点，再点画布工具栏的发送图标。当前视野和附注会进入此里程碑的导学会话。会话需要模型回复，固定样例走查可直接继续。</p>
          <div className={styles.session}><SessionFrame key={canvas.session} session={sessionOf(canvas.session)} /></div>
          {mode === "canvas" && <div className={styles.canvas} data-preview-canvas=""><ThingPart workspace={canvas.session} thing={canvas.board} part={BoardView} /></div>}
        </div>}
      </section>
    </main>}
    {active && page === "interview" && <Interview key={active.id} active={active} busy={busy} viewBoard={showRecordedBoard}
      submit={(talk, reply) => void change((ctx) => call.practice({ talk, reply }, ctx), (next) => { setData(next); setStatus("演练已保存"); })} />}
  </div>;
}

function Directory({ folder }: { folder: string }) {
  const [copied, setCopied] = useState(false);
  return <section className={styles.block}>
    <h2>项目存放位置</h2>
    <code className={styles.path}>{folder}</code>
    <button type="button" onClick={() => void navigator.clipboard?.writeText(folder).then(() => setCopied(true), () => setCopied(false))}>{copied ? "已复制" : "复制路径"}</button>
  </section>;
}

function Plan({ initial, folder, busy, save, confirm }: { initial: PreviewPlan; folder: string; busy: boolean; save: (plan: PreviewPlan) => void; confirm: (plan: PreviewPlan) => void }) {
  const [plan, setPlan] = useState(initial);
  const field = (key: "title" | "goal" | "outcome", value: string) => setPlan({ ...plan, [key]: value });
  return <main className={styles.main}>
    <h1>确认学习项目</h1>
    <p>编辑目标、成果和里程碑名称。首轮走查场景使用固定的退货客服样例。</p>
    <form className={styles.form} onSubmit={(event) => { event.preventDefault(); confirm(plan); }}>
      <label>项目名称<input required maxLength={160} value={plan.title} onChange={(e) => field("title", e.target.value)} /></label>
      <label>学习目标<textarea required maxLength={6000} value={plan.goal} onChange={(e) => field("goal", e.target.value)} /></label>
      <label>最终成果<textarea required maxLength={6000} value={plan.outcome} onChange={(e) => field("outcome", e.target.value)} /></label>
      {plan.milestones.map((name, index) => <label key={index}>里程碑 {index + 1}<input required maxLength={160} value={name} onChange={(e) => setPlan({ ...plan, milestones: plan.milestones.map((value, key) => key === index ? e.target.value : value) })} /></label>)}
      <Directory folder={folder} />
      <p className={styles.muted}>试用版由当前 Pi Roam 项目提供文件访问边界。关联其他现有目录的入口尚未接入。</p>
      <div className={styles.actions}>
        <button type="button" disabled={busy} onClick={() => save(plan)}>保存草稿</button>
        <button type="submit" className={styles.primary} disabled={busy}>确认项目，开始走查</button>
      </div>
    </form>
  </main>;
}

function Nav({ active, selected, open }: { active: PreviewProject; selected?: number; open: (index: number) => void }) {
  return <ol className={styles.navList} aria-label="里程碑">
    {active.plan.milestones.map((title, index) => <li key={index}>
      <button disabled={index > active.current} aria-current={selected === index ? "step" : undefined} onClick={() => open(index)}>
        <span>{title}</span><small>{index < active.current || active.completed ? "已交付" : index === active.current ? "进行中" : "待解锁"}</small>
      </button>
    </li>)}
  </ol>;
}

function Walkthrough({ active, stage, busy, savePrediction, save, advance }: { active: PreviewProject; stage: number; busy: boolean; savePrediction: (scenario: string, prediction: string) => void; save: (input: EvidenceInput) => void; advance: () => void }) {
  const spec = STAGES[stage]!;
  const draft = active.walkthroughDraft?.stage === stage ? active.walkthroughDraft : undefined;
  const [scenarioId, setScenario] = useState(draft?.scenario ?? active.records.findLast((record) => record.stage === stage)?.scenario ?? spec.scenarios[0]!.id);
  const previous = active.records.findLast((record) => record.stage === stage && record.scenario === scenarioId);
  const [prediction, setPrediction] = useState(draft?.prediction ?? previous?.prediction ?? "");
  const [tradeoff, setTradeoff] = useState(previous?.tradeoff ?? "");
  const [observation, setObservation] = useState(previous?.observation ?? "");
  const [kind, setKind] = useState<EvidenceInput["kind"]>(previous?.kind ?? "design");
  const [compared, setCompared] = useState(Boolean(previous));
  const scenario = spec.scenarios.find((item) => item.id === scenarioId)!;
  const select = (id: string) => {
    const record = active.records.findLast((item) => item.stage === stage && item.scenario === id);
    setScenario(id); setPrediction(record?.prediction ?? ""); setTradeoff(record?.tradeoff ?? "");
    setObservation(record?.observation ?? ""); setKind(record?.kind ?? "design"); setCompared(Boolean(record));
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save({ stage, scenario: scenarioId, prediction, tradeoff, observation: observation || undefined, kind });
  };
  return <div className={styles.lab}>
    <div className={styles.summary}>
      <section><h2>已有成果</h2><p>{spec.prior}</p></section>
      <section><h2>本次问题</h2><p>{spec.problem}</p></section>
      <section><h2>怎么验证</h2><p>{spec.action}</p></section>
    </div>
    <section className={styles.block}>
      <h2>{spec.concept}</h2><p>{spec.explain}</p>
    </section>
    <form className={styles.form} onSubmit={submit}>
      <h2>场景走查</h2>
      <label>走查场景<select value={scenarioId} onChange={(event) => select(event.target.value)}>{spec.scenarios.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
      <p className={styles.inputCase}>{scenario.input}</p>
      <label>你的预测<textarea required maxLength={6000} value={prediction} onChange={(event) => setPrediction(event.target.value)} placeholder="先写原方案会怎么走" /></label>
      {!compared && <div className={styles.actions}>
        <button type="button" disabled={!prediction.trim()} onClick={() => setCompared(true)}>走查同一输入</button>
        {stage === active.current && !active.completed && <button type="button" disabled={busy || !prediction.trim()} onClick={() => savePrediction(scenarioId, prediction)}>保存预测，稍后继续</button>}
      </div>}
      {compared && <>
        <div className={styles.comparison}>
          <section><h3>原方案</h3><p>{scenario.before}</p></section>
          <section><h3>改进后</h3><p>{scenario.after}</p></section>
        </div>
        <p className={styles.muted}>上面的对照输出来自虚构订单与政策的固定样例。</p>
        <label>设计取舍<textarea required maxLength={6000} value={tradeoff} onChange={(event) => setTradeoff(event.target.value)} placeholder="记下你会怎么改，以及这样做的代价" /></label>
        <label>证据类型<select value={kind} onChange={(event) => setKind(event.target.value as EvidenceInput["kind"])}>{Object.entries(LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label>观察或实际输出{kind === "experiment" ? "（必填）" : "（选填）"}<textarea required={kind === "experiment"} maxLength={6000} value={observation} onChange={(event) => setObservation(event.target.value)} /></label>
        <div className={styles.actions}>
          <button type="submit" className={styles.primary} disabled={busy}>保存走查</button>
          {stage === active.current && !active.completed && <button type="button" disabled={busy || !active.records.some((record) => record.stage === stage && record.kind !== "pending")} onClick={advance}>{stage === STAGES.length - 1 ? "确认成果，进入面试" : "确认成果，继续下一项"}</button>}
        </div>
      </>}
    </form>
    <Records active={active} stage={stage} />
  </div>;
}

function Records({ active, stage, viewBoard }: { active: PreviewProject; stage?: number; viewBoard?: (stage: number, board: CanvasRef) => void }) {
  const records = active.records.filter((item) => stage === undefined || stage === item.stage);
  if (!records.length) return null;
  return <ul className={styles.records}>{records.map((item, index) => {
    const board = item.canvas;
    const scenario = STAGES[item.stage]?.scenarios.find((entry) => entry.id === item.scenario);
    return <li key={`${item.at}/${index}`}>
      <strong>{active.plan.milestones[item.stage]} · {LABELS[item.kind]}</strong>
      {scenario && <p>{scenario.label} · {scenario.input}</p>}
      <p>{item.tradeoff}</p><p className={styles.muted}>{item.observation ?? item.result}</p>
      {board && (viewBoard ? <button onClick={() => viewBoard(item.stage, board)}>查看关联原生画布</button> : <small>已关联原生系统图</small>)}
    </li>;
  })}</ul>;
}

function Interview({ active, busy, submit, viewBoard }: { active: PreviewProject; busy: boolean; submit: (talk: string, reply?: string) => void; viewBoard: (stage: number, board: CanvasRef) => void }) {
  const [talk, setTalk] = useState(active.interview?.talk ?? "");
  const [reply, setReply] = useState(active.interview?.reply ?? "");
  const run = (event: FormEvent) => { event.preventDefault(); submit(talk, active.interview ? reply : undefined); };
  return <main className={styles.main}>
    <h1>面试演练</h1><p>给自己约三分钟，说明谁遇到了什么问题、方案怎样演进，以及哪条证据支持你的取舍。</p>
    <form className={styles.form} onSubmit={run}>
      <label>用自己的话讲一遍<textarea required maxLength={6000} value={talk} onChange={(event) => setTalk(event.target.value)} /></label>
      {active.interview && <>
        <section className={styles.block}><h2>样例追问</h2><p>{active.interview.variant}</p></section>
        <label>针对追问作答<textarea required maxLength={6000} value={reply} onChange={(event) => setReply(event.target.value)} /></label>
      </>}
      <button className={styles.primary} disabled={busy}>{active.interview ? "保存作答并查看复盘" : "保存讲解，开始追问"}</button>
    </form>
    {active.interview?.feedback && <section className={styles.block}><h2>按证据复盘</h2><p className={styles.prewrap}>{active.interview.feedback}</p></section>}
    <section className={styles.block}><h2>可引用的走查记录</h2><Records active={active} viewBoard={viewBoard} /></section>
  </main>;
}
