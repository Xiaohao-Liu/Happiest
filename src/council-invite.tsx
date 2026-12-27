import { useState } from "react";
import { LockKeyhole, Eye, Send, UsersRound } from "lucide-react";
import { SelectField } from "./select-field";
import { uiText as t } from "./ui-language";
import { meetingRisks, type MeetingInput } from "./council-meetings";
import type { OrgModel, RoomRow } from "./rooms-data";
import { Body, Limits, RiskCheck, RoundId, Scope, stamp, type MeetingProps, type Selection } from "./council-parts";

function localTime() {
  const date = new Date(Date.now() + 1800000);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
function permitted(model: OrgModel, row: RoomRow) {
  return (
    !!row.roomId &&
    (row.state === "open" || row.state === "paused") &&
    ["bridge", "coordination"].every((kind) =>
      model.links.some((l) => l.to === row.id && l.from === model.coordinator?.id && l.kind === kind)
    )
  );
}
type ComposeProps = { model: OrgModel; selected: Selection[]; create: (input: MeetingInput) => void; back: () => void; busy: boolean };
export function Compose({ model, selected, create, back, busy }: ComposeProps) {
  const [topic, setTopic] = useState("");
  const [hours, setHours] = useState("20");
  const [deadline, setDeadline] = useState(localTime);
  const [rounds, setRounds] = useState<1 | 2>(2);
  const [budget, setBudget] = useState("24");
  const [rows, pick] = useState(selected);
  const available = model.rows.filter((row) => !row.coordinator);
  const invalid = rows.filter(
    (item) => !available.some((row) => row.id === item.id && row.roomId === item.roomId && permitted(model, row))
  );
  const until = new Date(deadline).getTime() / 1000;
  const online = rows.filter((r) => available.some((a) => a.id === r.id && !a.offline && !a.failed)).length;
  const valid =
    topic.trim() &&
    rows.length &&
    online &&
    !invalid.length &&
    rows.length <= 12 &&
    +hours > 0 &&
    +hours <= 100000 &&
    Math.round(+hours * 100) / 100 === +hours &&
    Number.isInteger(+budget) &&
    +budget >= online &&
    +budget <= 500 &&
    until > Date.now() / 1000;
  return (
    <Body
      footer={
        <>
          <button onClick={back}>{t("取消", "Cancel")}</button>
          <button
            className="primary"
            disabled={!valid || busy}
            onClick={() =>
              create({ topic: topic.trim(), hours: +hours, deadline: until, rounds, budget: +budget, groups: rows.map((r) => r.id) })
            }
          >
            {t("预览邀请", "Preview invitation")}
          </button>
        </>
      }
    >
      <label>
        {t("决策问题与约束", "Question and constraints")}
        <textarea
          rows={2}
          maxLength={1200}
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder={t("下周如何安排评审与交付？", "How should we schedule review and delivery?")}
        />
      </label>
      <div className="cm-fields">
        <label>
          {t("可用小时", "Hours available")}
          <input type="number" min="0.01" step="0.01" value={hours} onChange={(e) => setHours(e.target.value)} />
        </label>
        <label>
          {t("回复截止", "Reply by")}
          <input type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
        </label>
        <div>
          {t("讨论轮次", "Rounds")}
          <SelectField
            label={t("讨论轮次", "Rounds")}
            value={rounds}
            options={[1, 2].map((value) => ({ value, label: String(value) }))}
            onChange={(v) => setRounds(v === "1" ? 1 : 2)}
          />
        </div>
        <label>
          {t("联系预算", "Contact budget")}
          <input type="number" min={online || 1} max="500" value={budget} onChange={(e) => setBudget(e.target.value)} />
        </label>
      </div>
      <section>
        <h3>
          <UsersRound />
          {t("受邀组", "Invitees")}
          <small>{rows.length} / 12</small>
        </h3>
        <div className="cm-list">
          {available.map((row) => {
            const checked = rows.some((r) => r.id === row.id && r.roomId === row.roomId);
            return (
              <label className="cm-row cm-check" key={row.key}>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={!checked && (!permitted(model, row) || rows.length >= 12)}
                  onChange={(e) =>
                    pick([...rows.filter((r) => r.id !== row.id), ...(e.target.checked ? [{ id: row.id, roomId: row.roomId! }] : [])])
                  }
                />
                <span className="cm-grow">
                  {row.name}{" "}
                  <small>
                    {row.spaceName} · {row.machine} <RoundId id={row.roomId} />
                  </small>
                </span>
                <small>
                  {!permitted(model, row)
                    ? t("检查范围、桥接与房间", "Check scope, bridge and room")
                    : row.offline || row.failed
                    ? t("离线", "Offline")
                    : row.leadRole || row.liaisonRole}
                </small>
              </label>
            );
          })}
        </div>
      </section>
      {!!invalid.length && (
        <div role="alert" className="cm-note warn">
          {t("轮次或授权已改变，请重新选择。", "Round or access changed. Select again.")}{" "}
          <button onClick={() => pick(rows.filter((r) => !invalid.includes(r)))}>
            {t("移除失效选择", "Remove invalid selections")}
          </button>
        </div>
      )}
      <p>
        {t(
          "仅能邀请协调范围内已开通定向桥接的房间。每组每次联系计一次，离线组不会收到邀请。",
          "Invitations require scope and a directed bridge. Each contact costs one per group. Offline groups are skipped."
        )}
      </p>
      {(+budget < online || +budget > 500 || !(until > Date.now() / 1000)) && (
        <small className="warn">{t("请检查联系预算与截止时间。", "Check budget and deadline.")}</small>
      )}
    </Body>
  );
}

export function InvitePreview({ meeting: m, model, act, disabled }: MeetingProps) {
  const [approved, setApproved] = useState(false);
  const projects = Object.entries(m.projects);
  const online = projects.filter(([, p]) => p.online).length;
  const changed = projects.some(
    ([, p]) =>
      p.changed || p.status === "revoked" || !model.rows.some((r) => r.id === p.group && r.roomId === p.roomId && permitted(model, r))
  );
  return (
    <Body
      footer={
        <>
          <small>
            {t(online + " 组在线", online + " online")} · {projects.length} {t("组", "groups")}
          </small>
          <button disabled={disabled} onClick={() => act({ op: "cancel" })}>
            {t("取消邀请", "Cancel invite")}
          </button>
          <button
            className="primary"
            disabled={
              disabled ||
              changed ||
              !online ||
              online > m.budget ||
              m.deadline <= Date.now() / 1000 ||
              (!!meetingRisks(m).risks.length && !approved)
            }
            onClick={() => act({ op: "invite", reviewed: true, riskConfirmed: approved })}
          >
            <Send />
            {t("确认发送", "Send invitations")}
          </button>
        </>
      }
    >
      <section>
        <h3>
          {t("决策问题", "Decision question")}
          <small>
            {t("可用", "Available")} {m.hours} h
          </small>
        </h3>
        <div className="cm-topic">{m.topic}</div>
      </section>
      <section>
        <h3>
          {t("受邀组与代表", "Groups and representatives")}
          <small>{t("由各组确认代表", "Each group confirms its representative")}</small>
        </h3>
        <div className="cm-list">
          {projects.map(([name, p]) => {
            const row = model.rows.find((r) => r.id === p.group);
            const role = (id?: string) => row?.members.find((a) => a.id === id)?.role || id || "—";
            const granted = row && permitted(model, row) && row.roomId === p.roomId && p.status !== "revoked";
            const access = p.changed ? t("需复核", "Recheck") : granted ? t("已授权", "Authorized") : t("未授权", "No access");
            const offline = p.status === "offline" || (p.status !== "revoked" && !p.online);
            return (
              <div className="cm-row" key={name} data-offline={offline}>
                <div className="cm-grow">
                  <b>{name}</b> <Scope project={p} model={model} />
                  <p>
                    {t("建议代表", "Proposed")} · {role(p.lead || p.liaison)}　{t("对接人", "Liaison")} · {role(p.liaison)}
                  </p>
                  {offline && (
                    <small>
                      {t("上次同步", "Last sync")} {stamp(row?.syncedAt)}
                    </small>
                  )}
                </div>
                <div className="cm-badges">
                  <span className={offline ? "offline" : granted && !p.changed ? "good" : "warn"}>
                    {offline ? t("离线 · 跳过", "Offline · skipped") : access}
                  </span>
                  {offline ? <small>{access}</small> : p.online && <small>{t("在线", "Online")}</small>}
                </div>
              </div>
            );
          })}
        </div>
      </section>
      {changed && (
        <p className="warn">
          {t("请取消后按最新授权、材料和轮次重新预览。", "Cancel and preview the latest permissions, materials and rounds.")}
        </p>
      )}
      <div className="cm-split">
        <section>
          <h3>
            <Eye />
            {t("可见材料", "Shared")}
          </h3>
          {t(
            "各组只收到议题、时间约束与本组问题。主持人可看各组意见。",
            "Each group sees the topic, limits and its own questions. The host sees all responses."
          )}
          <p>
            {t("可引用摘要", "Allowed summaries")} ·{" "}
            {projects
              .filter(([, p]) => p.evidence)
              .map(([n]) => n)
              .join("、") || t("无", "None")}
          </p>
        </section>
        <section>
          <h3>
            <LockKeyhole />
            {t("隔离边界", "Private")}
          </h3>
          {t(
            "不共享内部讨论、其他组的意见、文件正文或终端记录。项目房间继续独立运行。",
            "Internal discussions, other responses, file contents and terminal history stay private. Project rooms continue independently."
          )}
        </section>
      </div>
      <Limits m={m} />
      <RiskCheck meeting={m} checked={approved} onChange={setApproved} />
    </Body>
  );
}
