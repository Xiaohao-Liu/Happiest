import { MeetingLink, type OpenMeeting } from "./council-source";
import { ArrowUp, ArrowUpRight, CalendarDays, Check, ChevronLeft, ChevronRight, LoaderCircle, RotateCw } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { instructionLine } from "./overview-data";
import { AgentLogo } from "./agent-logo";
import { matchActions, todoTargets, todosDayOn, todosLocalDate } from "./todos-data";
import type { TodosController } from "./todos-controller";
import { getUiLanguage, uiText as t } from "./ui-language";
import type { TiedGroup } from "./tied-sessions";

export type Composer = { text: string; sent?: () => void; fill?: (value: string) => void };
type Props = {
  meeting?: OpenMeeting;
  children: ReactNode; todo: TodosController; ties: TiedGroup[]; settings: () => void;
  composer: Composer; open: (key: string) => void;
};

function Writer({ todo, composer, settings, open }: Props) {
  const [text, setText] = useState(composer.text);
  const [feedback, setFeedback] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const locked = !!todo.working || !!todo.updateReason;
  const enabled = todo.settings.enabled;
  function change(value: string) {
    composer.text = value;
    setText(value);
    setFeedback("");
  }
  useLayoutEffect(() => {
    composer.fill = raw => {
      const value = instructionLine(raw);
      const current = composer.text.trim();
      if (!current) change(value);
      else if (!current.includes(value.trim())) {
        const next = current + " · " + value;
        if (Array.from(next).length <= 280) change(next);
        else setFeedback(t("先发送或清空现有草稿，再添加这条。", "Send or clear the current draft before adding this item."));
      }
      field.current?.focus();
      field.current?.closest(".ov-writer")?.scrollIntoView({ block: "nearest" });
    };
    composer.sent = () => {
      setText("");
      setFeedback(t("已发送，Agent 写入后计划会自动更新。", "Sent. The plan updates when the Agent writes it."));
    };
    return () => { delete composer.fill; delete composer.sent; };
  }, [composer]);
  async function send() {
    if (!enabled || locked) return;
    const sent = await todo.requestUpdate(text.trim() || undefined);
    if (!sent || composer.text !== text) return;
    composer.text = "";
    composer.sent?.();
  }
  const title = text.trim() ? t("发送给 Todos Agent", "Send to Todos Agent") : t("让 Agent 更新计划", "Ask the Agent to update the plan");
  return <div className="ov-writer">
    <div className="ov-writer-title"><strong>Todos Agent</strong>
      {enabled && todo.writer && <button title={todo.writer.title} onClick={() => open(todo.writer!.key)}>
        <AgentLogo agent={todo.writer.agent} /><span>{todo.writer.title}</span><ArrowUpRight /></button>}
    </div>
    {enabled ? <>
      <div className="ov-entry">
        <textarea ref={field} value={text} rows={2}
          placeholder={t("把下午的评审移到明天…", "Move this afternoon’s review to tomorrow…")}
          aria-label={t("给 Todos Agent 的指令", "Instruction for Todos Agent")}
          onChange={e => change(instructionLine(e.target.value))}
          onKeyDown={e => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); void send(); }
          }} />
        <div><small>{text ? Array.from(text).length + " / 280" : t("更新今日计划", "Update today’s plan")}</small>
          <button className="primary" disabled={locked} title={todo.updateReason || title} aria-label={title} onClick={() => void send()}>
            {todo.working ? <LoaderCircle className="spinner" /> : text.trim() ? <ArrowUp /> : <RotateCw />}
          </button>
        </div>
      </div>
      {(todo.failure || todo.updateReason || feedback) && <p role={todo.failure ? "alert" : "status"}>{todo.failure || todo.updateReason || feedback}</p>}
      {todo.watchFailure && <button className="text-button" onClick={todo.reconnect}>{t("重新连接", "Reconnect")}</button>}
      {!todo.writer && !todo.shared && <button className="text-button" onClick={settings}>{t("选择写入会话", "Choose writer")}</button>}
    </> : todo.shared ? <p>{t("在配对的 Mac 上启用 Todos。", "Enable Todos on the paired Mac.")}</p> :
      <button className="compact" onClick={settings}>{t("设置 Todos Agent", "Set up Todos Agent")}</button>}
  </div>;
}

export function Agenda(props: Props) {
  const { todo, ties } = props;
  const [offset, setOffset] = useState(0);
  const [expanded, setExpanded] = useState<string>();
  const date = todosLocalDate(todo.now, offset);
  const plan = todo.settings.enabled ? todosDayOn(todo.content, date) : undefined;
  const items = plan?.items ?? [];
  const current = !offset && todo.position.state !== "overdue" && todo.position.display?.id;
  const counts = items.filter(i => todo.done.has(i.id)).length;
  const labels = matchActions(items, todoTargets(todo.sessions, ties));
  const title = !offset ? t("今日计划", "Today’s plan") : new Date(date + "T12:00:00").toLocaleDateString(
    getUiLanguage() === "zh" ? "zh-CN" : "en-US", { month: "short", day: "numeric", weekday: "short" });
  return <aside className="ov-agenda">
    <div className="ov-rail">
      {props.children}
      <div className="ov-day">
        <header><CalendarDays /><h3>{title}</h3>
          {offset !== 0 && <button className="text-button" onClick={() => setOffset(0)}>{t("今天", "Today")}</button>}
          <button className="icon-button" aria-label={t("前一天", "Previous day")} onClick={() => setOffset(offset - 1)}><ChevronLeft /></button>
          <button className="icon-button" aria-label={t("后一天", "Next day")} onClick={() => setOffset(offset + 1)}><ChevronRight /></button>
        </header>
        {!!items.length && <div className="ov-progress">
          <span>{items.map(item => <i key={item.id} data-done={todo.done.has(item.id)} data-current={current === item.id} />)}</span>
          {counts} / {items.length}
        </div>}
        {plan?.summary && <p>{plan.summary}</p>}
        {!items.length && <p>{todo.settings.enabled ? t("这一天还没有安排。", "No plans for this day.") :
          t("连接 Todos，查看日程并让 Agent 安排下一步。", "Connect Todos to see your schedule and plan the next step.")}</p>}
        <div className="ov-timeline">
          {items.map(item => {
            const checked = todo.done.has(item.id);
            const show = expanded === undefined ? current === item.id : expanded === item.id;
            return <div key={item.id} data-current={current === item.id} data-done={checked}>
              <button className="ov-task" aria-expanded={show} onClick={() => setExpanded(show ? "" : item.id)}>
                <i>{checked && <Check />}</i>
                <time>{item.time}</time><strong>{item.title}</strong>
              </button>
              {show && <div className="ov-steps">
                {item.source && props.meeting && <MeetingLink source={item.source} open={props.meeting} />}
                {item.actions?.map((action, i) => {
                  const key = item.id + ":" + (action.id ? "id:" + action.id : i);
                  return <p key={key}>{action.text}
                    {labels.find(m => m.key === key)?.exact.map(target => <button key={target.index.id}
                      onClick={() => todo.open(target, action.text)}>{target.index.title}<ArrowUpRight /></button>)}
                  </p>;
                })}
                {item.boundary && <p>{item.boundary}</p>}
                <button onClick={() => props.composer.fill?.(t("调整", "Adjust") + " " + date + " " + item.time + " " + item.title + " ")}>
                  {t("调整安排", "Reschedule")}</button>
              </div>}
            </div>;
          })}
        </div>
      </div>
    </div>
    <Writer {...props} />
  </aside>;
}
