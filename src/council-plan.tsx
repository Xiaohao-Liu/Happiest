import { useRef, useState } from "react";
import { CalendarPlus, Check, Trash2 } from "lucide-react";
import { uiText as t } from "./ui-language";
import { timeRange, type TodosDocument, type TodosItem } from "./todos-data";
import type { TodosController } from "./todos-controller";
import { councilPlan, councilSourceKey, resolveAction, scheduleAction, type PlanDraft, type TodosDiff } from "./council-todos";
import type { Meeting } from "./council-meetings";
import { Body, short } from "./council-parts";

type Item = TodosItem & { date: string };
const items = (plan?: TodosDocument | null): Item[] =>
  plan ? [plan, ...(plan.plans ?? [])].flatMap((day) => (day.items ?? []).map((item) => ({ ...item, date: day.date }))) : [];
const describe = (row?: Item | null) => (row ? [row.date, row.time, row.title].join(" · ") : t("移除", "Remove"));
function replace(plan: TodosDocument, id: string, item?: Item | null) {
  const copy = structuredClone(plan);
  const days = [copy, ...(copy.plans ?? [])];
  for (const day of days) if (day.items) day.items = day.items.filter((i) => i.id !== id);
  if (item) {
    const { date, ...rest } = item;
    let day = days.find((d) => d.date === date);
    if (!day) (copy.plans ??= []).push((day = { date, items: [] }));
    (day.items ??= []).push(rest);
    day.items.sort((a, b) => a.time.localeCompare(b.time));
  }
  if (copy.plans) copy.plans = copy.plans.filter((d) => d.summary || d.items?.length || d.preface || d.afterword);
  return copy;
}

function EditTime({ row, apply }: { row: Item; apply: (item: Item) => void }) {
  const [date, setDate] = useState(row.date);
  const [time, setTime] = useState(row.time);
  return (
    <div className="cm-edit-time">
      <input type="date" aria-label={row.title + t(" 日期", " date")} value={date} onChange={(e) => setDate(e.target.value)} />
      <input
        aria-label={row.title + t(" 时间", " time")}
        placeholder="09:00-10:00"
        value={time}
        onChange={(e) => setTime(e.target.value)}
      />
      <button
        className="compact"
        disabled={!date || !timeRange(time) || (date === row.date && time === row.time)}
        onClick={() => apply({ ...row, date, time })}
      >
        {row.id ? t("改期", "Reschedule") : t("加入", "Add")}
      </button>
    </div>
  );
}
const changed = (diff: TodosDiff) => diff.added.length + diff.removed.length + diff.rescheduled.length + diff.edited.length;
function ChangeList({ result }: { result: PlanDraft }) {
  const d = result.diff;
  const rows = items(result.content);
  return (
    <section>
      <h3>
        {t("核对日程变更", "Review changes")}
        <small>{changed(d)}</small>
      </h3>
      <div className="cm-list">
        {d.added.map((i) => (
          <div className="cm-row" key={i.id}>
            <b className="good">{t("新增", "Add")}</b>
            {describe(i)}
          </div>
        ))}
        {d.rescheduled.map(({ before, after }) => (
          <div className="cm-row" key={before.id}>
            <b>{t("改期", "Move")}</b>
            {describe(before)} → {describe(after)}
          </div>
        ))}
        {d.edited.map(({ before, after }) => (
          <div className="cm-row" key={before.id}>
            <b>{t("修改", "Edit")}</b>
            {describe(before)} → {describe(after)}
          </div>
        ))}
        {d.removed.map((i) => (
          <div className="cm-row" key={i.id}>
            <b className="bad">{t("移除", "Remove")}</b>
            {describe(i)}
          </div>
        ))}
        {d.conflicts.map(
          (c, i) =>
            c.kind === "overlap" && (
              <div className="cm-row warn" key={i}>
                {t("时间重叠", "Overlap")} · {c.ids.map((id) => describe(rows.find((item) => item.id === id))).join(" / ")}
              </div>
            )
        )}
      </div>
      {!changed(d) && <p>{t("日程已一致，无需写入。", "Plans already match. Nothing to save.")}</p>}
    </section>
  );
}

