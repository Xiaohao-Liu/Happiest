import { Fragment, useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowDownToLine, Check, ChevronDown, CircleCheck, Columns2, EyeOff, ListChecks, MessageCircleQuestion, PenLine, Scale, Split, X, type LucideIcon } from "lucide-react";
import type { RoomCall, RoomCard } from "./tied-room";
import { uiText as t } from "./ui-language";
import { coordAction, CoordCard } from "./meeting-room";
import { RequestReferences, useDecisionReferences } from "./room-decision-references";
import { useSpaceVisibility } from "./retained-space";
import { viewOnlyWorkspace } from "./workspace-client";

const kindName: Record<RoomCard["kind"], [string, string]> = {
  confirm: ["确认", "Confirm"], choose: ["选择", "Choose"], questions: ["问答", "Questions"],
  checklist: ["清单", "Checklist"], verdicts: ["逐项裁定", "Verdicts"], compare: ["对比", "Compare"],
};
const kindIcon: Record<RoomCard["kind"], LucideIcon> = {
  confirm: CircleCheck, choose: Split, questions: MessageCircleQuestion, checklist: ListChecks, verdicts: Scale, compare: Columns2,
};
const sourceName = (card: RoomCard, name: (id: string) => string) => card.source === "watchdog" ? t("看门狗", "Watchdog")
  : card.source === "monitor" ? "Monitor · " + name(card.createdBy) : card.source === "room" ? t("房间", "Room") : name(card.createdBy);

type Compare = { kind: "diff" | "files"; diff?: string[]; truncated?: boolean; left: string; right: string };

function Diff({ group, roomId, card, call }: { group: string; roomId: string; card: RoomCard; call: RoomCall }) {
  const [compare, setCompare] = useState<Compare>();
  const [error, setError] = useState("");
  const [expanded, expand] = useState(false);
  const visible = useSpaceVisibility();
  useEffect(() => {
    if (!visible || !expanded) return;
    let live = true;
    setError("");
    setCompare(undefined);
    call<{ compare?: Compare }>(group, "room_view", { roomId, ask: card.id }).then(({ compare }) => {
      if (!live) return;
      if (!compare || compare.left !== card.compare?.left || compare.right !== card.compare?.right) {
        setError(t("对比文件已变化，请重新查看。", "The files changed. Review them again."));
      } else setCompare(compare);
    })
      .catch(reason => { if (live) setError(decisionError(reason)); });
    return () => { live = false; };
  }, [group, roomId, card.id, call, expanded, visible, card.compare?.left, card.compare?.right]);
  if (viewOnlyWorkspace()) return null;
  return <>
    <button className="room-diff-toggle" type="button" aria-expanded={expanded} onClick={() => expand(!expanded)}>
      <ChevronDown aria-hidden="true" />{expanded ? t("收起差异", "Hide changes") : t("查看文本差异", "Show text changes")}
    </button>
    {expanded && (error ? <p role="alert">{error}</p>
      : !compare ? <small role="status">{t("正在读取两个版本…", "Loading both versions…")}</small>
      : compare.kind !== "diff" ? <small>{t("无法生成文本差异，可以分别预览两个版本。", "No text diff available. Preview each version below.")}</small>
      : <pre className="room-diff" aria-label={t("两个版本的差异", "Differences between the versions")}>
        {compare.diff?.length ? compare.diff.map((line, index) => <span key={index} data-sign={line[0] === "+" && !line.startsWith("+++") ? "add"
          : line[0] === "-" && !line.startsWith("---") ? "remove" : undefined}>{line + "\n"}</span>) : !compare.truncated && t("两个版本没有文本差异。", "No text changes.")}
        {compare.truncated && <small>{t("差异过长，仅显示部分内容。", "Long diff. Some changes are omitted.")}</small>}
      </pre>)}
  </>;
}

type CardProps = { group: string; roomId: string; card: RoomCard; call: RoomCall; name: (id: string) => string; readOnly?: boolean };

function decisionError(reason: unknown) {
  const error = reason as { kind?: string; message?: unknown } | null;
  const message = typeof reason === "string" ? reason : error?.message;
  if (typeof message === "string" && message.trim()) return message;
  if (error?.kind === "hostKey") return t("请先核对机器的 SSH 主机指纹。", "Verify the machine’s SSH host key first.");
  return t("无法确认操作结果，请检查连接和决策卡状态。", "Check the connection and card status before trying again.");
}

/** One decision card. Only the user resolves cards; the answer goes back to the room and wakes the creator by its policy.
 * A card shortened to fit a large room's summary loads its full text first; answers are by index either way.
 * Monitor's cards are guesses from a member's prose, so they can also be ignored in one click. */
