import { ArrowUpRight } from "lucide-react";
import type { MeetingSource } from "./council-meetings";
import { uiText as t } from "./ui-language";

export type OpenMeeting = (source: MeetingSource) => void;
export function MeetingLink({ source, open }: { source: MeetingSource; open: OpenMeeting }) {
  return (
    <button
      className="text-button cm-source"
      title={[source.meeting, source.group, source.roomId, source.task].join(" · ")}
      onClick={(e) => {
        e.currentTarget.closest<HTMLElement>(":popover-open")?.hidePopover();
        open(source);
      }}
    >
      {t("会议", "Meeting")} {source.meeting.slice(0, 8)} · V{source.version} · {source.representative} · {source.roomId.slice(0, 8)}
      <ArrowUpRight />
    </button>
  );
}
