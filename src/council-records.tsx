import { useEffect, useRef, useState } from "react";
import { Archive, ArrowLeft, ChevronRight, RefreshCw, X } from "lucide-react";
import { getActivity } from "./activity-state";
import { councilCall, type CouncilEndpoint, type Meeting, type MeetingRow, type MeetingSource } from "./council-meetings";
import { resolveAction } from "./council-todos";
import { topology } from "./council";
import type { OverviewSource } from "./overview-data";
import type { TodosController } from "./todos-controller";
import { Dialog } from "./dialog";
import { Body, stamp, stateName } from "./council-parts";
import { roundTag } from "./council-source";
import { ReceiptList } from "./council-actions";
import { targetCouncilInbox, targetCouncilTask } from "./council-task-target";
import { Schedule } from "./council-plan";
import { uiText as t } from "./ui-language";
import "./council-meeting.css";

/** Lead meetings held with the old invitation flow, kept read-only. A new meeting is the coordinator's own room.
 * What still works: the decision as it was accepted, action receipts with a single retry, the Todos draft and the way
 * back from a Todos item to the action it came from. Nothing here invites, collects input or decides. */
export type RecordsOptions = OverviewSource & {
  active: boolean;
  group?: (id: string, tab: "external" | "inbox") => void;
  todo: TodosController;
  openRoom?: (id: string, roomId?: string) => void;
  endpointOf: (group: OverviewSource["ties"][number]) => Omit<CouncilEndpoint, "group"> | undefined;
};
type Route = { id?: string; ref?: MeetingSource };
type View = "decision" | "actions" | "plan";
const unfinished = (m: MeetingRow) => ["preview", "collecting", "returned", "decision"].includes(m.state);

export function useCouncilRecords(options: RecordsOptions) {
  const [route, go] = useState<Route>();
  const [data, set] = useState<{ key: string; rows: MeetingRow[]; error?: string }>();
  const host = options.ties.some(g => g.council?.scope)
    ? topology(options.ties, g => options.assignments?.[g.members[0]?.key]?.space).coordinatorGroup : undefined;
  const group = host && options.ties.find(g => g.id === host.id);
  const resolved = group && options.endpointOf(group);
  const endpoint = resolved && host ? { ...resolved, group: host.id, throughMac: !!options.todo.shared || resolved.throughMac } : undefined;
  const key = JSON.stringify([endpoint?.group, endpoint?.machineId, endpoint?.throughMac]);
  const current = useRef(endpoint);
  current.current = endpoint;
  const rows = data?.key === key ? data.rows : [];
  // The records change only through a retry or a late receipt, so they are read once and again when opened.
  async function refresh() {
    const at = current.current;
    if (!at) return;
    try {
      const result = await councilCall(at, { op: "list" });
      // A helper without the council module answers without a list; that means no records, not a broken overview.
      if (getActivity() === "foreground") set({ key, rows: Array.isArray(result?.meetings) ? result.meetings : [] });
    } catch (cause) {
      set(old => ({ key, rows: old?.key === key ? old.rows : [], error: String(cause) }));
    }
  }
  useEffect(() => {
    if (endpoint && (options.active || route)) void refresh();
  }, [key, options.active]);
  const close = () => go(undefined);
  const open = () => { go({}); void refresh(); };
  const source = (ref: MeetingSource) => go({ id: ref.meeting, ref });
  const panel = route && (endpoint
    ? <RecordsDialog key={key} {...{ endpoint, route, rows, go, close, refresh, options }} error={data?.key === key ? data.error : undefined} />
    : <Dialog title={t("旧会议记录", "Past meetings")} busy={false} close={close}>
      <div className="cm-body">{t("请检查协调组所在机器的连接。", "Check the connection to the coordinator's machine.")}</div>
    </Dialog>);
  return { panel, count: rows.length, open, source, refresh };
}

