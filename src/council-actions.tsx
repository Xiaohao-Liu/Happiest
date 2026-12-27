import { ArrowUpRight, CalendarPlus, RotateCw } from "lucide-react";
import { uiText as t } from "./ui-language";
import type { MeetingSource } from "./council-meetings";
import { Body, short, stamp, type MeetingProps } from "./council-parts";

export function ReceiptList({
  meeting: m,
  act,
  disabled,
  plan,
  source,
}: MeetingProps & {
  plan: () => void;
  source: (ref: MeetingSource) => void;
}) {
  const states = {
    pending: t("待批准", "Pending approval"),
    delivered: t("已送达", "Delivered"),
    received: t("已接收", "Received"),
    running: t("执行中", "In progress"),
    verified: t("已验收", "Verified"),
  };
  return (
    <Body
      footer={
        !!m.todos.length && (
          <>
            <small>
              {m.todos.length} {t("项个人行动 · 日程单独确认", "personal actions · review separately")}
            </small>
            <button className="primary" disabled={disabled} onClick={plan}>
              <CalendarPlus />
              {t("Todos 草稿", "Todos draft")}
            </button>
          </>
        )
      }
    >
      <h3>{m.topic}</h3>
      <div className="cm-list">
        {m.deliveries.map(({ name, source: ref, action, status, warning, error, at }) => (
          <div className="cm-row" key={ref.group + ":" + action.id}>
            <div className="cm-grow">
              <b>{name}</b> · {ref.representative} {action.personal && <small> · Todos</small>}
              <div>{action.text}</div>
              <button
                className="text-button"
                disabled={!!warning || disabled}
                title={[m.id, ref.group, ref.roomId, ref.action].join(" · ")}
                onClick={() => source(ref)}
              >
                V{ref.version} · {short(ref.roomId)} · {ref.task} · {ref.action}
                <ArrowUpRight />
              </button>
              {warning ? (
                <p className="warn">
                  {warning === "revoked"
                    ? t("授权已撤，已停止分发。", "Access revoked. Dispatch stopped.")
                    : t("授权已撤，请核对可能已送达的行动。", "Access revoked. Review work that may already have arrived.")}
                </p>
              ) : (
                error && <p className="warn">{t("未确认送达，请检查连接。", "Delivery uncertain. Check the connection.")}</p>
              )}
            </div>
            <div className="cm-badges">
              <span data-status={status} className={status === "verified" ? "good" : status === "pending" ? "warn" : ""}>
                {states[status]}
              </span>
              {at && <small>{stamp(at)}</small>}
              {error && !warning && status === "pending" && (
                <button
                  className="compact"
                  disabled={disabled}
                  onClick={() => act({ op: "retry_action", group: ref.group, action: action.id })}
                >
                  <RotateCw />
                  {t("重试", "Retry")}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </Body>
  );
}
