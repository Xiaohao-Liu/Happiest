import type { KeyboardEvent, ReactNode } from "react";
import { Circle, CircleCheck, CircleDot, CircleEllipsis, CircleSlash, CircleX, Minus, Plus, type LucideIcon } from "lucide-react";
import { AgentLogo } from "./agent-logo";
import { SelectField } from "./select-field";
import { nodeStatus, type NodeStatus } from "./tied-room-chart";
import type { RoomGroup, RoomStatus, RoomSummary, RoomTask } from "./tied-room";
import { uiText as t } from "./ui-language";

// Small controls shared by the Room panel: avatars, a segmented control, member and task pickers, a stepper and a switch.

type Member = RoomGroup["members"][number];

/** A member's agent logo in a circle, with a status dot in the corner. */
export function Avatar({ member, status, size = "md" }: { member?: Member; status?: NodeStatus; size?: "sm" | "md" }) {
  return <span className="room-avatar" data-size={size} data-status={status}>
    {member && <AgentLogo agent={member.session.agent} />}{status && <i aria-hidden="true" />}
  </span>;
}

export const memberName = (member: Member) => member.role || member.session.title;

const statusLabel: Record<NodeStatus, [string, string]> = {
  running: ["运行中", "Running"], input: ["等你确认", "Needs input"], decision: ["等你决定", "Awaiting you"],
  queued: ["排队等待", "Queued"], waking: ["准备唤醒中", "Preparing wake"], attention: ["需要处理", "Needs attention"], blocked: ["阻塞", "Blocked"],
  idle: ["空闲", "Idle"], offline: ["离线", "Offline"],
};
export const nodeStatusName = (status: NodeStatus) => t(...statusLabel[status]);

/** Members as picker options: avatar with status, role, and what the member is doing now. */
export function memberOptions(g: RoomGroup, room?: RoomSummary) {
  return g.members.map((member) => {
    const status = nodeStatus(room, member.session.id, member.session);
    const task = room?.tasks.find((item) => item.id === room.members[member.session.id]?.task);
    return { value: member.session.id, label: memberName(member), keywords: member.session.title,
      description: nodeStatusName(status) + (task ? " · " + task.id + " " + task.title : ""),
      icon: <Avatar member={member} status={status} size="sm" /> };
  });
}

/** A popover picker styled as a chip; the list shows avatars or status marks before each option. */
export function Pick({ label, value, options, onChange, chip, placeholder, disabled }: {
  label: string; value: string; options: { value: string; label: string; description?: string; keywords?: string; icon?: ReactNode }[];
  onChange: (value: string) => void; chip?: boolean; placeholder?: string; disabled?: boolean;
}) {
  return <SelectField className={chip ? "room-pick room-pick-chip" : "room-pick"} label={label} value={value} options={options}
    onChange={onChange} placeholder={placeholder} disabled={disabled} menuWidth={260} search={options.length > 7 ? t("搜索", "Search") : undefined} />;
}

const taskIcon: Record<RoomStatus, LucideIcon> = {
  todo: Circle, in_progress: CircleDot, in_review: CircleEllipsis, blocked: CircleSlash, done: CircleCheck, cancelled: CircleX,
};
/** The status of a task as a small coloured mark; the name is in its label. */
export function TaskMark({ status, name }: { status: RoomStatus; name: string }) {
  const Icon = taskIcon[status];
  return <span className="room-task-mark" data-status={status} role="img" aria-label={name} title={name}><Icon aria-hidden="true" /></span>;
}

export function taskOptions(tasks: RoomTask[], statusName: (status: RoomStatus) => string) {
  return tasks.filter((task) => task.status !== "cancelled").map((task) => ({ value: task.id, label: task.id + " · " + task.title,
    description: statusName(task.status), icon: <TaskMark status={task.status} name={statusName(task.status)} /> }));
}

/** The radio pattern used by both compact segments and template cards. */
export function radioKeys<T>(event: KeyboardEvent<HTMLButtonElement>, value: T, options: T[], change: (value: T) => void) {
  if (event.currentTarget.disabled || event.nativeEvent.isComposing || event.keyCode === 229) return;
  if (!["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"].includes(event.key) || !options.length) return;
  event.preventDefault(); event.stopPropagation();
  const index = options.indexOf(value);
  const next = event.key === "Home" ? 0 : event.key === "End" ? options.length - 1
    : (index + (["ArrowRight", "ArrowDown"].includes(event.key) ? 1 : options.length - 1)) % options.length;
  change(options[next]!);
  event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>("button")[next]?.focus();
}

/** Choices shown side by side, one selected. */
export function Segmented<T extends string>({ label, value, options, onChange, disabled }: {
  label: string; value: T; options: { value: T; label: string; icon?: LucideIcon }[]; onChange: (value: T) => void; disabled?: boolean;
}) {
  return <div className="room-seg" role="radiogroup" aria-label={label}>
    {options.map(({ value: option, label: text, icon: Icon }) => <button key={option} type="button" role="radio" aria-checked={value === option}
      tabIndex={value === option ? 0 : -1} disabled={disabled} onKeyDown={event => radioKeys(event, option, options.map(item => item.value), onChange)} onClick={() => onChange(option)}>{Icon && <Icon aria-hidden="true" />}{text}</button>)}
  </div>;
}

/** A number with minus and plus buttons and a unit. */
export function Stepper({ label, value, onChange, min, max, step = 1, unit, hint }: {
  label: string; value: number; onChange: (value: number) => void; min: number; max: number; step?: number; unit?: string; hint?: string;
}) {
  const set = (next: number) => onChange(Math.min(max, Math.max(min, Math.round(next / step) * step)));
  return <label className="room-stepper">
    <span>{label}{hint && <small>{hint}</small>}</span>
    <span className="room-stepper-box">
      <button type="button" aria-label={t("减少", "Decrease") + " · " + label} disabled={value <= min} onClick={() => set(value - step)}><Minus /></button>
      <input type="number" inputMode="decimal" min={min} max={max} step={step} value={value} aria-label={label}
        onChange={(event) => onChange(Number(event.target.value))} onBlur={() => set(value)} />
      {unit && <em>{unit}</em>}
      <button type="button" aria-label={t("增加", "Increase") + " · " + label} disabled={value >= max} onClick={() => set(value + step)}><Plus /></button>
    </span>
  </label>;
}

/** An on/off switch with a label and an optional explanation. */
export function Switch({ checked, onChange, label, hint, disabled }: {
  checked: boolean; onChange: (checked: boolean) => void; label: string; hint?: string; disabled?: boolean;
}) {
  return <label className="room-switch">
    <span><strong>{label}</strong>{hint && <small>{hint}</small>}</span>
    <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
  </label>;
}
