import { useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BookOpen, ChevronDown, ChevronLeft, ChevronRight, Clock3, Columns2, FileCode2, FileImage, FileText, Globe, LockKeyhole, Maximize2, MessageCirclePlus, Table2 } from "lucide-react";
import { Dialog } from "./dialog";
import { MarkdownPreview } from "./markdown-preview";
import { fileFormat } from "./preview-content";
import { useSpaceVisibility } from "./retained-space";
import { ArtifactContent, ArtifactDialog, ArtifactSource, roomLocation } from "./room-artifacts";
import type { RoomCall, RoomCard, RoomReference } from "./tied-room";
import { uiText as t } from "./ui-language";
import "./room-decision-references.css";

type FileRef = { entry: ReturnType<typeof roomLocation>; label?: string; item?: number; bound?: string; fresh?: boolean };
type Excerpt = Extract<RoomReference, { text: string }> & { item?: never; fresh?: boolean };
type Material = FileRef | Excerpt;

/** A question to the original member, separate from the user's decision and its draft. */
export function RequestReferences({ group, roomId, card, call, recipient, disabled }: {
  group: string; roomId: string; card: RoomCard; call: RoomCall; recipient: string; disabled: boolean;
}) {
  const visible = useSpaceVisibility();
  const [show, setShow] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [queued, setQueued] = useState(false);
  const pending = useRef(false);
  const last = useRef<{ text: string; id: string }>(undefined);
  useEffect(() => { if (!visible) setShow(false); }, [visible]);
  if (!card.canRequestReferences || !card.task) return null;
  const target = recipient + " · " + card.task;
  if (card.referenceRequest || queued) return <>
    <button type="button" className="room-request-wait" aria-haspopup="dialog" onClick={() => setShow(true)}>
      <Clock3 aria-hidden="true" />{t("等待补充", "Requested")}
    </button>
    {visible && show && createPortal(<Dialog title={t("等待补充资料", "Waiting for references")} close={() => setShow(false)} busy={false}>
      <div className="room-ref-request">
        <strong>{card.title}</strong>
        <small>{t("已向成员请求补充资料 · ", "Requested from ") + target}</small>
        <div role="note">{card.referenceRequest?.text || text}</div>
        <small>{t("你可以继续作答。提交决定后，这项请求将结束。", "You can still answer. Submitting your decision closes this request.")}</small>
        <footer><button type="button" onClick={() => setShow(false)}>{t("返回决策卡", "Back to decision")}</button></footer>
      </div>
    </Dialog>, document.body)}
  </>;
  const submit = async () => {
    if (disabled || pending.current || !text.trim()) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      if (last.current?.text !== text.trim()) last.current = { id: crypto.randomUUID(), text: text.trim() };
      const messageId = last.current.id;
      const result = await call<{ messageId?: string }>(group, "room_user", {
        kind: "requestReferences", roomId, ask: card.id, task: card.task, to: card.createdBy,
        referenceVersion: card.referenceVersion ?? 0, messageId, text: last.current.text,
      });
      if (result?.messageId !== messageId) throw Error(t("未确认登记，请核对 Room 后再试。", "Request unconfirmed. Check the Room before retrying."));
      setQueued(true);
      setShow(false);
    } catch (reason) {
      const detail = typeof reason === "string" ? reason : (reason as { message?: string })?.message;
      setError(detail || t("未确认登记，请核对 Room 后再试。", "Request unconfirmed. Check the Room before retrying."));
    } finally { pending.current = false; setBusy(false); }
  };
  return <>
    <button type="button" className="room-request-open" disabled={disabled} aria-haspopup="dialog" onClick={() => setShow(true)}>
      <MessageCirclePlus aria-hidden="true" />{t("请补资料", "Ask for more")}
    </button>
    {visible && show && createPortal(<Dialog title={t("请成员补充参考资料", "Request references")} close={() => setShow(false)} busy={busy}>
      <form className="room-ref-request" onSubmit={event => { event.preventDefault(); void submit(); }}>
        <strong>{card.title}</strong>
        <label>{t("发给 ", "Ask ") + target}
          <textarea rows={3} value={text} maxLength={240} disabled={busy} placeholder={t("例如，给我看两种方案的效果图", "For example, show both layouts side by side.")}
            onChange={event => setText(event.target.value)} />
        </label>
        <small>{t("请求会记入任务讨论。补充资料会回到这张卡，决定仍由你提交。", "The request goes into the task thread. Evidence returns to this card. You can still decide at any time.")}</small>
        {error && <div role="alert" className="form-error">{error}</div>}
        <footer><button type="button" disabled={busy} onClick={() => setShow(false)}>{t("取消", "Cancel")}</button>
          <button type="submit" className="primary" disabled={busy || disabled || !text.trim()}>{busy ? t("正在请求…", "Requesting…") : t("发送请求", "Send request")}</button>
        </footer>
      </form>
    </Dialog>, document.body)}
  </>;
}

