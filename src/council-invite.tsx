import type { OverviewSource } from "./overview-data";
import { participationIssue, idleMeetingText } from "./overview-rooms-text";
import { useCouncilSetup } from "./council-setup";
import { useState } from "react";
import { LockKeyhole, Eye, Send, UsersRound } from "lucide-react";
import { SelectField } from "./select-field";
import { uiText as t } from "./ui-language";
import { meetingRisks, type MeetingInput } from "./council-meetings";
import { meetingRound, type OrgModel, type RoomRow } from "./rooms-data";
import { Body, Limits, RiskCheck, RoundId, Scope, stamp, type MeetingProps, type Selection } from "./council-parts";

function localTime() {
  const date = new Date(Date.now() + 1800000);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
function permitted(model: OrgModel, row: RoomRow) {
  return !!row.liaison && !row.historical && row.state !== "unknown" &&
    model.links.some(l => l.to === row.id && l.from === model.coordinator?.id && l.kind === "coordination");
}
type ComposeProps = { source: OverviewSource; appoint:(id:string)=>void; model: OrgModel; selected: Selection[]; create: (input: MeetingInput) => void; back: () => void; busy: boolean };
export function Compose({ source, model, selected, create, back, busy, appoint }: ComposeProps) {
  const [topic, setTopic] = useState("");
  const [hours, setHours] = useState("20");
  const [deadline, setDeadline] = useState(localTime);
  const [rounds, setRounds] = useState<1 | 2>(2);
  const [budget, setBudget] = useState("24");
  const [rows, pick] = useState(selected);
  const available = model.rows.filter((row) => !row.coordinator);
  // A round tag is shown only to tell apart invitees with the same name.
  const twins = new Set(available.map(row => row.name).filter((name, index, names) => names.indexOf(name) !== index));
  const setup = useCouncilSetup(source, model, appoint, row =>
    pick(list => list.length >= 12 || list.some(r => r.id === row.id) ? list : [...list, {id:row.id,roomId:meetingRound(row)}]));
  const invalid = rows.filter(
    (item) => !available.some((row) => row.id === item.id && meetingRound(row) === item.roomId && permitted(model, row))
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
      {setup.dialog}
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
        {[false,true].map(blocked => {
          const items = available.filter(row => !!participationIssue(row) === blocked);
          if (!items.length) return null;
          return <div className="cm-list cm-invitees" key={String(blocked)}>
            <small>{blocked ? t("待设置或暂不可用", "Needs setup or unavailable") : t("可参会","Available")} · {items.length}</small>
            {items.map(row => {
              const checked = rows.some(r => r.id === row.id && r.roomId === meetingRound(row));
              const issue = participationIssue(row);
              return <div className="cm-row cm-invitee" data-offline={row.offline || undefined} key={row.key}>
                <label className="cm-check cm-grow">
                  <input type="checkbox" aria-label={row.name} checked={checked}
                    disabled={!checked && (blocked || rows.length >= 12)}
                    onChange={e => pick([...rows.filter(r => r.id !== row.id), ...(e.target.checked ? [{ id: row.id, roomId: meetingRound(row) }] : [])])} />
                  <span className="cm-grow">
                    <b>{row.name}</b> <small>{row.spaceName} · {row.machine} {meetingRound(row) && twins.has(row.name) && <RoundId id={row.roomId} />}</small>
                    <small className="cm-idle-note">{issue ? (issue.setup ? issue.text.split(" · ")[0] : issue.text)
                      : meetingRound(row) ? t("对接人 ", "Liaison ") + row.liaisonRole : idleMeetingText(row.liaisonRole || "—")}</small>
                  </span>
                </label>
                {issue?.setup && <button type="button" className="text-button cm-fix" onClick={()=>setup.repair(row,true)}>
                  {issue.kind === "scope" ? t("加入范围","Include") : t("一键去设置","Set up")}</button>}
              </div>;
            })}
          </div>;
        })}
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
          "可邀请范围内已设置对接人的组，无需开启任务。每组每次联系计一次，离线组会跳过。",
          "Groups in scope with a liaison can join without opening tasks. Each contact counts once per group. Offline groups are skipped."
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
      p.changed || p.status === "revoked" || !model.rows.some((r) => r.id === p.group && meetingRound(r) === p.roomId && permitted(model, r) && (!p.online || (!r.failed && !r.offline)))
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
            const granted = row && permitted(model, row) && meetingRound(row) === p.roomId && p.status !== "revoked";
            const access = p.needsLiaison ? t("需要设置对接人", "Liaison required") : p.changed ? t("需复核", "Recheck") : granted ? t("已授权", "Authorized") : t("未授权", "No access");
            const offline = p.status === "offline" || (p.status !== "revoked" && !p.online);
            return (
              <div className="cm-row" key={name} data-offline={offline}>
                <div className="cm-grow">
                  <b>{name}</b> <Scope project={p} model={model} />
                  {!p.roomId && p.status !== "revoked" && <small className="cm-idle-note">{idleMeetingText(role(p.liaison))}</small>}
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
