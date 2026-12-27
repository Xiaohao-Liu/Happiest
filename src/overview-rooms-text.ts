import type { OrgMember, RoomRow } from "./rooms-data";
import { nodeStatusName } from "./tied-room-controls";
import { relative } from "./tied-board";
import { getUiLanguage, uiText as t } from "./ui-language";

// Wording shared by the Rooms list, the org chart and the phone outline, so the three always say the same thing.

export type Tone = "open" | "paused" | "closed" | "none" | "unknown" | "cached";
export function roomState(row: RoomRow): { text: string; tone: Tone } {
  if (row.historical || row.state === "closed") return { text: t("已结束 · 只读", "Closed · read-only"), tone: "closed" };
  // An offline or unreadable machine shows the last known state in a neutral tone, so it never reads as running now.
  if ((row.offline || row.failed) && (row.state === "open" || row.state === "paused"))
    return { text: row.state === "open" ? t("进行中 · 缓存", "Open · cached") : t("已暂停 · 缓存", "Paused · cached"), tone: "cached" };
  if (row.state === "open") return { text: t("进行中", "Open"), tone: "open" };
  if (row.state === "paused") return { text: t("已暂停", "Paused"), tone: "paused" };
  if (row.state === "none") return { text: t("空闲 · 未开任务", "Idle · no tasks"), tone: "none" };
  return { text: row.failed ? t("读取失败", "Read failed") : t("状态未知", "Unknown"), tone: "unknown" };
}

/** Visible in the same location in the list, chart and phone outline. */
export function participationIssue(row: RoomRow) {
  if (row.historical) return { text: t("历史轮次（只读）· 请选择当前组", "History · read-only. Select the current group") };
  if (!row.liaison) return { setup: true, kind: "contact", text: row.coordinator
    ? t("设置对接人后可主持会议", "Set a liaison to host meetings")
    : t("设置对接人后可参会 · 一键去设置", "Liaison needed · Set up") };
  if (row.coordinator) return;
  if (row.offline) {
    const at = row.syncedAt && clock(row.syncedAt, Math.floor(Date.now() / 1000));
    return { text: [row.machine + t(" 离线", " offline"), at ? t("缓存 ", "Cached ") + at : t("无缓存", "No cache"),
      t("将跳过", "Will skip")].join(" · ") };
  }
  if (row.failed) return { text: t("读取失败，请刷新", "Read failed · refresh") };
  if (row.state === "unknown") return { text: t("等待同步", "Awaiting sync") };
  if (row.noCoordinator) return { setup: true, kind: "host", text: t("未指定协调组 · 选择协调组", "No coordinator · Choose") };
  if (row.hostNeedsLiaison) return { setup: true, kind: "host", text: t("协调组缺少对接人 · 去设置", "Set coordinator liaison") };
  if (row.inScope === false) return { setup: true, kind: "scope", text: t("未在协调范围 · 加入范围", "Out of scope · Include") };
}

export function idleMeetingText(role: string) {
  return t(`未开 Room · 由对接人 ${role} 代表参会（决议发到组收件箱，不新建房间任务）`,
    `No open Room · ${role} represents the group. Decisions go to its inbox without creating tasks.`);
}

/** Wall-clock time of the last successful read: today as 09:00, earlier as 12-26 09:00. */
export function clock(at: number, now: number) {
  const date = new Date(at * 1000), today = new Date(now * 1000);
  const locale = getUiLanguage() === "zh" ? "zh-CN" : "en-US";
  const time = date.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", hour12: false });
  if (date.toDateString() === today.toDateString()) return time;
  return date.toLocaleDateString(locale, { month: "2-digit", day: "2-digit" }) + " " + time;
}

/** Live rows say how long ago they were read; offline or failed rows keep the time of the last good read. */
export function syncText(row: RoomRow, now: number) {
  if (!row.syncedAt) return t("尚未同步", "Not synced yet");
  if (row.offline || row.failed) return t("缓存于 ", "Cached at ") + clock(row.syncedAt, now);
  return t("同步于 ", "Synced ") + relative(now, row.syncedAt);
}

/** Short, stable round label from the room id (a UUID). Names never route; this only helps tell rounds apart. */
export const roundLabel = (row: RoomRow) => row.roomId ? "#" + row.roomId.replace(/[^\da-z]/gi, "").slice(0, 4) : "";

export type Where = { text: string; ambiguous: boolean };
/** Every row shows its space and machine. Rows sharing a display name are flagged; when space and machine are shared
 * too, the lead and a short group id are added so two cards never read the same. */
export function whereLabels(rows: RoomRow[]): Map<string, Where> {
  const fold = (text: string) => text.normalize("NFKC").toLocaleLowerCase();
  const names = new Map<string, Set<string>>();
  for (const row of rows) names.set(fold(row.name), (names.get(fold(row.name)) ?? new Set()).add(row.id));
  const places = new Map<string, Set<string>>();
  const place = (row: RoomRow) => fold(row.name) + "\n" + row.spaceName + "\n" + row.machine;
  for (const row of rows) places.set(place(row), (places.get(place(row)) ?? new Set()).add(row.id));
  return new Map(rows.map(row => {
    const ambiguous = names.get(fold(row.name))!.size > 1;
    const base = [row.spaceName || t("未分配空间", "No space"), row.machine].join(" · ");
    const twin = places.get(place(row))!.size > 1;
    return [row.key, { ambiguous, text: ambiguous ? [base, twin && row.leadRole, row.id.slice(0, 8)].filter(Boolean).join(" · ") : base }];
  }));
}

export function memberState(member: OrgMember) {
  if (member.status === "unknown") return t("状态未知", "Unknown");
  if (member.exited) return t("已退出", "Exited");
  return nodeStatusName(member.status);
}

export const monitorText = (row: RoomRow) =>
  row.monitor === "stale" ? t("监控过期", "Monitor stale") : row.monitor === "unknown" ? t("无监控数据", "No Monitor data") : "";

export const progressText = (row: RoomRow) => row.total === undefined ? ""
  : t("任务 ", "Tasks ") + (row.done === undefined ? "?" : row.done) + "/" + row.total;