function materials(card: RoomCard) {
  const rows: Material[] = [];
  function add(path: string, item?: number, label?: string, fresh = false) {
    const match = rows.find(file => "entry" in file && file.entry.path === path && file.item === item);
    if (match) {
      if (label && !match.label) match.label = label;
      if (fresh) match.fresh = true;
      return;
    }
    rows.push({ entry: roomLocation(path), label, item, fresh, bound: card.file?.path === path ? card.file.sha256 : undefined });
  }
  if (card.file) add(card.file.path);
  if (card.compare) {
    add(card.compare.left, 0);
    add(card.compare.right, 1);
  }
  if (Array.isArray(card.references)) for (const [index, ref] of card.references.entries()) {
    if (!ref || typeof ref !== "object" || (ref.label !== undefined && typeof ref.label !== "string")) continue;
    const fresh = card.state === "pending" && index >= card.references.length - (card.recentReferences ?? 0);
    if ("path" in ref && typeof ref.path === "string") add(ref.path, ref.item, ref.label, fresh);
    else if ("text" in ref && typeof ref.text === "string" && ref.label) rows.push({ label: ref.label, text: ref.text, fresh });
  }
  // Next/previous follows the visual order, from the general references down through the items.
  rows.sort((a, b) => (a.item ?? -1) - (b.item ?? -1));
  const files = rows.filter((row): row is FileRef => "entry" in row);
  const body = card.gate && files.map(file => file.entry.path).join("、") === card.body ? "" : card.body;
  const compareText = card.compare && [card.compare.left, card.compare.right].every(path => {
    const entry = roomLocation(path);
    return entry.kind === "file" && ["text", "markdown", "html"].includes(fileFormat(entry.name).kind);
  });
  return { files, rows, body, compareText };
}

function ExcerptRow({ refText }: { refText: Excerpt }) {
  const [expanded, expand] = useState(false);
  const id = useId();
  return <div className="room-ref-excerpt">
    <button type="button" aria-expanded={expanded} aria-controls={id} onClick={() => expand(!expanded)}>
      <BookOpen aria-hidden="true" /><span>{refText.label}</span>
      {refText.fresh && <em className="room-ref-new">{t("新补充", "New")}</em>}<ChevronDown aria-hidden="true" />
    </button>
    {expanded && <div id={id} tabIndex={0} role="region" aria-label={refText.label}>
      <MarkdownPreview text={refText.text} path="" />
    </div>}
  </div>;
}

function FileRow({ file, open }: { file: FileRef; open: () => void }) {
  const { entry, label, bound } = file;
  const format = fileFormat(entry.name);
  const Icon = bound ? LockKeyhole : entry.kind === "link" ? Globe : format.kind === "image" ? FileImage
    : /\.(csv|tsv)$/i.test(entry.name) ? Table2 : format.kind === "text" && format.language ? FileCode2 : FileText;
  const context = [bound && t("绑定版本", "Bound version"), label && entry.name].filter(Boolean).join(" · ");
  return <button className="room-ref-open" type="button" title={entry.path} onClick={open} aria-haspopup="dialog">
    <Icon aria-hidden="true" /><span><strong>{label || entry.name}</strong>{context && <small>{context}</small>}</span>
    {file.fresh && <em className="room-ref-new">{t("新补充", "New")}</em>}
    <Maximize2 aria-hidden="true" />
  </button>;
}

function ReferenceList({ rows, open, item }: {
  rows: Material[]; open: (file: FileRef) => void; item?: number;
}) {
  const [more, setMore] = useState(false);
  const count = rows.length;
  return <div className="room-refs" data-item={item}>
    {item === undefined && <div className="room-refs-head"><span>{t("参考资料", "References")}</span><span>{count}</span></div>}
    {(more ? rows : rows.slice(0, 3)).map((row, i) => "entry" in row
      ? <FileRow key={row.entry.path} file={row} open={() => open(row)} />
      : <ExcerptRow key={i} refText={row} />)}
    {count > 3 && <button type="button" className="room-ref-more" aria-expanded={more} onClick={() => setMore(!more)}>
      {!more && rows.slice(3).some(row => row.fresh) && <em className="room-ref-new">{t("新补充", "New")}</em>}
      {more ? t("收起", "Show less") : t("还有 " + (count - 3) + " 项", "Show " + (count - 3) + " more")}<ChevronDown aria-hidden="true" />
    </button>}
  </div>;
}

