import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, ChevronRight, Plus, RefreshCw, UsersRound, X } from "lucide-react";
import { getActivity, pollWhileVisible } from "./activity-state";
import {
  councilCall,
  type CouncilEndpoint,
  type Meeting,
  type MeetingInput,
  type MeetingRow,
  type MeetingSource,
  type Operation,
  type Proposal,
} from "./council-meetings";
import { resolveAction } from "./council-todos";
import { councilName, topology } from "./council";
import { roomsData, type OrgModel } from "./rooms-data";
import type { OverviewSource } from "./overview-data";
import type { TodosController } from "./todos-controller";
import type { Decision } from "./decisions";
import { Dialog } from "./dialog";
import { SelectField } from "./select-field";
import { Body, Limits, stamp, stateName, type Selection } from "./council-parts";
import { roundTag } from "./council-source";
import { Compose, InvitePreview } from "./council-invite";
import { DecisionCard } from "./council-decision";
import { Participants } from "./council-participants";
import { ReceiptList } from "./council-actions";
import { CouncilSteps } from "./council-steps";
import { targetCouncilInbox, targetCouncilTask } from "./council-task-target";
import { Schedule } from "./council-plan";
import { uiText as t } from "./ui-language";
import "./council-meeting.css";

export type CouncilOptions = OverviewSource & {
  active: boolean;
  group?: (id: string, tab: "external" | "inbox") => void;
  todo: TodosController;
  openRoom?: (id: string, roomId?: string) => void;
  endpointOf: (group: OverviewSource["ties"][number]) => Omit<CouncilEndpoint, "group"> | undefined;
};
type Route = { host: string; id?: string; selected?: Selection[]; ref?: MeetingSource };
const live = (m: MeetingRow) => ["preview", "collecting", "returned", "decision"].includes(m.state);
const compare = <T,>(a: T, b: T) => (JSON.stringify(a) === JSON.stringify(b) ? a : b);

export function useCouncil(options: CouncilOptions) {
  const [route, go] = useState<Route>();
  const [data, set] = useState<{ key: string; rows: MeetingRow[]; error?: string }>();
  const configured = options.ties.some((g) => g.council?.scope);
  // A closed dialog needs only the host. Do not build the whole org chart on
  // every terminal/overview render just to display the meeting button.
  const model = route ? roomsData(options, Math.floor(Date.now() / 1000), { state: "all" }) : undefined;
  const host =
    model?.coordinator ??
    (configured && options.active && !route
      ? topology(options.ties, (g) => options.assignments?.[g.members[0]?.key]?.space).coordinatorGroup
      : undefined);
  const group = host && options.ties.find((g) => g.id === host.id);
  const resolved = group && options.endpointOf(group);
  const endpoint =
    resolved && host ? { ...resolved, group: host.id, throughMac: !!options.todo.shared || resolved.throughMac } : undefined;
  const key = JSON.stringify([endpoint?.group, endpoint?.machineId, endpoint?.throughMac]);
  const current = useRef(endpoint);
  current.current = endpoint;
  const generation = useRef(0);
  const list = data?.key === key ? data : undefined;
  const rows = list?.rows ?? [];
  const enabled = !!endpoint && (options.active || !!route);
  const loading = useRef(false);
  async function refresh() {
    if (!current.current || !enabled || loading.current) return;
    const ticket = ++generation.current;
    loading.current = true;
    try {
      const { meetings } = await councilCall(current.current, { op: "list" });
      if (ticket === generation.current && getActivity() === "foreground") set((old) => compare(old, { key, rows: meetings }));
    } catch (cause) {
      if (ticket === generation.current && getActivity() === "foreground")
        set((old) => compare(old, { key, rows: old?.key === key ? old.rows : [], error: String(cause) }));
    } finally {
      if (ticket === generation.current) loading.current = false;
    }
  }
  useEffect(() => {
    if (!enabled) return;
    const stop = pollWhileVisible(() => {
      if (getActivity() === "foreground") void refresh();
    }, 10000);
    return () => {
      stop();
      generation.current++;
      loading.current = false;
    };
  }, [enabled, key]);
  const meetings = rows.filter(live);
  function start(selected: Selection[]) {
    go({ host: host?.id || "", selected });
  }
  function open(id: string) {
    go({ host: host?.id || "", id });
  }
  function source(ref: MeetingSource) {
    go({ host: ref.host, id: ref.meeting, ref });
  }
  const title = t("负责人会议", "Council meetings");
  const button = host && (
    <button className="icon-button" title={list?.error || title} aria-label={title} onClick={() => go({ host: host.id })}>
      <UsersRound />
    </button>
  );
  const decisions: Decision[] = meetings
    .filter((m) => m.state === "preview" || m.state === "decision")
    .map((m) => {
      const token = "council:" + m.id + ":" + m.version;
      return {
        key: token,
        token,
        name: title + " · " + (group ? councilName(group) : "") + (m.version ? " · V" + m.version : ""),
        label: stateName(m.state),
        text: m.topic,
        click: () => open(m.id),
        inline: (
          <button className="compact" onClick={() => open(m.id)}>
            {stateName(m.state)} · {m.hours} h<ArrowUpRight />
          </button>
        ),
      };
    });
  const close = () => go(undefined);
  const panel =
    route &&
    (endpoint && model && host?.id === route.host ? (
      <CouncilDialog
        key={key}
        {...{ endpoint, model, route, rows, go, close, refresh }}
        todo={options.todo}
        listError={list?.error}
        loading={!list}
        openRoom={options.openRoom}
        options={options}
        appoint={id => options.group?.(id,"external")}
      />
    ) : (
      <Dialog title={title} busy={false} close={close}>
        <div className="cm-body">
          {t(
            "请在 Tied 设置中指定一个全局协调组，并检查机器连接。",
            "Select one global coordinator in Tied settings and check the machine connection."
          )}
        </div>
      </Dialog>
    ));
  return { button, panel, start, open, meetings, source, decisions, refresh };
}

