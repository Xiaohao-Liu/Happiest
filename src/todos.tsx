import { MeetingLink, type OpenMeeting } from "./council-source";
import { VeryHappyEntry, VeryHappySettings, type VeryHappyActions } from "./very-happy";
import { ArrowLeft, Bookmark, CalendarDays, Check, ChevronDown, ChevronRight, CircleHelp, Dot, Link2, RefreshCw, Send } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { createPortal } from "react-dom";
import { AgentLogo } from "./agent-logo";
import { PluginDetail, PluginEntry, PluginList } from "./plugin-settings";
import { ExperimentSettings, ExperimentSettingsEntry } from "./experiments";
import type { ExperimentsController } from "./experiments-controller";
import { TodosWriterPicker } from "./todos-writer";
import { OverleafEntry, OverleafSettings } from "./overleaf-settings";
import { DiaBrowserSettings } from "./dia-browser";
import { SelectField } from "./select-field";
import { SwitchRow } from "./setting-controls";
import { uiText } from "./ui-language";
import { interfaceScale } from "./workbench-scale";
import type { TodosController } from "./todos-controller";
import { groupMemberFor, todosDayOn, todosLocalDate, type ActionMatch, type ModelMatch, type TodoTarget, type TodosProvider } from "./todos-data";
import { shortPlanDate, TodosFortnight, todoViews, TodoViewPicker, type TodoView } from "./todos-calendar";
import "./todos.css";

const models = {
  off: "Off",
  claude: "Claude Haiku 5.5",
  codex: "GPT-6 Luna",
} as const;

function SettingsDetails({ todo, close }: { todo: TodosController; close: () => void }) {
  const { settings, setSettings, writer, availability } = todo;
  useEffect(todo.refreshModels, []);
  const modelStatus = (provider: Exclude<TodosProvider, "off">) => {
    switch (availability?.[provider]) {
      case "ready": return "";
      case "login": return uiText("请先登录", "Sign in first");
      case "missing": return uiText("未安装", "Not installed");
      case "unavailable": return uiText("无法检查 CLI", "Could not check CLI");
      default: return uiText("检测中", "Checking");
    }
  };
  return <PluginDetail close={close}>
    <section aria-label="Todos" className="todos-settings">
      <h3>Todos</h3>
      <SwitchRow label={uiText("启用 Todos", "Enable Todos")} checked={settings.enabled} change={(enabled) => setSettings({ ...settings, enabled })} />
      <TodosWriterPicker sessions={todo.sessions} writer={writer} stale={Boolean(settings.writer)} change={(key) => setSettings({ ...settings, writer: key })} />
      {writer && <p className="settings-note"><code>happiest-todos help</code>{todo.working === "install" && <> · {uiText("正在准备写入命令…", "Preparing writer command…")}</>}</p>}
      <div className="settings-row">
        <span>{uiText("关联模型", "Association model")}</span>
        <SelectField label={uiText("关联模型", "Association model")} value={settings.model}
          onChange={(value) => setSettings({ ...settings, model: value as TodosProvider })}
          options={[{ value: "off", label: uiText("关", models.off) }, ...(["claude", "codex"] as const).map((provider) => ({
            value: provider, label: models[provider], description: modelStatus(provider), disabled: availability?.[provider] !== "ready",
          }))]} />
      </div>
      <SwitchRow label={uiText("定时让 Agent 更新", "Schedule an Agent update")} checked={settings.scheduled}
        change={(scheduled) => setSettings({ ...settings, scheduled })} />
      {settings.scheduled && <label className="settings-row">
        <span>{uiText("每日更新时间", "Daily update time")}</span>
        <input type="time" aria-label={uiText("每日更新时间", "Daily update time")} value={settings.time}
          onChange={(event) => setSettings({ ...settings, time: event.target.value })} />
      </label>}
      <div className="settings-actions">
        {!!todo.watchFailure && <button type="button" className="compact" onClick={todo.reconnect}>{uiText("重新连接 Todos", "Reconnect Todos")}</button>}
        <UpdateButton todo={todo} />
      </div>
      <Feedback todo={todo} />
    </section>
  </PluginDetail>;
}

