import { uiText as t } from "./ui-language";
import type { Meeting, Participation } from "./council-meetings";
import type { OrgModel } from "./rooms-data";
import { Scope, stamp } from "./council-parts";

export function participantState(p: Participation) {
  if (p.needsLiaison) return t("需要设置对接人","Liaison required");
  return {
    preview: t("待邀请", "Not sent"),
    invited: t("已邀请", "Invited"),
    represented: t("代表已确认", "Represented"),
    incomplete: t("待补充", "Incomplete"),
    submitted: t("已提交", "Submitted"),
    declined: t("已拒绝", "Declined"),
    offline: t("离线", "Offline"),
    absent: t("缺席", "Absent"),
    revoked: t("已撤权", "Revoked"),
  }[p.status];
}

export function participantTone(p: Participation) {
  if (p.status === "declined" || p.status === "revoked") return "bad";
  if (p.status === "offline") return "offline";
  return p.status === "submitted" && !p.changed ? "good" : "warn";
}

export function Participants({ m, model }: { m: Meeting; model: OrgModel }) {
  const projects = Object.entries(m.projects);
  return (
    <section>
      <h3>
        {t("各组意见", "Responses")}
        <small>
          {projects.filter(([, p]) => p.status === "submitted").length} / {projects.length} {t("已提交", "submitted")}
        </small>
      </h3>
      <div className="cm-list">
        {projects.map(([name, p]) => {
          const o = p.opinion;
          return (
            <details key={name} open={!!o}>
              <summary>
                <b>{name}</b> <Scope model={model} project={p} /> {p.role || t("代表未确认", "No representative")}
                <span className={participantTone(p)}>
                  {participantState(p)} {p.changed && t("· 需复核", "· Recheck")}
                </span>
              </summary>
              <div className="cm-response">
                <small>
                  {p.at && stamp(p.at)} {p.answered && t("第 " + p.answered + " 轮", "Round " + p.answered)}{" "}
                  {p.due && t("当前截止 ", "Current due ") + p.due}
                </small>
                {o ? (
                  <>
                    <div>
                      <b>{o.deliverable || "—"}</b> · {o.due || "—"}　{t("申请", "Requested")} {o.ideal ?? "—"} h ·{" "}
                      {t("最低", "Minimum")} {o.minimum ?? "—"} h {o.fixed && t("独立固定时段", "Fixed slot")}
                    </div>
                    <p>
                      {t("延期影响", "Impact")} · {o.impact || "—"}
                    </p>
                    <p>
                      {t("需协调", "Needs")} · {o.needs || "—"}
                    </p>
                    {!!o.evidence.length && (
                      <p>
                        {t("依据", "Evidence")} · {o.evidence.join(" · ")}
                      </p>
                    )}
                    {!!o.missing.length && (
                      <p className="warn">
                        {t("待补充", "Missing")} · {o.missing.join(" · ")}
                      </p>
                    )}
                  </>
                ) : (
                  <p>{t("没有可用意见，不能视为同意。", "No response available. This does not imply agreement.")}</p>
                )}
              </div>
            </details>
          );
        })}
      </div>
    </section>
  );
}