function RecordsDialog({ endpoint, route, rows, go, close, refresh, options, error: listError }: {
  endpoint: CouncilEndpoint; route: Route; rows: MeetingRow[]; go: (route: Route) => void; close: () => void;
  refresh: () => Promise<void>; options: RecordsOptions; error?: string;
}) {
  const [record, set] = useState<Meeting>();
  const [view, select] = useState<View>("actions");
  const [busy, pending] = useState(false);
  const [error, fail] = useState("");
  const lock = useRef(false);
  // The title takes focus first, so no button opens with a focus ring.
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus({ preventScroll: true }), []);
  const m = record?.id === route.id ? record : undefined;
  const traceError = t("原行动或轮次不可用，日程已保留。", "The original action or round is unavailable. Your plan is unchanged.");
  async function request(run: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    pending(true);
    fail("");
    try { await run(); } catch (cause) { fail(String(cause)); void refresh(); } finally { lock.current = false; pending(false); }
  }
  const apply = (next: Meeting) => { set(next); select(next.deliveries.length ? "actions" : "decision"); };
  const read = () => route.id && void request(async () => {
    const result = await councilCall(endpoint, { op: "show", id: route.id! });
    if (route.ref && !resolveAction(route.ref, result)) { set(undefined); fail(traceError); return; }
    apply(result);
  });
  useEffect(() => { if (route.id && !m) read(); }, [route.id]);
  const retry = (group: string, action: string) => m && void request(async () => {
    apply(await councilCall(endpoint, { id: m.id, rev: m.rev, version: m.version, op: "retry_action", group, action }));
    void refresh();
  });
  const trace = (ref: MeetingSource) => void request(async () => {
    const latest = await councilCall(endpoint, { op: "show", id: ref.meeting });
    const original = resolveAction(ref, latest);
    if (!original || (original.roomId ? !options.openRoom : !options.group)) { fail(traceError); return; }
    if (original.roomId) {
      targetCouncilTask(ref);
      close();
      options.openRoom!(original.group, original.roomId);
    } else {
      const item = latest.deliveries.find(d => d.source.group === original.group && d.source.action === ref.action);
      if (!item || item.status === "pending") { fail(t("行动尚未确认送达。", "Delivery has not been confirmed.")); return; }
      targetCouncilInbox(item);
      close();
      options.group!(original.group, "inbox");
    }
  });
  const home = () => { set(undefined); fail(""); go({}); void refresh(); };
  const back = view === "plan" && m ? () => select("actions") : route.ref ? undefined : route.id ? home : undefined;
  const heading = !route.id ? t("旧会议记录", "Past meetings") : view === "plan" ? t("Todos 草稿", "Todos draft") : m?.topic ?? t("旧会议", "Past meeting");
  const props = m && { meeting: m, disabled: busy || m.state !== "accepted", act: () => {} };
  const main = !route.id ? <Body>
    {listError && <p className="bad">{listError}</p>}
    {!rows.length && <p>{t("没有旧会议记录。", "No past meetings.")}</p>}
    {rows.map(r => <button key={r.id} className="cm-open" onClick={() => go({ id: r.id })}>
      <div className="cm-grow">{r.topic}<p>{stamp(r.updatedAt)} · {Object.keys(r.projects).join(" · ")}</p></div>
      <span>{unfinished(r) ? t("未完成 · 已停用", "Unfinished · stopped") : stateName(r.state)}</span><ChevronRight />
    </button>)}
  </Body> : !m || !props ? <Body>{busy ? t("正在读取会议…", "Loading meeting…") : t("无法查看会议。", "Meeting unavailable.")}</Body>
    : view === "plan" ? <Schedule m={m} todo={options.todo} verify={async () => councilCall(endpoint, { op: "show", id: m.id })}
      back={() => select("actions")} pending={pending} disabled={props.disabled} />
    : view === "actions" ? <ReceiptList {...props} act={op => op.op === "retry_action" && retry(op.group, op.action)} plan={() => select("plan")} source={trace} />
    : <Record m={m} />;
  return <Dialog headerless title={heading} busy={busy} close={close} back={back}>
    <div className="cm-shell cm-records" aria-busy={busy}>
      <div className="cm-top">
        <header>
          {back ? <button className="icon-button" disabled={busy} onClick={back} aria-label={t("返回", "Back")}><ArrowLeft /></button> : <Archive />}
          <div className="cm-grow">
            <h2 ref={title} tabIndex={-1}>{heading}<span className="cm-state">{t("旧流程 · 只读", "Old flow · read-only")}</span></h2>
            {m && <small title={m.id}>{[roundTag(m.id), m.version ? "V" + m.version : "", m.createdAt && stamp(m.createdAt), stateName(m.state)].filter(Boolean).join(" · ")}</small>}
          </div>
          <button className="icon-button" title={t("重新载入", "Reload")} disabled={busy} onClick={() => route.id ? read() : void refresh()}><RefreshCw /></button>
          <button className="icon-button" aria-label={t("关闭", "Close")} disabled={busy} onClick={close}><X /></button>
        </header>
        {m && view !== "plan" && <nav aria-label={t("记录", "Record")}>
          <button type="button" aria-pressed={view === "decision"} onClick={() => select("decision")}>{t("决策卡", "Decision")}</button>
          <button type="button" aria-pressed={view === "actions"} onClick={() => select("actions")}>{t("行动回执", "Receipts")}<small>{m.deliveries.length}</small></button>
        </nav>}
        <p className="cm-records-note">{t("邀请流程已停用。新的负责人会议在协调组的 Room 里进行；这里只能查看、重试失败的行动和确认 Todos 草稿。",
          "The invitation flow has been retired. New lead meetings run in the coordinator's room; here you can only view, retry failed actions and review the Todos draft.")}</p>
        {busy && <p role="status">{t("正在处理…", "Working…")}</p>}
        {error && <p className="bad" role="alert">{error}</p>}
        {route.ref && m && <p>{t("日程来源", "Plan source")} · {m.deliveries.find(d => d.source.group === route.ref!.group)?.name} ·{" "}
          {route.ref.roomId ? roundTag(route.ref.roomId) + " · " + route.ref.task : t("组收件箱决议", "Group inbox decision")} · {route.ref.action}</p>}
      </div>
      <div className="cm-page" inert={busy}>{main}</div>
    </div>
  </Dialog>;
}