export function RoomCardView(props: CardProps) {
  const { group, roomId, card } = props;
  // A-1 is only unique within a round. Never reuse a draft or a loaded body across rounds.
  return <Decision key={JSON.stringify([group, roomId, card.id, card.state])} {...props} readOnly={props.readOnly || viewOnlyWorkspace()} />;
}

function Decision(props: CardProps) {
  const { group, roomId, card, call } = props;
  const [full, setFull] = useState<RoomCard | undefined>(() => card.short ? undefined : card);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const refresh = card.short && (!full || full.referenceVersion !== card.referenceVersion);
  const shown = card.short ? full && { ...full, referenceRequest: card.referenceRequest, canRequestReferences: card.canRequestReferences } : card;
  const action = shown && coordAction(shown);
  const body = action && shown?.body;
  const answering = useRef<Promise<unknown>>(undefined);
  const visible = useSpaceVisibility();
  // Bind the exact proposal displayed, including when a compact summary was expanded.
  const decide = useMemo<RoomCall>(() => async <T,>(id: string, op: Parameters<RoomCall>[1], payload: object) => {
    if (body && op === "room_answer" && "action" in payload && payload.action === "reject"
      && !("note" in payload && typeof payload.note === "string" && payload.note.trim())) {
      throw new Error(t("请先写明拒绝原因。", "Give a reason before rejecting."));
    }
    const accept = op === "room_answer" && "action" in payload && payload.action === "accept";
    if (op !== "room_answer") return call<T>(id, op, payload);
    if (answering.current) return answering.current as Promise<T>;
    try {
      const answer = body && accept ? { ...payload, coordCard: body } : payload;
      const request = call<T>(id, op, shown?.referenceVersion ? { ...answer, referenceVersion: shown.referenceVersion } : answer);
      answering.current = request;
      return await request;
    } catch (reason) { throw new Error(decisionError(reason)); }
    finally { answering.current = undefined; }
  }, [call, body, shown?.referenceVersion]);
  useEffect(() => {
    if (!card.short && (!full || full.referenceVersion !== card.referenceVersion)) setFull(card);
    if (!visible || !refresh || viewOnlyWorkspace()) return;
    let live = true;
    setError("");
    call<{ card?: RoomCard }>(group, "room_view", { roomId, ask: card.id, includeDiff: false }).then(({ card: detail }) => {
      if (!live) return;
      if (detail && !detail.short && detail.id === card.id && detail.state === card.state && detail.kind === card.kind
        && detail.task === card.task && detail.createdBy === card.createdBy && detail.referenceVersion === card.referenceVersion) setFull(detail);
      else setError(t("决策卡已变化，请重新查看。", "The card changed. Review it again."));
    }).catch(reason => { if (live) setError(decisionError(reason)); });
    return () => { live = false; };
  }, [group, roomId, card.id, card.state, card.kind, card.task, card.createdBy, card.short, card.referenceVersion, call, attempt, full, visible, refresh]);
  const status = viewOnlyWorkspace() ? <small>{t("当前设备只能查看摘要。", "Only the summary is available on this device.")}</small>
      : error ? <><p role="alert">{error}</p><button type="button" className="room-secondary"
      onClick={() => { setError(""); setAttempt(value => value + 1); }}>{t("重试", "Retry")}</button></>
      : <small>{t("正在读取完整决策卡…", "Loading decision…")}</small>;
  if (!shown) return <article className="room-card"><strong>{card.title}</strong>{status}</article>;
  return <>{refresh && status}
    {action ? <CoordCard action={action} card={shown} group={group} roomId={roomId} call={decide} readOnly={props.readOnly} refreshing={refresh}
      recipient={props.name(shown.createdBy)} />
      : <CardBody {...props} card={shown} call={decide} refreshing={refresh} />}
  </>;
}

