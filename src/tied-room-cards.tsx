import { useEffect, useMemo, useState } from "react";
import { Check, CircleCheck, Columns2, EyeOff, ListChecks, MessageCircleQuestion, Scale, Split, X, type LucideIcon } from "lucide-react";
import type { RoomCall, RoomCard } from "./tied-room";
import { uiText as t } from "./ui-language";
import { coordAction, CoordCard } from "./meeting-room";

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
  useEffect(() => {
    let live = true;
    call<{ compare?: Compare }>(group, "room_view", { roomId, ask: card.id }).then(result => { if (live) setCompare(result.compare); })
      .catch(reason => { if (live) setError(decisionError(reason)); });
    return () => { live = false; };
  }, [group, roomId, card.id, call]);
  if (error) return <p role="alert">{error}</p>;
  if (!compare) return <small>{t("正在读取两个版本…", "Loading both versions…")}</small>;
  if (compare.kind !== "diff") return <div className="room-compare"><code>{compare.left}</code><code>{compare.right}</code>
    <small>{t("非文本文件，请在机器上打开两个版本比较。", "Binary files: open both versions on the machine to compare.")}</small></div>;
  return <pre className="room-diff" aria-label={t("两个版本的差异", "Differences between the versions")}>
    {compare.diff!.map((line, index) => <span key={index} data-sign={line[0] === "+" && !line.startsWith("+++") ? "add"
      : line[0] === "-" && !line.startsWith("---") ? "remove" : undefined}>{line + "\n"}</span>)}
    {compare.truncated && <small>{t("差异过长，只显示前 800 行。", "Long diff: first 800 lines shown.")}</small>}
  </pre>;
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
  return <Decision key={JSON.stringify([group, roomId, card.id, card.state])} {...props} />;
}

function Decision(props: CardProps) {
  const { group, roomId, card, call } = props;
  const [full, setFull] = useState<RoomCard>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const shown = card.short ? full : card;
  const action = shown && coordAction(shown);
  const body = action && shown?.body;
  // Bind the exact proposal displayed, including when a compact summary was expanded.
  const decide = useMemo<RoomCall>(() => async <T,>(id: string, op: Parameters<RoomCall>[1], payload: object) => {
    if (body && op === "room_answer" && "action" in payload && payload.action === "reject"
      && !("note" in payload && typeof payload.note === "string" && payload.note.trim())) {
      throw new Error(t("请先写明拒绝原因。", "Give a reason before rejecting."));
    }
    const accept = op === "room_answer" && "action" in payload && payload.action === "accept";
    try { return await call<T>(id, op, body && accept ? { ...payload, coordCard: body } : payload); }
    catch (reason) { throw new Error(decisionError(reason)); }
  }, [call, body]);
  useEffect(() => {
    if (!card.short || full) return;
    let live = true;
    call<{ card?: RoomCard }>(group, "room_view", { roomId, ask: card.id }).then(({ card: detail }) => {
      if (!live) return;
      if (detail && !detail.short && detail.id === card.id && detail.state === card.state && detail.kind === card.kind) setFull(detail);
      else setError(t("决策卡已变化，请重新查看。", "The card changed. Review it again."));
    }).catch(reason => { if (live) setError(decisionError(reason)); });
    return () => { live = false; };
  }, [group, roomId, card.id, card.state, card.kind, card.short, call, attempt, full]);
  if (!shown) return <article className="room-card"><strong>{card.title}</strong>
    {error ? <><p role="alert">{error}</p><button type="button" className="room-secondary"
      onClick={() => { setError(""); setAttempt(value => value + 1); }}>{t("重试", "Retry")}</button></>
      : <small>{t("正在读取完整决策卡…", "Loading decision…")}</small>}
  </article>;
  if (action) return <CoordCard action={action} card={shown} group={group} roomId={roomId} call={decide} readOnly={props.readOnly} />;
  return <CardBody {...props} card={shown} call={decide} />;
}