function sharedStatus(shared: NonNullable<TodosController["shared"]>) {
  if (!shared.paired) return uiText("配对 Mac 后自动同步。", "Pair with a Mac to sync Todos.");
  if (!shared.online) return shared.board?.snapshot?.content
    ? uiText("Mac 离线，显示上次同步的计划。", "Mac is offline. Showing the last synced plan.")
    : uiText("Mac 离线，等待同步。", "Mac is offline. Waiting to sync.");
  if (shared.error) return shared.board?.snapshot?.content
    ? shared.error + " " + uiText("显示上次同步的计划。", "Showing the last synced plan.")
    : shared.error;
  if (!shared.live) return uiText("正在同步 Mac 的 Todos…", "Syncing Todos from Mac…");
  if (!shared.board?.enabled) return uiText("Mac 尚未启用 Todos。", "Todos is off on the Mac.");
  return uiText("已与 Mac 同步。", "Synced with Mac.");
}

export function PluginsSettings({ todo, dia, veryHappy, startWithAccount, startWithTodos, experiments, openSync, newAgent, inspect }: VeryHappyActions & { startWithAccount?: boolean; startWithTodos?: boolean; todo: TodosController; dia: boolean; veryHappy: boolean; experiments?: ExperimentsController; openSync: () => void }) {
  const [showVeryHappy, setShowVeryHappy] = useState(!!startWithAccount && veryHappy);
  const [showTodos, setShowTodos] = useState(!!startWithTodos);
  const [showOverleaf, setShowOverleaf] = useState(false);
  const [showExperiments, setShowExperiments] = useState(false);
  const entry = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  useEffect(() => {
    if (!showTodos && restoreFocus.current) { restoreFocus.current = false; entry.current?.focus(); }
  }, [showTodos]);
  const close = () => { restoreFocus.current = true; setShowTodos(false); };
  if (showVeryHappy) return <VeryHappySettings inspect={inspect} newAgent={newAgent} close={() => setShowVeryHappy(false)} />;
  if (showExperiments && experiments) return <ExperimentSettings controller={experiments} close={() => setShowExperiments(false)} />;
  if (showOverleaf) return <OverleafSettings close={() => setShowOverleaf(false)} />;
  if (showTodos && todo.shared) return <PluginDetail close={close}>
    <section aria-label="Todos">
      <h3>Todos</h3>
      <p className="settings-note" role="status">{sharedStatus(todo.shared)}</p>
      <p className="settings-note">{uiText("在 Mac 上管理写入会话和更新设置。", "Manage the writer and update settings on the Mac.")}</p>
      {!todo.shared.paired && <div className="settings-actions">
        <button type="button" className="compact" onClick={openSync}>{uiText("前往同步", "Open sync")}</button>
      </div>}
    </section>
  </PluginDetail>;
  if (showTodos) return <SettingsDetails todo={todo} close={close} />;
  const todos = <PluginEntry name="Todos" icon={CalendarDays} entry={entry} open={() => setShowTodos(true)}
    status={todo.shared ? uiText("与 Mac 同步", "Syncs from Mac") : todo.settings.enabled ? uiText("已启用", "Enabled") : uiText("已关闭", "Off")}
    action={!todo.shared && <button type="button" className="compact" onClick={() => todo.setSettings({ ...todo.settings, enabled: !todo.settings.enabled })}>
      {todo.settings.enabled ? uiText("关闭", "Turn off") : uiText("启用", "Enable")}
    </button>} />;
  const experimentEntry = experiments && <ExperimentSettingsEntry controller={experiments} open={() => setShowExperiments(true)} />;
  const veryHappyEntry = veryHappy && <VeryHappyEntry open={() => setShowVeryHappy(true)} />;
  return dia ? <DiaBrowserSettings listPrefix={<>{veryHappyEntry}{todos}<OverleafEntry open={() => setShowOverleaf(true)} />{experimentEntry}</>} />
    : <PluginList>{veryHappyEntry}{todos}{experimentEntry}</PluginList>;
}

function UpdateButton({ todo }: { todo: TodosController }) {
  const pending = todo.working === "request";
  const label = pending ? uiText("正在发送…", "Sending…") : uiText("让 Agent 更新", "Ask Agent to update");
  return <button type="button" className="compact"
    disabled={Boolean(todo.working) || Boolean(todo.updateReason) || !todo.settings.enabled}
    aria-busy={pending || undefined} title={todo.updateReason || label} onClick={() => void todo.requestUpdate()}>
    <RefreshCw aria-hidden="true" className={pending ? "spinner" : undefined} />{label}
  </button>;
}

