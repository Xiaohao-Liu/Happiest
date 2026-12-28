import { useState } from "react";
import { ArrowUpRight, CalendarPlus, Copy, RotateCw } from "lucide-react";
import { uiText as t } from "./ui-language";
import type { MeetingSource } from "./council-meetings";
import { Body, stamp, type MeetingProps } from "./council-parts";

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
  const [copied, notify] = useState<{key:string; ok:boolean}>();
  const states = {
    pending: t("待送达", "Pending delivery"),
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
              {t("预览 Todos 变更", "Preview Todos changes")}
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
                disabled={!!warning || disabled || (!ref.roomId && status === "pending")}
                title={[m.id, ref.group, ref.roomId, ref.action].join(" · ")}
                onClick={() => source(ref)}
              >
                {ref.roomId ? t(`打开 ${name} 房间 ${ref.task}`, `Open ${name} Room ${ref.task}`) : t(`打开 ${name} 收件箱`, `Open ${name} inbox`)}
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
                <><button
                  className="compact"
                  disabled={disabled}
                  onClick={() => act({ op: "retry_action", group: ref.group, action: action.id })}
                >
                  <RotateCw />
                  {t("重试投递", "Retry delivery")}
                </button>
                <button type="button" className="compact" disabled={disabled} onClick={async () => {
                  const key = ref.group + "/" + action.id;
                  const message = t("请先检查行动是否已收到，避免重复执行。", "Check for prior delivery before acting.");
                  try {
                    await navigator.clipboard.writeText([message, name + " · " + ref.meeting + " V" + ref.version + " · " + ref.action, action.text].join("\n"));
                    notify({key,ok:true});
                  } catch { notify({key,ok:false}); }
                }}><Copy />{t("复制指令","Copy instruction")}</button>
                {copied?.key === ref.group + "/" + action.id && <small role="status">{copied.ok ? t("已复制","Copied") : t("复制失败","Copy failed")}</small>}</>
              )}
            </div>
          </div>
        ))}
      </div>
    </Body>
  );
}