function CardBody({ group, roomId, card, call, name, readOnly }: CardProps) {
  const [note, setNote] = useState("");
  const [choice, setChoice] = useState<number | null>(card.kind === "choose" ? card.recommend : null);
  const [answers, setAnswers] = useState(() => card.questions.map(() => ""));
  const [checked, setChecked] = useState<number[]>([]);
  const [verdicts, setVerdicts] = useState(() => card.items.map(() => ({ verdict: "", note: "" })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = card.state === "pending" && !readOnly;
  const answer = async (action: "accept" | "reject" | "answer" | "dismiss", extra: object = {}) => {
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
  return <article className="room-card" data-state={card.state} data-kind={card.kind} data-source={card.source}>
    <header className="room-card-head">
      <span className="room-kind" data-kind={card.kind}><Kind aria-hidden="true" />{t(...kindName[card.kind])}</span>
      <small>{sourceName(card, name)}{card.task && " · " + card.task}{card.then === "none" ? "" : card.then === "wake-on-accept" ? t(" · 接受后继续", " · continues on accept") : ""}</small>
    </header>
    <strong className="room-card-title">{card.title}</strong>
    {card.body && <p>{card.body}</p>}
    {card.why && <blockquote className="room-why"><small>{t("理由", "Why")}</small>{card.why}</blockquote>}
    {card.source === "monitor" && pending && <small className="room-card-hint">{t("Monitor 从成员的回复里补建了这张卡，任务照常进行。不是真要你决定的问题可以直接忽略。",
      "Monitor raised this from a member's reply; the task keeps going. Ignore it if there is nothing for you to decide.")}</small>}
    {card.file && <code className="room-file" title={card.file.sha256}>{card.file.path}</code>}
    {card.kind === "choose" && <div className="room-options" role="radiogroup" aria-label={card.title}>
      {card.options.map((option, index) => <label key={index} className="room-option" data-recommended={card.recommend === index}>
        <input type="radio" name={card.id} disabled={!pending || busy} checked={choice === index} onChange={() => setChoice(index)} />
        <span>{option}</span>{card.recommend === index && <em>{t("推荐", "Recommended")}</em>}
      </label>)}
    </div>}
    {card.kind === "questions" && card.questions.map((question, index) => <label key={index} className="room-field">
      <span>{question}</span>
      <textarea rows={2} disabled={!pending || busy} value={answers[index]} onChange={event => setAnswers(answers.map((value, i) => i === index ? event.target.value : value))} />
    </label>)}
    {card.kind === "checklist" && card.items.map((item, index) => <label key={index} className="room-option room-check">
      <input type="checkbox" disabled={!pending || busy} checked={checked.includes(index)}
        onChange={event => setChecked(event.target.checked ? [...checked, index] : checked.filter(value => value !== index))} /><span>{item}</span>
    </label>)}
    {card.kind === "verdicts" && card.items.map((item, index) => <div key={index} className="room-verdict">
      <span>{item}</span>
      <div className="room-verdict-row">
        {(["accept", "reject"] as const).map(verdict => <button key={verdict} type="button" data-verdict={verdict} aria-pressed={verdicts[index]!.verdict === verdict} disabled={!pending || busy}
          onClick={() => setVerdicts(verdicts.map((value, i) => i === index ? { ...value, verdict } : value))}>
          {verdict === "accept" ? <><Check />{t("接受", "Accept")}</> : <><X />{t("拒绝", "Reject")}</>}</button>)}
        <input aria-label={t("备注", "Note")} placeholder={t("备注", "Note")} disabled={!pending || busy} value={verdicts[index]!.note}
          onChange={event => setVerdicts(verdicts.map((value, i) => i === index ? { ...value, note: event.target.value } : value))} />
      </div>
    </div>)}
    {card.kind === "compare" && <>
      {card.compare ? <Diff roomId={roomId} group={group} card={card} call={call} /> : null}
      <div className="room-options" role="radiogroup" aria-label={card.title}>
        {[card.compare?.left ?? card.options[0], card.compare?.right ?? card.options[1]].map((option, index) => <label key={index} className="room-option">
          <input type="radio" name={card.id} disabled={!pending || busy} checked={choice === index} onChange={() => setChoice(index)} />
          <span>{index ? t("右侧：", "Right: ") : t("左侧：", "Left: ")}{option}</span>
        </label>)}
      </div>
    </>}
    {pending ? <>
      <textarea className="room-note-input" rows={note.includes("\n") ? 3 : 1} disabled={busy} value={note} aria-label={t("回复说明", "Reply")}
        placeholder={card.kind === "confirm" ? t("拒绝时写明原因", "Give a reason when rejecting")
          : card.kind === "choose" && choice === null ? t("选择一项，或直接写回复", "Choose an option or write a reply") : t("补充说明（可选）", "Note (optional)")}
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