function TodosPrompt({ todo }: { todo: TodosController }) {
  const [draft, setDraft] = useState("");
  const [requested, setRequested] = useState(false);
  const pending = todo.working === "request";
  const disabled = Boolean(todo.working || todo.updateReason);
  const instruction = draft.trim();
  const label = instruction ? uiText("发送给 Todos Agent", "Send to Todos Agent") : uiText("让 Agent 更新", "Ask Agent to update");
  const Icon = instruction ? Send : RefreshCw;
  const feedback = requested && (pending ? uiText("正在发送…", "Sending…") : todo.failure || todo.notice);

  async function send() {
    if (disabled) return;
    const text = draft;
    setRequested(true);
    if (await todo.requestUpdate(instruction || undefined)) {
      setDraft((current) => current === text ? "" : current);
    }
  }

  return <div className="todos-composer">
    <div className="todos-composer-row">
      <label className="todos-composer-entry" data-empty={!draft || undefined}>
        <input type="text" value={draft} maxLength={280} autoComplete="off" enterKeyHint="send"
          aria-label={uiText("Todos 指令", "Todos instruction")}
          placeholder={uiText("给 Agent 一条行程指令…", "Ask the Agent to adjust your plan…")}
          onChange={(event) => { setDraft(event.target.value); if (!pending) setRequested(false); }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing || event.keyCode === 229) return;
            event.preventDefault();
            void send();
          }} />
      </label>
      <button type="button" className="icon-button" aria-label={label} aria-busy={pending || undefined}
        title={todo.updateReason || label} disabled={disabled} onClick={() => void send()}>
        <Icon aria-hidden="true" className={pending && !instruction ? "spinner" : undefined} />
      </button>
    </div>
    {(feedback || todo.updateReason) &&
      <p className="todos-feedback" role={!pending && feedback && todo.failure ? "alert" : "status"}>
        {feedback || todo.updateReason}
      </p>}
  </div>;
}

function TodosIslandLabels({ time, title, measured }: { time: string; title: string; measured?: () => void }) {
  const copy = useRef<HTMLSpanElement>(null);
  const timeText = useRef<HTMLSpanElement>(null);
  const titleText = useRef<HTMLSpanElement>(null);
  const hasTitle = time !== title;
  useLayoutEffect(() => {
    if (!copy.current || !timeText.current) return;
    const scale = interfaceScale();
    copy.current.style.setProperty("--todos-time-width", Math.ceil(timeText.current.getBoundingClientRect().width / scale) + "px");
    if (titleText.current) copy.current.style.setProperty("--todos-title-width", Math.ceil(titleText.current.getBoundingClientRect().width / scale) + "px");
    measured?.();
  }, [time, title]);
  return <span className="todos-island-copy" ref={copy} aria-hidden="true">
    <span className="todos-island-summary"><span ref={timeText}>{time}</span></span>
    {hasTitle && <span className="todos-island-summary todos-island-title"><span ref={titleText}>{title}</span></span>}
  </span>;
}

function Feedback({ todo }: { todo: TodosController }) {
  return <>
    {todo.failure && <p className="todos-feedback" role="alert">{todo.failure}</p>}
    {!todo.failure && (todo.updateReason || todo.notice) && <p className="todos-feedback" role="status">{todo.notice || todo.updateReason}</p>}
    {todo.modelFailure && <p className="todos-feedback" role="status" title={todo.modelFailure}>
      {uiText("关联模型暂时不可用。", "Association model is unavailable.")}
    </p>}
  </>;
}

function TargetTag({ target, text, reason, open }: { target: TodoTarget; text: string; reason?: string; open: TodosController["open"] }) {
  const session = target.session ?? target.members?.find(({ key }) => key === groupMemberFor(target, text));
  const state = target.exited ? uiText("已退出", "Exited") : target.online ? uiText("在线", "Online") : uiText("离线", "Offline");
  const detail = [target.index.title, state, target.group && session?.title, target.role, session?.machineLabel, session?.spaceLabel, reason]
    .filter(Boolean).join(" · ");
  return <button type="button" className="todos-tag" data-offline={(!target.online || target.exited) || undefined}
    title={detail} aria-label={detail} onClick={() => open(target, text)}>
    {target.group && <Link2 aria-hidden="true" />}
    {session && <AgentLogo agent={session.agent} tooltip={false} />}
    {reason && <CircleHelp aria-hidden="true" />}
    <span className="todos-tag-label">{target.index.title}</span>
  </button>;
}

