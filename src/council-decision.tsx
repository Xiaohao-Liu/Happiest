import { useId, useState } from "react";
import { Check, Minus, Plus, Pencil, TriangleAlert } from "lucide-react";
import { uiText as t } from "./ui-language";
import { meetingRisks, type Decision, type Proposal } from "./council-meetings";
import { Body, RiskCheck, Scope, type MeetingProps } from "./council-parts";
import { participantState, participantTone } from "./council-participants";

function draftOf(card: Decision): Proposal {
  const { recommendation, alternative, tradeoff, assumptions } = card;
  return {
    recommendation,
    alternative,
    tradeoff,
    assumptions,
    allocations: Object.fromEntries(
      Object.entries(card.allocations).map(([name, line]) => {
        const { hours, reason, actions, exception } = line;
        return [name, { hours, reason, actions, exception }];
      })
    ),
  };
}
const round = (value: number) => Math.round(value * 100) / 100;
export function DecisionCard({
  meeting: m,
  model,
  disabled,
  act,
  changes,
  update,
}: MeetingProps & { changes?: Proposal; update: (proposal: Proposal) => void }) {
  const card = m.card!;
  const draft = changes ?? draftOf(card);
  const [editing, edit] = useState(false);
  const [approveRisk, risk] = useState(false);
  const [confirmBelow, confirm] = useState(false);
  const [reject, askReject] = useState(false);
  const entries = Object.entries(draft.allocations);
  const editable = !m.readOnly && ["decision", "returned"].includes(m.state);
  const dirty = JSON.stringify(draft) !== JSON.stringify(draftOf(card));
  const changed = Object.entries(m.projects).filter(([, p]) => p.changed);
  const revise = dirty || changed.length > 0 || m.state === "returned";
  const reducing = (name: string) => draft.allocations[name].hours < card.allocations[name].opinion.minimum!;
  const total = round(entries.reduce((n, [, line]) => n + (line.hours || 0), 0));
  const excessId = useId();
  const overBudget = total > m.hours;
  const increased = entries.filter(([name, line]) => line.hours > card.allocations[name].hours);
  // If the saved proposal already exceeds the limit, show all remaining allocations.
  const contributors = increased.length ? increased : entries.filter(([, line]) => line.hours > 0);
  const affected = overBudget ? contributors.map(([name]) => name) : [];
  const errors = entries.filter(
    ([name, line]) =>
      !Number.isFinite(line.hours) ||
      line.hours < 0 ||
      round(line.hours) !== line.hours ||
      (reducing(name) && !line.exception) ||
      !line.reason.trim() ||
      line.actions.some((a) => !a.text.trim()) ||
      (!line.actions.length && (!reducing(name) || line.exception !== "defer"))
  );
  const unavailable = entries.filter(([name]) => m.projects[name]?.status !== "submitted");
  const invalid =
    draft.assumptions.length > 12 ||
    draft.assumptions.some((x) => x.length > 320) ||
    overBudget ||
    !!errors.length ||
    !!unavailable.length ||
    !draft.recommendation.trim() ||
    !draft.alternative.trim() ||
    !draft.tradeoff.trim();
  const blocked =
    disabled ||
    invalid ||
    m.expires <= Date.now() / 1000 ||
    (!revise && ((card.below.length > 0 && !confirmBelow) || (!!meetingRisks(m).risks.length && !approveRisk)));
  const modify = (name: string, patch: Partial<Proposal["allocations"][string]>) => {
    update({ ...draft, allocations: { ...draft.allocations, [name]: { ...draft.allocations[name], ...patch } } });
    confirm(false);
    risk(false);
    askReject(false);
  };
  const field = (key: "recommendation" | "alternative" | "tradeoff", label: string) =>
    editing ? (
      <label>
        {label}
        <textarea value={draft[key]} maxLength={800} rows={2} onChange={(e) => update({ ...draft, [key]: e.target.value })} />
      </label>
    ) : (
      <div>
        <strong>{label}</strong> {draft[key]}
      </div>
    );
  return (
    <Body
      footer={
        editable &&
        (reject ? (
          <>
            <b>{t("结束会议，不分发行动？", "End without dispatching actions?")}</b>
            <button onClick={() => askReject(false)}>{t("取消", "Cancel")}</button>
            <button className="danger-button" disabled={disabled} onClick={() => act({ op: "reject" })}>
              {t("确认拒绝", "Confirm rejection")}
            </button>
          </>
        ) : (
          <>
            <button className="room-danger" disabled={disabled} onClick={() => askReject(true)}>
              {t("拒绝", "Reject")}
            </button>
            {dirty ? (
              <button
                onClick={() => {
                  update(draftOf(card));
                  edit(false);
                }}
              >
                {t("放弃修改", "Discard edits")}
              </button>
            ) : (
              m.state === "decision" && (
                <button disabled={disabled} onClick={() => act({ op: "return" })}>
                  {t("退回补充", "Return for input")}
                </button>
              )
            )}
            <button
              disabled={blocked}
              className="primary"
              onClick={() =>
                act(
                  revise
                    ? { op: "edit", ...draft, assumptions: draft.assumptions.map((x) => x.trim()).filter(Boolean) }
                    : { op: "accept", confirmBelow, riskConfirmed: approveRisk }
                )
              }
            >
              <Check />
              {revise ? t("保存为", "Save as") + " V" + (card.version + 1) : t("接受", "Accept") + " V" + card.version}
            </button>
          </>
        ))
      }
    >
      <div className="cm-rowline">
        <h3>{m.topic}</h3>
        {editable && (
          <button className="compact" aria-pressed={editing} onClick={() => edit(!editing)}>
            <Pencil />
            {editing ? t("预览", "Preview") : t("修改方案", "Edit proposal")}
          </button>
        )}
      </div>
      {field("recommendation", t("建议", "Proposal"))}
      {changed.length > 0 && editable && (
        <div className="cm-note warn">
          {t(
            "代表、截止日期或依据有变，请核对参会意见并保存新版。",
            "Representative, date or evidence changed. Check responses and save a new version."
          )}{" "}
          {changed.map(([n]) => n).join(" · ")}
        </div>
      )}
      <div className="cm-table" role="table" aria-label={t("时间分配", "Allocation")}>
        <div className="cm-grid cm-cols" role="row">
          {[t("项目", "Group"), t("申请", "Requested"), t("最低", "Minimum"), t("分配", "Allocation"), t("取舍", "Reason")].map(
            (x) => (
              <span role="columnheader" key={x}>
                {x}
              </span>
            )
          )}
        </div>
        {entries.map(([name, line]) => {
          const saved = card.allocations[name],
            p = m.projects[name],
            min = saved.opinion.minimum!,
            low = reducing(name),
            over = affected.includes(name);
          const step = (d: number) => modify(name, { hours: Math.max(0, round((line.hours || 0) + d)) });
          return (
            <div
              role="row"
              key={name}
              className="cm-grid"
              data-invalid={low || errors.some(([n]) => n === name)}
              data-excess={over}
            >
              <div role="cell">
                <b>{name}</b> <Scope model={model} project={p} />
                <p>
                  {saved.representative} · {saved.opinion.deliverable}
                </p>
                <small>
                  {saved.opinion.due} {saved.opinion.evidence.join(" · ")}
                </small>
              </div>
              <div role="cell">
                <small>{t("申请", "Requested")}</small>
                {saved.opinion.ideal} h
              </div>
              <div role="cell">
                <small>{t("最低", "Minimum")}</small>
                {min} h
              </div>
              <div role="cell">
                {editable ? (
                  <div className="cm-spinner">
                    <button aria-label={name + t(" 减少一小时", " minus an hour")} disabled={line.hours <= 0} onClick={() => step(-1)}>
                      <Minus />
                    </button>
                    <input
                      aria-label={name + t(" 分配小时", " hours")}
                      type="number"
                      min="0"
                      step="0.01"
                      aria-invalid={low || over}
                      aria-describedby={over ? excessId : undefined}
                      value={Number.isFinite(line.hours) ? line.hours : ""}
                      onChange={(e) => modify(name, { hours: e.target.valueAsNumber })}
                    />
                    <button aria-label={name + t(" 增加一小时", " plus an hour")} onClick={() => step(1)}>
                      <Plus />
                    </button>
                  </div>
                ) : (
                  <b>{line.hours} h</b>
                )}
              </div>
              <div role="cell">
                {editing ? (
                  <textarea
                    aria-label={name + t(" 取舍", " reason")}
                    rows={2}
                    maxLength={320}
                    value={line.reason}
                    onChange={(e) => modify(name, { reason: e.target.value })}
                  />
                ) : (
                  line.reason
                )}
                {low && (
                  <div className="warn">
                    {t("低于最低", "Below minimum")} {round(min - line.hours)} h
                    <div className="cm-options">
                      {(["defer", "reduce"] as const).map(
                        (key) =>
                          (editable || line.exception === key) && (
                            <button
                              className="compact"
                              key={key}
                              disabled={!editable}
                              aria-pressed={line.exception === key}
                              onClick={() => modify(name, { exception: key })}
                            >
                              {key === "defer" ? t("延期", "Defer") : t("缩减", "Reduce")}
                            </button>
                          )
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })}
        <div className="cm-total" aria-live="polite">
          <span>
            {t("申请", "Requested")} {card.ideal} h
          </span>
          <span>
            {t("最低", "Minimum")} {card.minimum} h
          </span>
          <span>
            {t("减少", "Cut")} {round(card.ideal - total)} h
          </span>
          <b className={overBudget ? "bad" : ""}>
            {total} / {m.hours} h
          </b>
        </div>
      </div>
      {overBudget && (
        <div id={excessId} className="cm-note bad cm-excess" role="alert">
          <TriangleAlert aria-hidden="true" />
          <strong>{t("超额 ", "Over by ")}{round(total - m.hours)} h</strong>
          {" · "}{affected.join(" · ")}
          {t("。请调低分配时长后再保存。", ". Reduce allocated hours before saving.")}
        </div>
      )}
      {card.minimum > m.hours && (
        <div className="cm-note warn">
          <TriangleAlert />
          {t("最低需求超出预算，需决定延期或缩减。", "Minimum exceeds budget. Defer or reduce scope.")} {round(card.minimum - m.hours)}{" "}
          h
        </div>
      )}
      {!!unavailable.length && editable && (
        <p className="bad">
          {unavailable.map(([n]) => n).join(" · ")} {t("参与状态已改变，请退回补充。", "Participation changed. Return for input.")}
        </p>
      )}
      {!!errors.length && (
        <div className="warn">
          {errors.map(([n]) => n).join(" · ")}{" "}
          {t("请检查时长、取舍和行动，低于最低需选择延期或缩减。", "Check hours, reason and actions. Defer or reduce below minimum.")}
        </div>
      )}
      <div className="cm-split">
        <section>
          <h3>{t("代表出席与意见", "Attendance and responses")}</h3>
          {m.readOnly ? (
            <div>
              {entries.map(([name]) => (
                <small key={name}>
                  {name} · {card.allocations[name].representative}　
                </small>
              ))}
            </div>
          ) : (
            <div className="cm-chips">
              {Object.entries(m.projects).map(([name, p]) => (
                <span
                  key={name}
                  className={participantTone(p)}
                  title={[p.role, p.roomId, p.due].filter(Boolean).join(" · ")}
                >
                  {name} · {participantState(p)}
                  {p.changed && t(" · 需复核", " · Recheck")}
                </span>
              ))}
            </div>
          )}
          <small>
            {t(
              "提交意见不代表同意。缺席、拒绝或离线的组不分配行动。",
              "Input is not approval. Absent, declining and offline groups receive no actions."
            )}
          </small>
        </section>
        <section>
          {field("alternative", t("备选", "Alternative"))}
          {field("tradeoff", t("取舍", "Trade-off"))}
          {editing ? (
            <label>
              {t("未确认假设，每行一条", "Assumptions, one per line")}
              <textarea
                value={draft.assumptions.join("\n")}
                onChange={(e) => update({ ...draft, assumptions: e.target.value.split("\n") })}
              />
            </label>
          ) : (
            !!card.assumptions.length && (
              <p className="warn">
                {t("未确认假设", "Assumptions")} · {card.assumptions.join(" · ")}
              </p>
            )
          )}
        </section>
      </div>
      <section>
        <h3>
          {t("各组行动", "Actions")}
          <small>{t("日程需单独确认", "Confirm Todos separately")}</small>
        </h3>
        {entries.flatMap(([name, line]) =>
          line.actions.map((a, index) => (
            <div className="cm-action" key={name + ":" + a.id}>
              <strong className={a.personal ? "good" : ""}>
                {a.personal ? "Todos · " : ""}
                {name} · {card.allocations[name].representative}
              </strong>
              <div>
                {editing ? (
                  <textarea
                    aria-label={name + " " + a.id}
                    rows={2}
                    value={a.text}
                    maxLength={320}
                    onChange={(e) =>
                      modify(name, { actions: line.actions.map((item, i) => (i === index ? { ...a, text: e.target.value } : item)) })
                    }
                  />
                ) : (
                  a.text
                )}
              </div>
              <small>
                {a.task || t("组收件箱决议", "Group inbox decision")} · {a.id}
              </small>
            </div>
          ))
        )}
      </section>
      {editable && !revise && !!card.below.length && (
        <label className="cm-check warn">
          <input type="checkbox" checked={confirmBelow} onChange={(e) => confirm(e.target.checked)} />
          {t("接受低于最低需求的安排", "Accept below-minimum trade-offs")} · {card.below.join(" · ")}
        </label>
      )}
      {editable && !revise && <RiskCheck meeting={m} checked={approveRisk} onChange={risk} />}
      {editable && <small>{t("接受后只向各组分发本组行动。", "Acceptance dispatches only each group’s own actions.")}</small>}
    </Body>
  );
}