type View = "discussion" | "decision" | "actions" | "plan";
type Props = {
  endpoint: CouncilEndpoint;
  model: OrgModel;
  route: Route;
  rows: MeetingRow[];
  todo: TodosController;
  openRoom?: CouncilOptions["openRoom"];
  options: CouncilOptions;
  appoint: (id:string) => void;
  listError?: string;
  loading: boolean;
  close: () => void;
  go: (r: Route) => void;
  refresh: () => Promise<void>;
};
function CouncilDialog({ options, endpoint, model, route, rows, todo, openRoom, appoint, listError, loading, close, go, refresh }: Props) {
  const [record, set] = useState<Meeting>();
  // Reading the evidence tab should not discard uncommitted allocations.
  // Consent flags stay local to the decision card and must be checked again.
  const [changes, edit] = useState<Proposal>();
  const [view, select] = useState<View>("discussion");
  const [busy, pending] = useState(false);
  const [stale, freeze] = useState(false);
  const [error, fail] = useState("");
  const lock = useRef(false);
  const host = model.coordinator!;
  const m = record?.id === route.id ? record : undefined;
  const latest = rows.find((r) => r.id === route.id);
  const size = Math.max(latest?.version || 0, m?.version || 0);
  const owner = host.members.find((a) => a.id === m?.owner)?.role;
  const traceError = t("原行动或轮次不可用，日程已保留。", "The original action or round is unavailable. Your plan is unchanged.");
  const scroll = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    titleRef.current?.focus({ preventScroll: true });
  }, []);
  const focusKey = [route.id, m?.version, view, !!route.selected].join(":");
  useEffect(() => {
    scroll.current?.querySelector(".cm-body")?.scrollTo(0, 0);
  }, [focusKey]);
  function apply(next: Meeting, tab?: View) {
    set(next);
    edit(undefined);
    freeze(false);
    select(tab ?? (next.state === "accepted" ? "actions" : next.card ? "decision" : "discussion"));
  }
  async function request(run: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    pending(true);
    fail("");
    try {
      await run();
    } catch (cause) {
      fail(String(cause));
      void refresh();
    } finally {
      lock.current = false;
      pending(false);
    }
  }
  function read(cardVersion?: number, tab?: View) {
    const id = route.id;
    if (!id) {
      void refresh();
      return;
    }
    void request(async () => {
      const result = await councilCall(endpoint, { op: "show", id, cardVersion });
      if (route.ref && !resolveAction(route.ref, result)) {
        set(undefined);
        fail(traceError);
        return;
      }
      apply(result, tab);
    });
  }
  useEffect(() => {
    if (route.id && !m) read();
  }, [route.id]);
  useEffect(() => {
    if (!m || busy || error || m.readOnly || !latest || latest.rev <= m.rev || stale) return;
    // Do not silently replace a reviewed snapshot or a local draft.
    if (view === "plan") return;
    if (m.state === "preview" || !!changes || (view === "decision" && live(m))) freeze(true);
    else read(undefined, latest.state === m.state ? view : undefined);
  }, [latest?.rev, m?.rev, view, busy, stale]);
  const home = () => {
    set(undefined);
    fail("");
    freeze(false);
    go({ host: host.id });
    void refresh();
  };
  const back = view === "plan" && m ? () => select("actions") : route.ref ? close : route.id || route.selected ? home : undefined;
  const change = (action: Operation | ({ op: "start" } & MeetingInput)) =>
    void request(async () => {
      const next = await councilCall(
        endpoint,
        action.op === "start" ? action : { id: m!.id, rev: m!.rev, version: m!.version, ...action }
      );
      if (next.state === "cancelled") home();
      else {
        go({ host: host.id, id: next.id });
        apply(next);
        void refresh();
      }
    });
  const source = (ref: MeetingSource) =>
    void request(async () => {
      const current = await councilCall(endpoint, { op: "show", id: ref.meeting });
      const original = resolveAction(ref, current);
      if (!original || (original.roomId ? !openRoom : !options.group)) {
        fail(traceError);
        return;
      }
      if (original.roomId) {
        targetCouncilTask(ref);
        close();
        openRoom!(original.group, original.roomId);
      } else {
        const item = current.deliveries.find(d => d.source.group === original.group && d.source.action === ref.action);
        if (!item || item.status === "pending") return fail(t("行动尚未确认送达。","Delivery has not been confirmed."));
        targetCouncilInbox(item);
        close();
        options.group!(original.group, "inbox");
      }
    });
  const preview = m?.state === "preview";
  const missing = Object.entries(m?.projects ?? {}).filter(([,p])=>p.needsLiaison);
  const props = m && { meeting: m, disabled: busy || stale || !!m.readOnly || !host.liaison, model, act: change };
  const heading = route.selected
    ? t("发起负责人会议", "New council meeting")
    : preview
    ? t("邀请预览", "Review invitation")
    : !route.id
    ? t("负责人会议", "Council meetings")
    : view === "plan"
    ? t("Todos 草稿", "Todos draft")
    : view === "decision"
    ? t("决策卡", "Decision")
    : view === "actions"
    ? t("行动回执", "Action receipts")
    : t("会议详情", "Meeting details");
  const main =
    m && props ? (
      preview ? (
        <InvitePreview {...props} key={m.rev} />
      ) : view === "decision" && m.card ? (
        <DecisionCard {...props} changes={changes} update={edit} key={m.rev + ":" + m.version} />
      ) : view === "plan" ? (
        <Schedule
          m={m}
          todo={todo}
          verify={async () => councilCall(endpoint, { op: "show", id: m.id })}
          back={() => select("actions")}
          pending={pending}
          disabled={props.disabled}
        />
      ) : view === "actions" ? (
        <ReceiptList {...props} plan={() => select("plan")} source={source} />
      ) : (
        <Body>
          <div className="cm-topic">
            {m.topic} · {m.hours} h
          </div>
          <Limits m={m} />
          {m.stop && (
            <div className="cm-note warn">
              {
                {
                  budget: t("已用完联系预算", "Contact budget exhausted"),
                  deadline: t("讨论已截止", "Discussion closed"),
                  expired: t("会议已到期", "Meeting expired"),
                }[m.stop]
              }
            </div>
          )}
          <Participants m={m} model={model} />
          <small>
            {t("决议有效期至", "Decision expires")} {stamp(m.expires)}
          </small>
        </Body>
      )
    ) : route.selected && host.liaison ? (
      <Compose source={options} appoint={appoint} model={model} selected={route.selected} create={(input) => change({ op: "start", ...input })} busy={busy} back={home} />
    ) : route.id ? (
      <Body>{busy ? t("正在读取会议…", "Loading meeting…") : t("无法查看会议。", "Meeting unavailable.")}</Body>
    ) : (
      <Body
        footer={
          <button className="primary" disabled={!host.liaison} onClick={() => go({ host: host.id, selected: [] })}>
            <Plus />
            {t("发起负责人会议", "New meeting")}
          </button>
        }
      >
        {listError && <p className="bad">{listError}</p>}
        {!rows.length && <p>{loading ? t("正在读取会议…", "Loading meetings…") : t("尚未发起会议。", "No meetings yet.")}</p>}
        {rows.map((r) => (
          <button key={r.id} className="cm-open" onClick={() => go({ host: host.id, id: r.id })}>
            <div className="cm-grow">
              {r.topic}
              <p>
                {stamp(r.updatedAt)} · {Object.keys(r.projects).join(" · ")}
              </p>
            </div>
            <span className={live(r) ? "warn" : ""}>{stateName(r.state)}</span>
            <ChevronRight />
          </button>
        ))}
      </Body>
    );
  return (
    <Dialog headerless title={heading} busy={busy} elementRef={scroll} close={close} back={back}>
      <div className="cm-shell" data-decision={!!m && view === "decision"} aria-busy={busy}>
        <div className="cm-top">
          <header>
            {back ? (
              <button className="icon-button" disabled={busy} onClick={back} aria-label={t("返回", "Back")}>
                <ArrowLeft />
              </button>
            ) : (
              <UsersRound />
            )}
            <div className="cm-grow">
              <h2 ref={titleRef} tabIndex={-1}>
                {heading}
                {m && (
                  <span className="cm-state">
                    {m.readOnly ? t("旧版 · 只读", "Past · read-only") : preview ? t("待确认邀请", "Pending") : stateName(m.state)}
                  </span>
                )}
              </h2>
              <small title={m?.id}>
                {["@" + host.name, owner || (!m && host.liaisonRole), m && roundTag(m.id), m?.version ? "V" + m.version : "", m && stamp(m.expires) + t(" 到期", " expiry")].filter(Boolean).join(" · ")}
              </small>
            </div>
            {m && size > 1 && view !== "plan" && <SelectField
              label={t("版本", "Version")} disabled={busy} value={m.version}
              options={Array.from({ length: size }, (_, i) => ({ value: size - i, label: "V" + (size - i) }))}
              onChange={(v) => read(+v, "decision")} />}
            {!!route.id && view !== "plan" && !busy && (
              <button className="icon-button" title={t("重新载入", "Reload")} onClick={() => read()}>
                <RefreshCw />
              </button>
            )}
            {!route.id && !route.selected && (
              <button className="icon-button" title={t("刷新", "Refresh")} onClick={() => void refresh()}>
                <RefreshCw />
              </button>
            )}
            <button className="icon-button" aria-label={t("关闭", "Close")} disabled={busy} onClick={close}>
              <X />
            </button>
          </header>
          {(m || route.selected) && <CouncilSteps meeting={m} page={view} change={select}
            disabled={busy || stale || !host.liaison} />}
          {!host.liaison && <p className="warn" role="status">
            {t("协调组没有对接人。","The coordinator has no liaison. ")}
            <button type="button" className="text-button" onClick={()=>appoint(host.id)}>{t("设置对接人后可主持会议","Set a liaison to host meetings")}</button>
          </p>}
          {!!missing.length && <p className="warn" role="status">
            {t("需要设置对接人","Liaison required")} · {missing.map(([name])=>name).join("、")}{t("。原邀请已停用，请核对已送达的行动，设置后重新邀请。", ". Review delivered actions and send a new invitation after setup.")}
          </p>}
          {busy && <p role="status">{t("正在处理…", "Working…")}</p>}
          {stale && (
            <p className="warn" role="alert">
              {t("会议已更新。重新载入将替换未保存的修改。", "Meeting changed. Reloading replaces unsaved edits.")}
              <button className="compact" onClick={() => read()}>
                {t("重新载入", "Reload")}
              </button>
            </p>
          )}
          {error && (
            <p className="bad" role="alert">
              {error}
            </p>
          )}
          {route.ref && m && (
            <p>
              {t("日程来源", "Plan source")} · {m.deliveries.find((d) => d.source.group === route.ref!.group)?.name} ·{" "}
              {route.ref.roomId ? roundTag(route.ref.roomId) + " · " + route.ref.task : t("组收件箱决议", "Group inbox decision")} · {route.ref.action}
            </p>
          )}
        </div>
        <div className="cm-page" inert={busy}>
          {main}
        </div>
      </div>
    </Dialog>
  );
}