type ResolvedAction = ActionMatch & { inferred: TodoTarget[]; reason?: ModelMatch["reason"] };

function ActionTags({ action, open }: { action?: ResolvedAction; open: TodosController["open"] }) {
  if (!action) return null;
  return <span className="todos-tags">
    {action.exact.map((target) => <TargetTag key={target.index.id} target={target} text={action.text} open={open} />)}
    {action.inferred.map((target) => <TargetTag key={target.index.id} target={target} text={action.text}
      reason={action.reason || uiText("模型推断的关联", "Suggested association")} open={open} />)}
    {!action.inferred.length && action.uncertain.map((ref, index) => <span tabIndex={0} key={ref + index} className="todos-tag" data-offline
      title={uiText("未找到唯一匹配的会话或 Tied 组", "No unique session or Tied group matched") + " · " + ref}>
      <CircleHelp aria-hidden="true" /><span className="todos-tag-label">{ref}</span>
    </span>)}
  </span>;
}

type IslandPlace = { panel: number; island: number; fit?: "dot" | "hidden" };

/** Where an element's visible text and icons end. Its own box may stretch to fill the header, and text cut off with an
 * ellipsis ends at its clipping parent. */
function contentRight(element: HTMLElement) {
  let right = element.getBoundingClientRect().left;
  const range = document.createRange();
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    let box: DOMRect;
    if (node instanceof Text) {
      if (!node.data.trim() || !node.parentElement) continue;
      range.selectNodeContents(node);
      box = range.getBoundingClientRect();
      if (box.width) right = Math.max(right, Math.min(box.right, node.parentElement.getBoundingClientRect().right));
    } else if (node instanceof SVGSVGElement || node instanceof HTMLImageElement) {
      box = node.getBoundingClientRect();
      if (box.width) right = Math.max(right, box.right);
    }
  }
  return right;
}

/** `leftRegion` centres the island on that region instead of the window; `header` is the workspace whose terminal header
 * the island must leave clear. */
