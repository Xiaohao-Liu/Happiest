import { ArrowUpRight } from "lucide-react";
import type { MeetingSource } from "./council-meetings";
import { uiText as t } from "./ui-language";

export type OpenMeeting = (source: MeetingSource) => void;
/** A room round as the Rooms list writes it, "#21aa"; the full id goes in a title. */
export const roundTag = (id: string) => "#" + id.replace(/[^\da-z]/gi, "").slice(0, 4);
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
      {t("会议", "Meeting")} {roundTag(source.meeting)} · V{source.version} · {source.representative} · {source.roomId ? roundTag(source.roomId) : t("组收件箱决议", "Group inbox decision")}
      <ArrowUpRight />
    </button>
  );
}