function CardBody({ group, roomId, card, call, name, readOnly, refreshing }: CardProps & { refreshing?: boolean }) {
  const { references, compareImages, compareText, viewer, body } = useDecisionReferences(group, roomId, card);
  const radioName = useId();
  const noteField = useRef<HTMLTextAreaElement>(null);
  const response = card.response;
  const [note, setNote] = useState("");
  const [choice, setChoice] = useState<number | null>(card.state === "pending" && card.kind === "choose" ? card.recommend
    : typeof response?.choice === "number" ? response.choice : null);
  const [answers, setAnswers] = useState(() => card.questions.map((_, i) =>
    Array.isArray(response?.answers) && typeof response.answers[i] === "string" ? response.answers[i] as string : ""));
  const [checked, setChecked] = useState<number[]>(() => Array.isArray(response?.checked) ? response.checked.filter(Number.isInteger) : []);
  const [verdicts, setVerdicts] = useState(() => card.items.map((_, index) => {
    const result = Array.isArray(response?.verdicts) ? response.verdicts[index] : undefined;
    return { verdict: typeof result?.verdict === "string" ? result.verdict as string : "", note: typeof result?.note === "string" ? result.note as string : "" };
  }));
  const [sending, setBusy] = useState(false);
  const busy = sending || !!refreshing;
  const [error, setError] = useState("");
  const pending = card.state === "pending" && !readOnly;
  const answer = async (action: "accept" | "reject" | "answer" | "dismiss", extra: object = {}) => {
    if (!pending || busy) return;
    setBusy(true);
    setError("");
    try { await call(group, "room_answer", action === "dismiss" ? { roomId, ask: card.id, action } : { roomId, ask: card.id, action, note, ...extra }); }
    catch (reason) { setError(decisionError(reason)); }
    finally { setBusy(false); }
  };
  const ready = card.kind === "choose" ? choice !== null || !!note.trim()
    : card.kind === "questions" ? answers.every(value => value.trim())
    : card.kind === "verdicts" ? verdicts.every(item => item.verdict)
    : card.kind === "compare" ? choice !== null || !!note.trim() : true;
  const submit = () => card.kind === "choose" ? answer("answer", choice === null ? { choice, text: note.trim(), note: "" } : { choice, text: "" })
    : card.kind === "questions" ? answer("answer", { answers })
    : card.kind === "checklist" ? answer("answer", { checked })
    : card.kind === "verdicts" ? answer("answer", { verdicts })
    : answer(choice === null ? "answer" : "accept", choice === null ? {} : { choice });
  const Kind = kindIcon[card.kind];
  const dismissed = card.response?.dismissed === true;
  const total = card.kind === "questions" ? answers.length : card.kind === "verdicts" || card.kind === "checklist" ? card.items.length : 0;
  const done = card.kind === "questions" ? answers.filter(value => value.trim()).length
    : card.kind === "checklist" ? checked.length : verdicts.filter(item => item.verdict).length;
  const options = card.kind === "compare" ? (card.compare ? [card.compare.left, card.compare.right] : card.options.slice(0, 2)) : card.options;
  return <article className="room-card" data-state={card.state} data-kind={card.kind} data-source={card.source}>
    <header className="room-card-head">
      <span className="room-kind" data-kind={card.kind}><Kind aria-hidden="true" />{t(...kindName[card.kind])}</span>
      <small>{sourceName(card, name)}{card.task && " · " + card.task}{card.then === "none" ? "" : card.then === "wake-on-accept" ? t(" · 接受后继续", " · continues on accept") : ""}</small>
      {pending && card.canRequestReferences && <RequestReferences key={card.referenceVersion ?? 0} group={group} roomId={roomId}
        card={card} call={call} recipient={name(card.createdBy)} disabled={busy} />}
    </header>
    <strong className="room-card-title">{card.title}</strong>
    {body && <p>{body}</p>}
    {card.why && <blockquote className="room-why"><small>{t("理由", "Why")}</small>{card.why}</blockquote>}
    {card.source === "monitor" && pending && <small className="room-card-hint">{t("Monitor 从成员的回复里补建了这张卡，任务照常进行。不是真要你决定的问题可以直接忽略。",
      "Monitor raised this from a member's reply; the task keeps going. Ignore it if there is nothing for you to decide.")}</small>}
    {references()}
    {compareImages}
    {compareText && <Diff roomId={roomId} group={group} card={card} call={call} />}
    {(card.kind === "choose" || card.kind === "compare") && <div className="room-options" role="radiogroup" aria-label={card.title}>
      {options.map((option, index) => <div key={index} className="room-choice">
        <label className="room-option" data-recommended={card.recommend === index}>
          <input type="radio" name={radioName} disabled={!pending || busy} checked={choice === index} onChange={() => setChoice(index)} />
          <span>{card.kind === "compare" && (index ? t("右侧", "Right") : t("左侧", "Left"))}
            {!card.compare && (card.kind === "compare" ? " · " : "") + option}</span>
          {card.recommend === index && <em>{t("推荐", "Recommended")}</em>}
        </label>
        {references(index)}
      </div>)}
    </div>}
    {card.kind === "questions" && card.questions.map((question, index) => <Fragment key={index}><label className="room-field">
      <span>{question}</span>
      <textarea rows={2} data-unanswered={!answers[index].trim() || undefined} readOnly={!pending} disabled={busy} value={answers[index]} onChange={event => setAnswers(answers.map((value, i) => i === index ? event.target.value : value))} />
    </label>{references(index)}</Fragment>)}
    {card.kind === "checklist" && card.items.map((item, index) => <div key={index} className="room-choice"><label className="room-option room-check">
      <input type="checkbox" disabled={!pending || busy} checked={checked.includes(index)}
        onChange={event => setChecked(event.target.checked ? [...checked, index] : checked.filter(value => value !== index))} /><span>{item}</span>
    </label>{references(index)}</div>)}
    {card.kind === "verdicts" && card.items.map((item, index) => <div key={index} className="room-verdict">
      <span>{item}</span>
      {references(index)}
      <div className="room-verdict-row">
        {(["accept", "reject"] as const).map(verdict => <button key={verdict} type="button" data-verdict={verdict} data-unanswered={!verdicts[index].verdict || undefined} aria-pressed={verdicts[index]!.verdict === verdict} disabled={!pending || busy}
          onClick={() => setVerdicts(verdicts.map((value, i) => i === index ? { ...value, verdict } : value))}>
          {verdict === "accept" ? <><Check />{t("接受", "Accept")}</> : <><X />{t("拒绝", "Reject")}</>}</button>)}
        <input aria-label={t("备注", "Note")} placeholder={t("备注", "Note")} disabled={!pending || busy} value={verdicts[index]!.note}
          onChange={event => setVerdicts(verdicts.map((value, i) => i === index ? { ...value, note: event.target.value } : value))} />
      </div>
    </div>)}
    {viewer}
    {pending ? <>
      {total > 1 && <div className="room-progress">
        <span role="status">{card.kind === "checklist" ? t("已勾选", "Checked") : t("已完成", "Completed")} {done} / {total}</span>
        {!ready && <button type="button" disabled={busy} onClick={event => {
          const field = event.currentTarget.closest(".room-card")?.querySelector<HTMLElement>("[data-unanswered]");
          field?.focus({ preventScroll: true });
          field?.scrollIntoView({ block: "center" });
        }}><ArrowDownToLine aria-hidden="true" />{t("定位未填项", "Find unanswered")}</button>}
      </div>}
      {(card.kind === "choose" || card.kind === "compare") && choice !== null &&
        <button type="button" className="room-custom-reply" disabled={busy} onClick={() => { setChoice(null); noteField.current?.focus(); }}>
          <PenLine aria-hidden="true" />{t("改用自定义回复", "Write a different answer")}
        </button>}
      <textarea ref={noteField} className="room-note-input" rows={note.includes("\n") ? 3 : 1} disabled={busy} value={note} aria-label={t("回复说明", "Reply")}
        placeholder={card.kind === "confirm" ? t("拒绝时写明原因", "Give a reason when rejecting")
          : (card.kind === "choose" || card.kind === "compare") && choice === null ? t("选择一项，或直接写回复", "Choose an option or write a reply") : t("补充说明（可选）", "Note (optional)")}
        onChange={event => setNote(event.target.value)} />
      <div className="co-row room-actions">
        {card.source === "monitor" && <button type="button" className="room-secondary room-dismiss" disabled={busy} onClick={() => void answer("dismiss")}>
          <EyeOff />{t("忽略", "Ignore")}</button>}
        {card.kind === "confirm" ? <>
          <button type="button" className="room-secondary" disabled={busy || !note.trim()} title={note.trim() ? undefined : t("先写明拒绝原因", "Give a reason first")} onClick={() => void answer("reject")}><X />{t("拒绝", "Reject")}</button>
          <button type="button" className="room-primary" disabled={busy} onClick={() => void answer("accept")}><Check />{t("接受", "Accept")}</button>
        </> : <>
          {card.kind === "compare" && <button type="button" className="room-secondary" disabled={busy || !note.trim()} onClick={() => void answer("reject")}>{t("都不采用", "Neither")}</button>}
          <button type="button" className="room-primary" disabled={busy || !ready} onClick={() => void submit()}><Check />{t("提交决定", "Submit decision")}</button>
        </>}
      </div>
    </> : card.state !== "pending" && <small className="room-resolved" data-state={card.state}>{dismissed ? t("已忽略", "Ignored")
      : t({ accepted: "已接受", rejected: "已拒绝", answered: "已回答", expired: "已过期", withdrawn: "已撤回", pending: "" }[card.state],
        { accepted: "Accepted", rejected: "Rejected", answered: "Answered", expired: "Expired", withdrawn: "Withdrawn", pending: "" }[card.state])}
      {card.kind === "choose" && typeof card.response?.text === "string" && card.response.text ? " · " + card.response.text : ""}
      {card.response && typeof card.response.note === "string" && card.response.note ? " · " + card.response.note : ""}
      {!dismissed && card.response && typeof card.response.reason === "string" && card.response.reason ? " · " + card.response.reason : ""}</small>}
    {error && <p role="alert">{error}</p>}
  </article>;
}