export function TodosIsland({ todo, leftRegion, header, meeting }: { meeting?: OpenMeeting;
  todo: TodosController; leftRegion?: RefObject<HTMLElement | null>; header?: RefObject<HTMLElement | null>;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const timeline = useRef<HTMLDivElement>(null);
  const fortnightOffset = useRef(0);
  const [view, setView] = useState<TodoView>("today");
  const [detailDate, setDetailDate] = useState<string>();
  const [direction, setDirection] = useState<"forward" | "back">();
  const [opened, setOpened] = useState(new Set<string>());
  const [place, setPlace] = useState<IslandPlace>();
  const remeasure = useRef<() => void>(undefined);
  useEffect(() => {
    const workspace = leftRegion?.current ?? header?.current;
    if (!workspace || !todo.settings.enabled) { setPlace(undefined); remeasure.current = undefined; return; }
    const bar = header?.current?.querySelector<HTMLElement>(":scope > .terminal-header");
    const title = bar?.querySelector<HTMLElement>(":scope > .terminal-title"), actions = bar?.querySelector<HTMLElement>(":scope > .terminal-actions");
    // The island floats over the terminal header but never over its title or buttons: where the gap between them is
    // too narrow for the time label it shrinks to its status dot, and where even the dot does not fit it hides. The
    // label's width is measured once (TodosIslandLabels), so hovering, which widens the island, does not change this.
    const measure = () => {
      const width = window.innerWidth, right = workspace.getBoundingClientRect().right;
      if (!(right > 0 && width)) { setPlace(undefined); return; }
      const scale = interfaceScale(), copy = trigger.current?.querySelector<HTMLElement>(".todos-island-copy");
      const preferred = leftRegion?.current ? Math.min(width, right) / 2 : width / 2;
      let fit: IslandPlace["fit"], center = preferred;
      if (bar?.getClientRects().length && title && actions) {
        const from = contentRight(title) + 8 * scale, to = actions.getBoundingClientRect().left - 8 * scale;
        const label = parseFloat(copy?.style.getPropertyValue("--todos-time-width") ?? "") || 120;
        const full = (label + 36) * scale, dot = 34 * scale;
        fit = to - from >= full ? undefined : to - from >= dot ? "dot" : "hidden";
        const size = fit ? dot : full;
        if (fit !== "hidden") center = Math.min(Math.max(preferred, from + size / 2), to - size / 2);
      }
      const next = { panel: 100 * preferred / width, island: 100 * center / width, fit };
      setPlace(old => old && old.fit === next.fit && Math.abs(old.island - next.island) < .05 && Math.abs(old.panel - next.panel) < .05 ? old : next);
    };
    measure();
    remeasure.current = measure;
    const observer = new ResizeObserver(measure);
    for (const element of [workspace, workspace.parentElement, bar, title, actions]) if (element) observer.observe(element);
    // A new session's title changes the text but not the stretched title box.
    const edits = new MutationObserver(measure);
    if (title) edits.observe(title, { childList: true, subtree: true, characterData: true });
    return () => { observer.disconnect(); edits.disconnect(); remeasure.current = undefined; };
  }, [leftRegion, header, todo.settings.enabled]);
  const { content, position, done, today, now } = todo;
  const tomorrow = todosLocalDate(now, 1);
  const dayDate = detailDate ?? (view === "tomorrow" ? tomorrow : view === "today" ? today : undefined);
  const day = dayDate ? todosDayOn(content, dayDate) : undefined;
  const current = dayDate === today ? position.current : undefined;
  const todayPlan = todosDayOn(content, today);
  const tomorrowPlan = todosDayOn(content, tomorrow);
  useEffect(() => {
    todo.setPreviewDate(dayDate ?? null);
    return () => todo.setPreviewDate(undefined);
  }, [dayDate, todo.setPreviewDate]);
  useEffect(() => {
    if (current && panel.current?.matches(":popover-open")) {
      setOpened((previous) => new Set([...previous, current.id]));
    }
  }, [current?.id]);
  if (!todo.settings.enabled) return null;
  const hasTodayItems = Boolean(todayPlan?.items?.length);
  const status = hasTodayItems ? position.state : "upcoming";
  const item = hasTodayItems ? position.display ?? position.current : tomorrowPlan?.items?.[0];
  const heading = item?.title || (hasTodayItems && status === "complete" && uiText("今日完成", "Today complete")) ||
    todayPlan?.summary || tomorrowPlan?.summary || uiText("查看计划", "View plan");
  const timeLabel = item?.time.trim() ? (hasTodayItems ? "" : uiText("明天 ", "Tomorrow ")) + item.time.trim() : heading;
  const close = (focus = false) => { panel.current?.hidePopover(); if (focus) trigger.current?.focus(); };
  function openTarget(target: TodoTarget, text: string) { close(); todo.open(target, text); }
  function changeView(next: TodoView, detail?: string, animate = true) {
    if (animate && view === next && detailDate === detail) return;
    const returnDate = next === "fortnight" && view === "fortnight" && !detail ? detailDate : undefined;
    if (detail && view === "fortnight" && !detailDate) fortnightOffset.current = timeline.current?.scrollTop ?? 0;
    setView(next);
    setDetailDate(detail);
    const previousIndex = todoViews.indexOf(view);
    const nextIndex = todoViews.indexOf(next);
    setDirection(animate ? (nextIndex === previousIndex ? detail ? "forward" : "back"
      : nextIndex > previousIndex ? "forward" : "back") : undefined);
    const selectedDate = detail ?? (next === "tomorrow" ? tomorrow : next === "today" ? today : undefined);
    const plan = selectedDate ? todosDayOn(content, selectedDate) : undefined;
    const first = selectedDate === today ? position.current : plan?.items?.[0];
    setOpened(new Set(first ? [first.id] : []));
    requestAnimationFrame(() => {
      const list = timeline.current;
      if (!list) return;
      list.scrollTop = returnDate ? fortnightOffset.current : 0;
      if (detail) panel.current?.querySelector<HTMLButtonElement>(".todos-calendar-back")?.focus({ preventScroll: true });
      else if (returnDate) list.querySelector<HTMLButtonElement>(`[data-plan-date="${CSS.escape(returnDate)}"]`)?.focus({ preventScroll: true });
    });
  }
  const placement = place ? { "--todos-center": place.panel + "%" } as CSSProperties : undefined;
  return createPortal(<>
    <button ref={trigger} type="button" className="todos-island" style={place && { "--todos-center": place.island + "%" } as CSSProperties} popoverTarget={id} data-fit={place?.fit}
      aria-label={["Todos", timeLabel === heading ? "" : timeLabel, heading].filter(Boolean).join(" · ")}
      title={[heading, todo.shared && !todo.shared.live && sharedStatus(todo.shared)].filter(Boolean).join(" · ")} data-status={status}>
      <span className="todos-status-dot" aria-hidden="true" />
      <TodosIslandLabels key={timeLabel === heading ? "one" : "two"} time={timeLabel} title={heading} measured={() => remeasure.current?.()} />
    </button>
    <div id={id} className="todos-panel" style={placement} popover="auto" role="region" aria-label="Todos" ref={panel}
      onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(true); } }}
      onToggle={(event) => {
        changeView("today", undefined, false);
        if (event.newState === "open") panel.current?.querySelector<HTMLButtonElement>(".todos-views button")?.focus({ preventScroll: true });
      }}>
      <TodoViewPicker view={view} change={changeView} />
      <div className="todos-panel-scroll" ref={timeline} tabIndex={0}
        aria-label={view === "fortnight" && !dayDate ? uiText("两周规划", "Two-week plan") : uiText("时间线", "Timeline")}>
        <div className="todos-reading-clip">
          <div key={view + ":" + (detailDate ?? "")} className="todos-reading" data-direction={direction}>
            {detailDate && <button type="button" className="text-button todos-calendar-back" onClick={() => changeView(view)}>
              <ArrowLeft aria-hidden="true" />{view === "fortnight" ? uiText("两周", "2 weeks") : uiText("今天", "Today")}
              <time dateTime={detailDate}>{shortPlanDate(detailDate, true)}</time>
            </button>}
            {day?.preface && <p className="todos-note" data-kind="preface">{day.preface}</p>}
            {!dayDate ? <TodosFortnight content={content} now={now} open={(date) => changeView("fortnight", date)} />
              : <div className="todos-timeline">
                {day?.summary && <p className="todos-day-summary">{day.summary}</p>}
                {!day?.summary && !day?.items?.length && <div className="todos-day-empty">
                  <p>{view === "tomorrow" ? uiText("明天还没有安排。", "No plans for tomorrow yet.") : uiText("这天还没有安排。", "No plans for this day yet.")}</p>
                  {view === "today" && !detailDate && content && content.date !== today &&
                    <button type="button" className="text-button" onClick={() => changeView("today", content.date)}>
                      {uiText("查看已保存的计划", "View saved plan")} · {shortPlanDate(content.date)}
                    </button>}
                </div>}
                {day?.items?.map((item, index) => {
                  const expanded = opened.has(item.id);
                  const itemId = id + "-item-" + index;
                  return <article key={item.id} className="todos-item" data-current={current?.id === item.id || undefined}
                    data-checked={done.has(item.id) || undefined}>
                    <div className="todos-item-header">
                      <button type="button" className="todos-item-toggle" aria-expanded={expanded} aria-controls={itemId}
                        onClick={() => setOpened((previous) => {
                          const next = new Set(previous);
                          if (expanded) next.delete(item.id); else next.add(item.id);
                          return next;
                        })}>
                        {done.has(item.id) && <Check className="todos-item-check" aria-label={uiText("已完成", "Completed")} />}
                        <span className="todos-item-time">{item.time}</span><strong>{item.title}</strong>
                        {expanded ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
                      </button>
                    </div>
                    <div className="todos-item-body" id={itemId} hidden={!expanded}>
                      {meeting && item.source && <MeetingLink source={item.source} open={meeting} />}
                      {!!item.actions?.length && <ul>{item.actions.map((action, i) => {
                        const key = item.id + ":" + (action.id ? "id:" + action.id : String(i));
                        return <li key={key}><Dot aria-hidden="true" /><span className="todos-action-text">{action.text}<ActionTags action={todo.matches.get(key)} open={openTarget} /></span></li>;
                      })}</ul>}
                      {item.boundary && <p className="todos-boundary"><Bookmark aria-hidden="true" />{item.boundary}</p>}
                    </div>
                  </article>;
                })}
              </div>}
            {day?.afterword && <p className="todos-note" data-kind="afterword">{day.afterword}</p>}
          </div>
        </div>
      </div>
      <TodosPrompt todo={todo} />
    </div>
  </>, document.body);
}