/** The decision as it stood, without any control. */
function Record({ m }: { m: Meeting }) {
  const card = m.card;
  return <Body>
    <div className="cm-topic">{m.topic} · {m.hours} h</div>
    {unfinished(m) && <div className="cm-note warn">{t("这场会议在旧流程停用时还没有结束，不会再继续。需要时在负责人会议 Room 里重新提出。",
      "This meeting had not finished when the old flow was retired and will not continue. Raise it again in the lead meeting room if needed.")}</div>}
    {card ? <>
      <div><strong>{t("建议", "Proposal")}</strong> {card.recommendation}</div>
      <div><strong>{t("备选", "Alternative")}</strong> {card.alternative}</div>
      <div><strong>{t("取舍", "Trade-off")}</strong> {card.tradeoff}</div>
      {card.assumptions.length > 0 && <div><strong>{t("假设", "Assumptions")}</strong><ul>{card.assumptions.map((item, i) => <li key={i}>{item}</li>)}</ul></div>}
      <div className="cm-list">
        {Object.entries(card.allocations).map(([name, line]) => <div className="cm-row" key={name}>
          <div className="cm-grow"><b>{name}</b> · {line.representative} · {line.hours} h
            <p>{line.reason}</p>
            {line.actions.length > 0 && <ul>{line.actions.map(action => <li key={action.id}>{action.text}{action.personal && <small> · Todos</small>}</li>)}</ul>}
          </div>
        </div>)}
      </div>
      <small>{t("决议有效期至", "Decision expires")} {stamp(m.expires)}</small>
    </> : <p>{t("这场会议没有形成决策卡。", "This meeting produced no decision card.")}</p>}
  </Body>;
}