export function Schedule({
  m,
  todo,
  back,
  pending,
  disabled,
  verify,
}: {
  verify: () => Promise<Meeting>;
  m: Meeting;
  todo: TodosController;
  back: () => void;
  pending: (busy: boolean) => void;
  disabled: boolean;
}) {
  const [writer] = useState(() => ({
    writerKey: todo.settings.writer,
    machineId: todo.writer?.machineId || "",
    throughMac: !!todo.shared,
  }));
  const [base, rebase] = useState(todo.snapshot);
  const [draft, setDraft] = useState(base?.content);
  const [review, show] = useState<PlanDraft>();
  const [merge, setMerge] = useState<PlanDraft>();
  const [choices, choose] = useState<Record<string, boolean>>({});
  const [error, fail] = useState("");
  const [saved, finish] = useState(false);
  const lock = useRef(false);
  const reason = !todo.settings.enabled
    ? t("请先启用 Todos。", "Enable Todos first.")
    : writer.writerKey !== todo.settings.writer || writer.machineId !== (todo.writer?.machineId || "")
    ? t("写入会话已改变，请重新打开草稿。", "Writer changed. Reopen the draft.")
    : todo.updateReason || (!base?.revision ? t("等待读取日程，稍后重新打开。", "Waiting for a plan snapshot. Reopen shortly.") : "");
  const rows = items(draft);
  const missing = m.todos.filter((d) => !rows.some((r) => r.source && councilSourceKey(r.source) === councilSourceKey(d.source)));
  async function run(op: "preview" | "merge" | "save") {
    if (disabled || lock.current || reason || !base?.revision || !draft) return;
    const request = { base: base.revision, proposed: draft };
    lock.current = true;
    pending(true);
    fail("");
    try {
      if (op === "save") {
        const latest = await verify();
        if (m.todos.some((row) => !resolveAction(row.source, latest)))
          throw Error(t("原会议授权已改变，请重新查看行动。", "Meeting access changed. Recheck the actions."));
      }
      const result = await councilPlan(
        writer,
        op === "merge" && base.content
          ? { ...request, op, original: base.content }
          : op === "save"
          ? { ...request, op, confirmed: true }
          : { ...request, op: "preview" }
      );
      if (op === "merge") {
        setMerge(result);
        choose({});
      } else if (op === "save" && !result.stale) finish(true);
      else show(result);
    } catch (cause) {
      fail((op === "save" ? t("未确认保存，请重新核对。", "Save unconfirmed. Review again. ") : "") + String(cause));
      if (op === "save") show(undefined);
    } finally {
      lock.current = false;
      pending(false);
    }
  }
  if (saved)
    return (
      <Body footer={<button onClick={back}>{t("返回行动", "Back to actions")}</button>}>
        <div className="cm-note good" role="status">
          <Check />
          {t("日程已保存。行动验收状态不变。", "Plan saved. Action acceptance is unchanged.")}
        </div>
      </Body>
    );
  const conflicts = merge?.diff.conflicts.filter((c) => c.kind !== "overlap") ?? [];
  const reset = conflicts.some((c) => c.kind !== "item");
  function resolve() {
    if (!merge || !base) return;
    let next = merge.content;
    for (const c of conflicts) if (c.id && choices[c.id]) next = replace(next, c.id, c.proposed as Item | null);
    rebase({ ...base, revision: merge.revision, content: merge.current ?? null });
    setDraft(reset ? merge.current : next);
    show(undefined);
    setMerge(undefined);
  }
  return (
    <Body
      footer={
        <>
          <small className="cm-todos-note">
            {t("勾选个人时间块不等于项目验收", "Checking off a time block does not approve project work.")}
          </small>
          <button disabled={lock.current} onClick={back}>
            {t("取消", "Cancel")}
          </button>
          {merge ? (
            <button
              className="primary"
              disabled={!reset && conflicts.some((c) => !c.id || choices[c.id] === undefined)}
              onClick={resolve}
            >
              {reset ? t("以最新计划重排", "Restart with latest") : t("合并后再核对", "Merge for review")}
            </button>
          ) : review?.stale ? (
            <button className="primary" disabled={disabled || !!reason || !base?.content} onClick={() => void run("merge")}>
              {t("获取最新并合并", "Merge latest")}
            </button>
          ) : review ? (
            <>
              <button onClick={() => show(undefined)}>{t("继续编辑", "Edit")}</button>
              <button
                className="primary"
                disabled={disabled || !!reason || !!review.diff.conflicts.length || !changed(review.diff)}
                onClick={() => void run("save")}
              >
                {t("确认保存", "Confirm save")}
              </button>
            </>
          ) : (
            <button className="primary" disabled={disabled || !!reason || !draft} onClick={() => void run("preview")}>
              {t("预览变更", "Preview changes")}
            </button>
          )}
        </>
      }
    >
      <small>
        {todo.writer?.title || "Todos"} · {short(base?.revision)}　{m.topic} · V{m.version}
      </small>
      {reason && <div className="cm-note warn">{reason}</div>}
      {error && (
        <div className="cm-note bad" role="alert">
          {error}
        </div>
      )}
      {merge ? (
        <>
          <p>
            {t("保留最新日程中未冲突的调整。合并后仍需预览确认。", "Keep non-conflicting changes. Review the merge before saving.")}
          </p>
          {reset && (
            <p className="warn">
              {t("日历或日期说明已变化，请按最新日期重排。", "Calendar or day text changed. Restart from the new plan.")}
            </p>
          )}
          {conflicts.map(
            (c) =>
              c.kind === "item" &&
              c.id && (
                <section key={c.id}>
                  <h3>
                    {t("同一条日程发生冲突", "Conflicting changes")} · {c.id}
                  </h3>
                  {[false, true].map((useDraft) => (
                    <label key={String(useDraft)} className="cm-check cm-row">
                      <input
                        type="radio"
                        name={c.id}
                        checked={choices[c.id!] === useDraft}
                        onChange={() => choose({ ...choices, [c.id!]: useDraft })}
                      />
                      {useDraft ? t("草稿", "Draft") : t("当前", "Current")} · {describe((useDraft ? c.proposed : c.current) as Item)}
                    </label>
                  ))}
                </section>
              )
          )}
          <ChangeList result={merge} />
        </>
      ) : review?.stale ? (
        <div className="cm-note warn">
          {t("日程版本已改变，未保存。", "Plan changed. Nothing saved.")} {short(base?.revision)} → {short(review.revision)}
          {!base?.content && t(" 请重新打开最新日程。", " Reopen the latest plan.")}
        </div>
      ) : review ? (
        <ChangeList result={review} />
      ) : (
        <>
          <section>
            <h3>
              <CalendarPlus />
              {t("待安排的个人行动", "Personal actions to schedule")}
            </h3>
            {missing.map((d) => (
              <div className="cm-slot" key={councilSourceKey(d.source)}>
                <b>{d.name}</b> · {d.action.text}
                <EditTime
                  row={{ id: "", title: d.action.text, date: todo.today, time: "" }}
                  apply={({ date, time }) => {
                    if (!base?.revision) return;
                    const added = scheduleAction({ ...base, content: draft ?? null }, d, date, time, crypto.randomUUID());
                    setDraft(added);
                  }}
                />
              </div>
            ))}
            {!missing.length && <small>{t("本次个人行动已在计划中。", "All personal actions are scheduled.")}</small>}
          </section>
          <section>
            <h3>
              {t("计划草稿", "Draft timeline")}
              <small>{t("只调整日程，不改原任务", "Schedule only. Tasks stay unchanged.")}</small>
            </h3>
            {rows.map((row) => (
              <details className="cm-slot" key={row.id + row.time + row.date}>
                <summary>
                  {describe(row)}{" "}
                  {row.source && (
                    <small>
                      {" "}
                      · {short(row.source.meeting)} V{row.source.version} · {short(row.source.group)}{row.source.roomId && " / " + short(row.source.roomId)}
                    </small>
                  )}
                </summary>
                <EditTime row={row} apply={(item) => setDraft(replace(draft!, row.id, item))} />
                <button className="text-button danger-text" onClick={() => setDraft(replace(draft!, row.id))}>
                  <Trash2 />
                  {t("从草稿移除", "Remove from draft")}
                </button>
              </details>
            ))}
          </section>
        </>
      )}
    </Body>
  );
}
