import { ArrowUp, ChevronDown, ClipboardPaste, LoaderCircle, Plus, SquarePen, X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { androidClient, invoke } from "./native";
import { sessionKey, type Profile, type Session } from "./machines";
import { uiText as t } from "./ui-language";
import { readPreference } from "./preferences";
import type { Experiment } from "./experiments-controller";
import type { TiedGroup } from "./tied-sessions";
import { BridgeRisk } from "./tied-external";
import { tiedExchange } from "./tied-exchange";
import { reviewBatch, track } from "./work-log";
import { useSessionFileDrop } from "./session-file-drop";
import { useSessionOutputs } from "./session-outputs";
import type { Upload } from "./session-upload";
import type { ContextFiles } from "./terminal-tools";
import { ComposerEditor, Choices, templates, type Choice } from "./composer-editor";
import { changes, memories, notes, reports } from "./composer-context";
import { attach, attachPaths, body, complete, destinations, draftKey, patch, read, subscribe, update, type Reference } from "./composer-model";
import { UncertainDelivery } from "./tied-delivery";
import "./composer.css";

type Source = Session & { machine: Profile; machineId: string };
type Props = {
  session: Source; sessions: Source[]; title: (s: Source) => string; groups: TiedGroup[]; group?: TiedGroup;
  split: boolean; files: ContextFiles; enabled: boolean; pairedReady: boolean; upload: (source: Upload) => void; browse: () => void;
  selection: () => string; back: () => void; stage: (text: string, submit: boolean) => Promise<void>;
  monitor: () => void; workflow: () => void; inbox: () => void; refresh: () => void; handoff?: () => void;
  experiments: Experiment[]; macId: string;
};

const collapsedKey = "happiest.composerCollapsed";
const templateKey = "happiest.composerTemplates";
const describe = (e: unknown) => e && typeof e === "object" && "message" in e ? String(e.message) : String(e);
const invalid = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/u;

export function Composer(p: Props) {
  const { session, group, files } = p;
  const owner = sessionKey(session);
  const key = draftKey(session);
  const state = useSyncExternalStore(subscribe, () => read(key));
  const { draft, busy, check, error, notice, history } = state;
  const [collapsed, collapse] = useState(() => readPreference(collapsedKey, false));
  const [menu, setMenu] = useState<Choice[]>();
  const [loading, setLoading] = useState(false);
  const [custom, setCustom] = useState(() => {
    const saved = readPreference<unknown>(templateKey, []);
    return Array.isArray(saved) ? saved.filter((v): v is string => typeof v === "string") : [];
  });
  const [editing, setEditing] = useState<string>();
  const input = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const selection = useRef("");
  const [directory, setDirectory] = useState<{ cwd: string; paths: string[] }>();
  const listing = useRef(false);
  function listFiles() {
    if (!p.enabled || routed || !session.cwd || listing.current || session.cwd === directory?.cwd) return;
    listing.current = true;
    const { machineId, cwd } = session;
    // Send only the directory to the existing file transport. Filtering is local.
    type Directory = { entries: { path: string; kind: string }[] };
    const request = session.machine.syncMac
      ? invoke<Directory>("lan_phone_call", { request: { op: "mac_files", args: { sessionId: session.id, action: {kind: "list", path: ""} } } })
      : invoke<Directory>("remote_directory", { machineId, path: cwd });
    void request
      .then(({ entries }) => setDirectory({ cwd, paths: entries.filter(e => e.kind === "file").map(e => e.path) }))
      .catch(() => { /* Recent references and the full browser remain available. */ })
      .finally(() => { listing.current = false; });
  }
  const previous = useRef(0);
  const outputs = useSessionOutputs();
  const peers = destinations(session, group, p.groups, p.sessions, id => {
    const found = p.sessions.find(item => sessionKey(item) === id);
    return found ? p.title(found) : id;
  });
  const target = peers.find(d => d.id === draft.target);
  const routed = Boolean(draft.target);
  const text = body(draft);
  const role = group?.members.find(m => m.key === owner)?.role.trim().replace(/\s+/gu, " ");
  const senderLine = "[Tied from " + (role ? role + " " : "") + session.id + " · 任务，无需回复]\n";
  const limit = target?.group ? 1200 : target ? 2400 - [...senderLine].length : 2400;
  const count = [...text].length;
  const fillOnly = draft.refs.some(ref => ref.design) || /^\[(?:Tied|Bridge)\b/i.test(text);
  const locked = busy || loading || files.uploading;
  const canUpload = !routed && !locked && p.enabled && !session.machine.syncMac;
  const over = useSessionFileDrop(root, canUpload && !collapsed, dropId => p.upload({ dropId }));
  const disabled = locked || !!files.error || check || !p.enabled || !text || count > limit || (routed && !target);

  function toggle(value: boolean) {
    collapse(value);
    try { localStorage.setItem(collapsedKey, JSON.stringify(value)); } catch { /* Per mount only. */ }
    if (!value) requestAnimationFrame(() => input.current?.focus());
    else p.back();
  }
  useEffect(() => {
    const focus = () => { if (root.current?.getClientRects().length) toggle(false); };
    window.addEventListener("happiest-focus-composer", focus);
    return () => window.removeEventListener("happiest-focus-composer", focus);
  }, []);
  useEffect(() => {
    if (!menu) return;
    function close(event: Event) { if (!root.current?.contains(event.target as Node)) setMenu(undefined); }
    document.addEventListener("pointerdown", close, true);
    return () => document.removeEventListener("pointerdown", close, true);
  }, [menu]);
  function fail(message: string) { patch(key, { error: message, notice: "" }); }
  function change(value: string) { update(key, { text: value }); previous.current = 0; }
  function add(ref: Reference) {
    try { attach(key, [ref]); input.current?.focus(); } catch (e) { fail(describe(e)); }
  }
  function show(items: Choice[]) {
    if (!items.length) fail(t("当前会话没有可用的条目。", "No available items in this session."));
    else setMenu(items);
  }
  async function diff() {
    setLoading(true);
    try {
      show(await changes(session, async load => {
        setLoading(true);
        try { add(await load()); } catch (e) { fail(describe(e)); } finally { setLoading(false); }
      }));
    } catch (e) { fail(describe(e)); } finally { setLoading(false); }
  }
  function refs(entries: Reference[]): Choice[] {
    return entries.map(ref => ({ label: ref.label, detail: ref.text, action: () => add(ref) }));
  }
  function paths(includeDirectory = false): Choice[] {
    const recent = outputs.filter(item => item.session === owner && item.kind !== "web"
      && item.openedAt >= (session.createdAt ?? 0) * 1000).map(item => item.target);
    const listed = includeDirectory && directory?.cwd === session.cwd ? directory.paths : [];
    return [...new Set([...files.paths, ...recent, ...listed])].map(path => ({ label: path.split("/").pop() || path,
      detail: path, action: () => { attachPaths(session, [path]); input.current?.focus(); } }));
  }
  const memory = () => refs(memories(session, group?.id));
  const experiments = () => refs(reports(session, p.experiments, p.macId));
  const design = () => refs(notes(session));
  function mentions(): Choice[] {
    const members = peers.map(peer => ({ label: "@" + peer.label, detail: peer.detail,
      insert: peer.group ? peer.target : "@" + peer.label + " (" + peer.target + ")" }));
    return routed ? members : [...members, ...memory(), ...experiments(), ...design(), ...paths(true)];
  }
  function commands(): Choice[] {
    return [...templates(), ...custom.map((insert, i) => ({ label: "/template" + (i + 1), insert })),
      ...(!routed ? [{ label: "/memory", detail: "Hindsight", action: () => show(memory()) }] : []),
      ...(p.handoff ? [{ label: "/handoff", detail: t("轮转会话", "Rotate agent"), action: p.handoff }] : []),
      ...(group ? [{ label: "/monitor", detail: t("协作设置", "Collaboration"), action: p.monitor },
        { label: "/workflow", detail: t("打开项目工作流", "Open workflow"), action: p.workflow }] : [])];
  }
  function tools(): Choice[] {
    return [
      ...(canUpload ? [{ label: t("上传文件", "Upload files"), detail: t("也可拖入或粘贴图片", "Drop or paste an image"),
        action: () => androidClient ? picker.current?.click() : p.upload("local") },
      { label: t("会话目录", "Session directory"), action: p.browse }] : []),
      ...(!routed ? [
        { label: t("已打开的文件", "Open & recent files"), action: () => show(paths()) },
        { label: t("引用终端选区", "Quote selection"), action: () => {
          const quote = selection.current || p.selection();
          if (quote) add({ label: t("终端选区", "Selection"), text: quote.replace(/\r\n?/g, "\n").replace(/^/gm, "> ") });
          else fail(t("请先选中终端文字。", "Select terminal text first."));
        } },
        ...(!session.machine.syncMac && session.cwd ? [{ label: "Git Diff", action: diff }] : []),
        { label: t("设计批注", "Design notes"), action: () => show(design()) },
        { label: "Hindsight", action: () => show(memory()) },
        { label: t("实验报告", "Experiment report"), action: () => show(experiments()) },
      ] : []),
      ...(group ? [{ label: t("审批收件箱", "Approval inbox"), action: p.inbox }] : []),
      { label: t("快捷操作", "Quick actions"), detail: "/", action: () => show(commands()) },
      { label: t("编辑模板", "Edit templates"), action: () => setEditing(custom.join("\n")) },
      { label: t("历史记录", "History"), detail: "↑", action: () => show(history.map(item => ({
        label: body(item), detail: item.target ? "Tied" : "CLI", action: () => {
          if (text || routed) { fail(t("请先切回 CLI 并清空当前草稿。", "Select CLI and clear the current draft first.")); return; }
          update(key, item); input.current?.focus();
        },
      }))) },
    ];
  }

  async function send(fill: boolean) {
    if (disabled || read(key).busy || read(key).draft !== draft) return;
    if (invalid.test(text)) return fail(t("请先移除控制字符。", "Remove control characters first."));
    if (routed && fill) return fail(t("仅当前 CLI 支持只填入。请用发送按钮进入 Tied 审批。", "Fill only is available for the current CLI. Use Send to queue a Tied request."));
    if (routed && (!target || !group || draft.refs.length)) return;
    if (!routed && !p.pairedReady) return fail(t("请更新配对 Mac 上的 Happiest。", "Update Happiest on the paired Mac first."));
    patch(key, { busy: true, error: "", notice: "" });
    setMenu(undefined);
    try {
      if (target && group) {
        const reply = await tiedExchange(session.machine, session.machineId, group.id, "compose", {
          sender: session.id, target: target.target, group: target.group, liaison: target.liaison, text,
        });
        if (reply?.status !== "pending" || !reply.id) throw Error(t("缺少入队回执", "Missing inbox receipt"));
        complete(key, draft, t("已进入 Tied 审批队列。", "Queued for Tied approval."));
        p.refresh();
        return;
      }
      const submit = !fill && !fillOnly;
      await track(owner, text, "Composer", () => p.stage(text, submit), submit ? "confirmed" : "filled");
      complete(key, draft, submit ? t("已发往 CLI", "Sent to CLI") : t("已填入 CLI，检查后按回车。", "Filled. Press Enter in the CLI after review."));
      for (const ref of draft.refs) if (ref.design) reviewBatch(owner, "Web", ref.design.page, ref.text, ref.design.items);
    } catch (e) {
      patch(key, { busy: false, error: describe(e), check: routed || e instanceof UncertainDelivery });
    }
  }
  const unavailable = !p.enabled ? t("终端尚未就绪或处于只读、滚动状态", "Terminal connecting, read-only or in scrollback") : "";
  const title = unavailable || (routed ? t("交给 Tied 审批", "Queue for Tied approval") : fillOnly ? t("仅填入 CLI", "Fill CLI only") : t("发送并提交", "Send and submit"));
  const destination = routed ? target?.label ?? t("目标失效", "Unavailable") : "CLI";
  return <div ref={root} className="session-composer" data-over={over} data-collapsed={collapsed}
    onDrop={e => {
      e.preventDefault();
      if (canUpload && e.dataTransfer.files.length) p.upload({ files: Array.from(e.dataTransfer.files), clipboard: false });
    }} onDragOver={e => e.preventDefault()}>
    {collapsed ? <button className="composer-expand" onClick={() => toggle(false)} aria-label={t("展开输入框", "Expand composer")}>
      <SquarePen />{text ? t("草稿", "Draft") : t("输入", "Compose")}</button> : <>
      {menu && <Choices items={menu} index={-1} pick={item => {
        setMenu(undefined);
        if (item.insert) { change(draft.text + item.insert); input.current?.focus(); }
        else item.action?.();
      }} />}
      {editing !== undefined && <div className="composer-templates">
        <textarea aria-label={t("每行一个模板", "One template per line")} placeholder={t("每行一个模板", "One template per line")}
          value={editing} onChange={e => setEditing(e.target.value)} />
        <button onClick={() => setEditing(undefined)}>{t("取消", "Cancel")}</button>
        <button onClick={() => {
          const next = editing.split("\n").map(v => v.trim()).filter(Boolean);
          try { localStorage.setItem(templateKey, JSON.stringify(next)); setCustom(next); setEditing(undefined); }
          catch (e) { fail(describe(e)); }
        }}>{t("保存", "Save")}</button>
      </div>}
      {draft.refs.length > 0 && <div className="composer-refs">{draft.refs.map((ref, i) =>
        <button disabled={busy} key={i} title={ref.text} onClick={() => update(key, { refs: draft.refs.filter(r => r !== ref) })}>
          <span>{ref.label}</span><X /></button>)}</div>}
      {p.split && !routed && <small>{t("当前会话", "Current session")} · {p.title(session)}</small>}
      {target?.group && <BridgeRisk text={text} editing />}
      {routed && <small>{target ? t("经 Tied 审批", "Via Tied approval") + " · " + target.detail : t("收件人已变更，请重新选择。", "Recipient changed. Select again.")}</small>}
      <div className="composer-row">
        <input hidden type="file" multiple ref={picker} onChange={e => {
          const files = Array.from(e.target.files ?? []); e.target.value = "";
          if (files.length && canUpload) p.upload({ files, clipboard: false });
        }} />
        <button aria-label={t("添加上下文", "Add context")} disabled={locked} onPointerDown={() => { selection.current = p.selection(); }}
          onClick={() => setMenu(menu ? undefined : tools())}>{locked ? <LoaderCircle className="spinner" /> : <Plus />}</button>
        {(peers.length > 0 || routed) && <button className="composer-target" disabled={locked} aria-label={t("发送目标", "Recipient")}
          title={destination} onClick={() => setMenu(menu ? undefined : [
            { label: "CLI", detail: p.title(session), action: () => update(key, { target: "" }) },
            ...peers.map(peer => ({ label: (peer.group ? "↗ @" : "@") + peer.label, detail: peer.detail,
              action: () => draft.refs.length ? fail(t("请先移除本会话的引用。", "Remove session references first.")) : update(key, { target: peer.id }) })),
          ])}><span>{destination}</span><ChevronDown /></button>}
        <ComposerEditor input={input} text={draft.text} change={change} locked={busy}
          placeholder={unavailable || (routed ? t("描述任务…", "Describe task…") : t("输入指令，@ 引用，/ 操作", "Message · @ context · / actions"))}
          mentions={mentions} onMention={listFiles} commands={commands} back={p.back} dismiss={() => setMenu(undefined)}
          history={() => { if (!draft.refs.length && !routed && history.length) update(key, history[previous.current++ % history.length]); }}
          paste={files => canUpload ? p.upload({ files, clipboard: true }) : fail(t("当前目标不支持附件。", "Attachments unavailable for this target."))}
          send={fill => void send(fill)} />
        {count > limit * .8 && <small data-error={count > limit}>{count}/{limit}</small>}
        {!routed && !fillOnly && <button aria-label={t("仅填入 CLI", "Fill CLI only")} title={t("仅填入 CLI", "Fill CLI only") + " · ⌘ ↵"}
          disabled={disabled} onClick={() => void send(true)}><ClipboardPaste /></button>}
        <button className="composer-send" title={title} aria-label={title} disabled={disabled} onClick={() => void send(false)}>
          {fillOnly ? <ClipboardPaste /> : <ArrowUp />}</button>
        <button aria-label={t("收起输入框", "Collapse composer")} title={t("收起输入框", "Collapse composer")} onClick={() => toggle(true)}><ChevronDown /></button>
      </div>
      {(error || notice || check) && <div className="composer-status" role="status" data-error={!!error || check}>
        <span>{error || notice} {check && t("请先检查终端或收件箱，避免重复投递。", "Check the terminal or inbox before retrying.")}</span>
        <button onClick={() => patch(key, { error: "", notice: "", check: false })}>{check ? t("已检查", "Checked") : <X />}</button>
      </div>}
    </>}
  </div>;
}
