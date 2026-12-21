import { Activity, CheckCheck, CircleDashed, Clock3, Inbox, ChartNoAxesColumn } from "lucide-react";
import { useState } from "react";
import { completionHours, projectTime, type OverviewGroup } from "./overview-data";
import { uiText as t } from "./ui-language";

export type Metric = "working" | "attention" | "open" | "finished";
type Props = {
  projects: OverviewGroup[]; now: number; working: number; attention: number; open: number; dates: number[];
  choose: (view: Metric) => void; reveal: (id: string) => void;
};

function duration(seconds: number) {
  if (!seconds) return "–";
  if (seconds < 60) return "<1m";
  const minutes = Math.floor(seconds / 60);
  const h = Math.floor(minutes / 60);
  return h ? h + "h" + (minutes % 60 ? " " + minutes % 60 + "m" : "") : minutes + "m";
}

function Effort({ projects, reveal }: Pick<Props, "projects" | "reveal">) {
  const { total, parts } = projectTime(projects);
  const [hover, setHover] = useState("");
  let start = 0;
  const title = t("今日 Agent 用时", "Agent time today");
  return <div className="ov-effort" title={t("按监控机器的本地日累计，多个 Agent 并行时分别计时", "Sum of monitored Agent times since each host’s midnight, including parallel work")}>
    <h4><Clock3 />{title}</h4>
    <div className="ov-effort-body">
      <div className="ov-ring">
        <svg viewBox="0 0 100 100" aria-hidden="true">
          {!total && <circle cx="50" cy="50" r="43" stroke="var(--edge)" />}
          {parts.map(({ id, seconds }, i) => {
            const size = 100 * seconds / total, offset = start;
            start += size;
            const gap = parts.length > 1 ? Math.min(1, size * .15) : 0;
            return <circle key={id} cx="50" cy="50" r="43" pathLength="100" className={"slice-" + i}
              strokeDasharray={size - gap + " " + (100 - size + gap)} strokeDashoffset={-offset}
              opacity={hover && hover !== id ? .3 : 1} />;
          })}
        </svg>
        <strong>{duration(total)}</strong>
      </div>
      <div className="ov-legend">
        {!total && <small>{t("暂无监控用时记录", "No time recorded yet")}</small>}
        {parts.map((p, i) => <button key={p.id} className={"slice-" + i} disabled={!p.id} title={p.name}
          onMouseEnter={() => setHover(p.id)} onMouseLeave={() => setHover("")} onClick={() => reveal(p.id)}>
          <i /><span>{p.name}</span><small>{duration(p.seconds)}</small>
        </button>)}
      </div>
    </div>
  </div>;
}

function Throughput({ now, dates, choose }: Pick<Props, "dates" | "now" | "choose">) {
  const hours = completionHours(now, dates);
  const high = Math.max(1, ...hours);
  const [hover, setHover] = useState<number>();
  const clock = (i: number) => new Date((now - (24 - i) * 3600) * 1000).toTimeString().slice(0, 5);
  const label = (i: number) => clock(i) + " – " + clock(i + 1) + " · " + t(hours[i] + " 项", hours[i] + " done");
  return <div className="ov-throughput">
    <h4><ChartNoAxesColumn />{t("完成分布", "Completions")}
      <small>{hover === undefined ? t("近 24 小时", "Last 24h") : label(hover)}</small>
    </h4>
    <button className="ov-histogram" aria-label={t("查看近 24 小时完成记录", "Show work completed in the last 24 hours")}
      onClick={() => choose("finished")} onMouseLeave={() => setHover(undefined)}>
      <span className="ov-bars"><small aria-hidden="true">{dates.length ? high : 0}</small>{hours.map((count, i) => <span key={i} data-count={count} onMouseEnter={() => setHover(i)} title={label(i)}>
        <i style={{ height: count * 100 / high + "%" }} /></span>)}</span>
      <span className="ov-axis"><span>−24h</span><span>−18h</span><span>−12h</span><span>−6h</span><span>{t("现在", "Now")}</span></span>
    </button>
  </div>;
}

export function Metrics(props: Props) {
  const tiles = [
    ["working", Activity, t("运行中", "Running"), props.working],
    ["attention", Inbox, t("等我处理", "Needs me"), props.attention],
    ["open", CircleDashed, t("项目待做", "Open tasks"), props.open],
    ["finished", CheckCheck, t("24h 完成", "Done · 24h"), props.dates.length],
  ] as const;
  return <div className="ov-stats">
    <div className="ov-kpis">{tiles.map(([id, Icon, name, count]) =>
      <button key={id} data-metric={id} onClick={() => props.choose(id)}>
        <span><Icon />{name}</span><strong>{count}</strong>
      </button>)}</div>
    <div className="ov-charts"><Effort {...props} /><Throughput {...props} /></div>
  </div>;
}
