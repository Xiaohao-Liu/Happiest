import { waitingIcon, waitingLabel, type WaitingReason } from "./agent-attention";
import { Check, CheckCheck, ChevronUp, Circle, CircleAlert, CircleStop, LoaderCircle } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { AgentNotice } from "./agent-completions";
import { useActivity } from "./activity-state";
import { uiText } from "./ui-language";

type ActivitySession = {
  key: string;
  title: string;
  context: string;
};

type ActiveSession = ActivitySession & { instruction?: string; waitingReason?: WaitingReason; state: "running" | "background" | "waiting" };
type FinishedSession = ActivitySession & { notice: AgentNotice; status: string; available: boolean };

export function SidebarActivity({ active, finished, viewedKey, busy, defaultExpanded, animateStatus, onSelect, markRead }: {
  active: ActiveSession[];
  finished: FinishedSession[];
  viewedKey?: string | null;
  busy: boolean;
  defaultExpanded: boolean;
  animateStatus: boolean;
  onSelect: (key: string) => void;
  markRead: () => void;
}) {
  const listId = useId();
  const activity = useActivity();
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [index, setIndex] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const waiting = active.filter((item) => item.state === "waiting");
  const unread = finished.filter(({ notice }) => !notice.read && notice.kind !== "waiting");
  const running = active.filter((item) => item.state === "running");
  const background = active.filter((item) => item.state === "background");
  const items = [...finished, ...waiting, ...running, ...background];
  const previews = [...waiting, ...unread, ...running, ...background];
  const next = previews.length ? previews[index % previews.length] : undefined;
  const latestFinish = unread[0]?.notice;

  useEffect(() => { if (latestFinish) setIndex(0); }, [latestFinish]);

  const [scrollTime, setScrollTime] = useState(0);
  useEffect(() => {
    if (activity !== "foreground" || expanded || hovered || focused || previews.length < 2) return;
    const timer = window.setTimeout(() => setIndex((current) => (current + 1) % previews.length), Math.max(4200, scrollTime));
    return () => window.clearTimeout(timer);
  }, [activity, expanded, hovered, focused, previews.length, latestFinish, index, scrollTime]);

  if (!items.length) return null;

  const isFinished = next && "notice" in next;
  const isWaiting = next && !isFinished && next.state === "waiting";
  const isBackground = next && !isFinished && next.state === "background";
  const backgroundLabel = uiText("后台任务运行中", "Background tasks running");
  const preview = !next ? "" : isFinished ? next.status + " · " + next.title
    : isWaiting ? waitingLabel(next.waitingReason) + " · " + next.title
    : isBackground ? backgroundLabel + " · " + next.title
      : next.instruction || uiText("暂无用户指令", "No user instruction");
  const categories = [
    uiText(`${waiting.length} 个待确认`, `${waiting.length} need input`),
    uiText(`${running.length} 个运行中`, `${running.length} running`),
    uiText(`${background.length} 个后台`, `${background.length} in the background`),
    uiText(`${unread.length} 条未读`, `${unread.length} unread`),
  ];
  const label = categories.join(" · ");
  const sectionLabel = uiText("会话活动", "Session activity");
  return <section className="running-sessions" aria-label={sectionLabel}
    data-animate-status={animateStatus && activity === "foreground" || undefined}>
    <button type="button" className="running-sessions-toggle" aria-expanded={expanded} aria-controls={listId}
      aria-label={[sectionLabel, label, !expanded && preview].filter(Boolean).join(" · ")}
      title={expanded ? uiText("收起会话活动", "Collapse session activity")
        : next ? [next.title, next.context, preview].filter(Boolean).join(" · ") : sectionLabel}
      onClick={() => setExpanded(!expanded)} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
      <span className="running-sessions-counts" aria-hidden="true">
        {waiting.length > 0 && <span className="running-sessions-count running-sessions-waiting"><CircleAlert />{waiting.length}</span>}
        {running.length > 0 && <span className="running-sessions-count running-sessions-live"><LoaderCircle className="running-sessions-spinner" />{running.length}</span>}
        {background.length > 0 && <span className="running-sessions-count running-sessions-live" title={backgroundLabel}><Circle />{background.length}</span>}
        {unread.length > 0 && <span className="running-sessions-count running-sessions-finish"><Check />{unread.length}</span>}
      </span>
      {expanded || !next
        ? <span className="running-sessions-preview">{sectionLabel}</span>
        : <MarqueeText key={next.key + (isFinished ? ":finished" : ":running")} text={preview}
          paused={hovered || focused} onDuration={setScrollTime} />}
      <ChevronUp className="running-sessions-chevron" aria-hidden="true" />
    </button>
    <div id={listId} hidden={!expanded}>
      {expanded && <>
        {unread.length > 0 && <button type="button" className="text-button activity-mark-read" onClick={markRead}>
          <CheckCheck aria-hidden="true" />{uiText("全部已读", "Mark all as read")}
        </button>}
        <ul className="running-sessions-list">
          {items.map((item) => {
            const complete = "notice" in item;
            const needsInput = !complete && item.state === "waiting";
            const WaitGlyph = waitingIcon(complete && item.notice.kind === "waiting" ? item.notice.reason : !complete ? item.waitingReason : undefined);
            const inBackground = !complete && item.state === "background";
            const exited = complete && item.notice.kind === "exited";
            const status = complete ? item.status : needsInput ? waitingLabel(item.waitingReason)
              : inBackground ? backgroundLabel : uiText("运行中", "Running");
            const detail = status;
            return <li key={item.key + (complete ? ":" + item.notice.kind + ":" + item.notice.at : ":running")}>
              <button type="button" className="running-session-row" data-finished={complete && !item.notice.read} data-waiting={needsInput || undefined} data-background={inBackground || undefined} data-exited={exited || undefined}
                disabled={busy || (complete && !item.available)} aria-current={item.key === viewedKey}
                aria-label={[item.title, status, !complete && item.instruction].filter(Boolean).join(" · ")}
                title={[item.title, item.context, detail].filter(Boolean).join(" · ")} onClick={() => onSelect(item.key)}>
                <span className="running-session-status" aria-hidden="true">
                  {exited ? <CircleStop className="running-sessions-exited" />
                    : complete && item.notice.kind === "waiting" ? <WaitGlyph />
                    : complete ? <Check className={!item.notice.read ? "running-sessions-finish" : undefined} />
                    : needsInput ? <WaitGlyph className="running-sessions-waiting" aria-hidden="true" />
                    : inBackground ? <Circle className="running-sessions-live" />
                    : <LoaderCircle className="running-sessions-spinner" />}
                </span>
                <span className="running-session-name">{item.title}</span>
                <span className="running-session-instruction">{detail}</span>
              </button>
            </li>;
          })}
        </ul>
      </>}
    </div>
  </section>;
}

