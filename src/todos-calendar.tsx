import { ChevronRight } from "lucide-react";
import { todosFortnight, type TodosDay, type TodosDocument } from "./todos-data";
import { uiText } from "./ui-language";

export const todoViews = ["today", "tomorrow", "fortnight"] as const;
export type TodoView = typeof todoViews[number];

const locale = () => uiText("zh-CN", "en");

export function shortPlanDate(date: string, weekday = false) {
  return new Intl.DateTimeFormat(locale(), { month: "numeric", day: "numeric", weekday: weekday ? "short" : undefined })
    .format(new Date(date + "T12:00:00"));
}

export function planSummary(plan?: TodosDay) {
  if (plan?.summary) return plan.summary;
  const titles = plan?.items?.map(({ title }) => title) ?? [];
  if (!titles.length) return "";
  return titles.slice(0, 2).join(" · ") + (titles.length > 2 ? " +" + (titles.length - 2) : "");
}

export function TodoViewPicker({ view, change }: { view: TodoView; change: (view: TodoView) => void }) {
  const labels = { today: uiText("今天", "Today"), tomorrow: uiText("明天", "Tomorrow"), fortnight: uiText("两周", "2 weeks") };
  return <nav className="todos-views" data-view={view} aria-label={uiText("查看计划", "View plan")}>
    {todoViews.map((item) => <button key={item} type="button" className="compact" aria-pressed={view === item}
      onClick={() => change(item)}>{labels[item]}</button>)}
  </nav>;
}

export function TodosFortnight({ content, now, open }: { content: TodosDocument | null; now: Date; open: (date: string) => void }) {
  const days = todosFortnight(content, now);
  return <div className="todos-fortnight">
    {[days.slice(0, 7), days.slice(7)].map((week) => {
      const start = week[0].date;
      return <section key={start}>
        <h3>{shortPlanDate(start)} – {shortPlanDate(week[6].date)}</h3>
        <ul>{week.map(({ date, plan }) => {
          const summary = planSummary(plan);
          const label = <><time dateTime={date}>{shortPlanDate(date, true)}</time>
            <span>{summary || uiText("暂无安排", "No plans")}</span></>;
          return <li key={date} data-today={date === days[0].date || undefined}>
            {summary ? <button type="button" className="todos-plan-row" data-plan-date={date} title={summary} onClick={() => open(date)}>
              {label}<ChevronRight aria-hidden="true" />
            </button> : <div className="todos-plan-row" data-empty>{label}</div>}
          </li>;
        })}</ul>
      </section>;
    })}
  </div>;
}