function itemName(card: RoomCard, index?: number) {
  if (index === undefined) return "";
  if (card.kind === "compare") return index ? t("右侧", "Right") : t("左侧", "Left");
  const items = card.kind === "choose" ? card.options : card.kind === "questions" ? card.questions : card.items;
  return (index + 1) + ". " + (items[index] ?? "");
}

/** Keep previews outside labels and the answer form. The only operation on opening a file is a read. */
export function useDecisionReferences(group: string, roomId: string, card: RoomCard) {
  const source = useContext(ArtifactSource);
  const visible = useSpaceVisibility();
  const { files, rows, body, compareText } = useMemo(() => materials(card), [card]);
  const registration = { group, roomId, task: card.task ?? undefined, ask: card.id };
  const scope = JSON.stringify([group, roomId, card.id, card.task, source?.machineId, source?.anchor, source?.relay,
    files.map(file => [file.entry.path, file.item, file.bound])]);
  const [selection, select] = useState<{ scope: string; index: number }>();
  const index = selection?.scope === scope && visible ? selection.index : undefined;
  const current = index === undefined ? undefined : files[index];
  const pair = files.filter(file => file.entry.kind === "file" && fileFormat(file.entry.name).kind === "image");
  const compare = pair.length === 2 && pair[0].entry.path !== pair[1].entry.path;
  const close = () => select(undefined);
  const open = (file: FileRef) => select({ scope, index: files.indexOf(file) });
  useEffect(() => { if (selection && index === undefined) select(undefined); }, [selection, index]);

  const references = (item?: number) => {
    const list = rows.filter(row => row.item === item);
    const single = list.length === 1 ? list[0] : undefined;
    if (item !== undefined && single && "entry" in single && !single.label && !single.bound && !single.fresh && single.entry.kind === "file"
      && (card.kind === "choose" || card.kind === "checklist") && fileFormat(single.entry.name).kind === "image") {
      return <button type="button" className="room-ref-open room-ref-image" aria-haspopup="dialog" title={single.entry.path}
        aria-label={t("预览图片 ", "Preview image ") + single.entry.name} onClick={() => open(single)}>
        <FileImage aria-hidden="true" />{t("看图", "View")}
      </button>;
    }
    return list.length ? <ReferenceList item={item} rows={list} open={open} /> : null;
  };
  const compareImages = compare && <button type="button" className="room-pair-open" aria-haspopup="dialog"
    onClick={() => select({ scope, index: -1 })}><Columns2 />{t("对照两张图", "Compare images")}</button>;

  const navigation = current && index !== undefined && <div className="room-ref-nav">
    <div><strong>{itemName(card, current.item) || card.title}</strong>
      {current.label && <span>{current.label}</span>}
      {current.bound && <code title={current.bound}>{t("绑定版本", "Bound version")} · SHA-256 {current.bound.slice(0, 12)}</code>}</div>
    {files.length > 1 && <nav aria-label={t("切换参考资料", "Browse references")}>
      <button type="button" className="icon-button" aria-label={t("上一份参考资料", "Previous reference")} disabled={index === 0}
        onClick={() => open(files[index - 1])}><ChevronLeft /></button>
      <span aria-live="polite">{index + 1} / {files.length}</span>
      <button type="button" className="icon-button" aria-label={t("下一份参考资料", "Next reference")} disabled={index === files.length - 1}
        onClick={() => open(files[index + 1])}><ChevronRight /></button>
    </nav>}
  </div>;
  const viewer = current ? createPortal(<ArtifactDialog key={scope + index} entry={current.entry} navigation={navigation}
    source={source} registration={registration} close={close} />, document.body)
    : compare && index === -1 && createPortal(<Dialog title={t("对照两张图", "Compare images")} close={close} busy={false}>
      <div className="room-ref-pair">{pair.map(file => <figure key={file.entry.path}>
        <figcaption><strong>{itemName(card, file.item) || file.label || file.entry.name}</strong>
          <span title={file.entry.path}>{file.entry.name}</span></figcaption>
        <ArtifactContent source={source} entry={file.entry} registration={registration} />
        <button type="button" className="secondary-button" onClick={() => open(file)}><Maximize2 />{t("单独查看", "View image")}</button>
      </figure>)}</div>
    </Dialog>, document.body);
  return { references, compareImages, compareText, viewer, body };
}