const marqueeSpeed = 40;
// Keyframes hold the text still for the first and last 15% of each pass.
const marqueeTravel = 0.7;

export function MarqueeText({ text, paused, onDuration }: { text: string; paused?: boolean; onDuration?: (ms: number) => void }) {
  const outer = useRef<HTMLSpanElement>(null);
  const [distance, setDistance] = useState(0);
  useLayoutEffect(() => {
    const measure = () => {
      const element = outer.current;
      const content = element?.firstElementChild;
      if (element && content instanceof HTMLElement) setDistance(Math.max(0, content.offsetWidth - element.clientWidth));
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (outer.current) observer.observe(outer.current);
    return () => observer.disconnect();
  }, [text]);
  const duration = distance > 0 ? Math.max(3000, distance / marqueeSpeed * 1000 / marqueeTravel) : 0;
  useEffect(() => onDuration?.(duration), [duration, onDuration]);
  return <span ref={outer} className="running-sessions-preview" data-marquee={distance > 0 || undefined}
    data-paused={paused || undefined}
    style={distance > 0 ? {
      "--marquee-distance": `-${distance}px`,
      "--marquee-duration": `${duration}ms`,
    } as CSSProperties : undefined}>
    <span className="running-sessions-marquee">{text}</span>
  </span>;
}
