import { lazy, Suspense, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Dialog } from "./dialog";
import type { FleetMachine } from "./remote-details";
import { uiText } from "./ui-language";

const MachineFleet = lazy(() => import("./remote-details").then((module) => ({ default: module.MachineFleet })));

export function MachineOverviewDialog({ machines, renderDetails, onInstall, close }: {
  machines: FleetMachine[];
  renderDetails: (id: string) => ReactNode;
  onInstall: (id: string) => void;
  close: () => void;
}) {
  const [selectedId, setSelectedId] = useState<string>();
  const dialog = useRef<HTMLDialogElement>(null);
  const origin = useRef<HTMLButtonElement>(null);
  const overviewScroll = useRef(0);
  const machine = machines.find(({ id }) => id === selectedId);
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.scrollTop = machine ? 0 : overviewScroll.current;
    if (machine) element.querySelector<HTMLButtonElement>(".dialog-header-back")?.focus({ preventScroll: true });
    else if (origin.current) {
      const focus = origin.current.isConnected ? origin.current : element.querySelector<HTMLButtonElement>(".fleet-machine");
      focus?.focus({ preventScroll: true });
      origin.current = null;
    }
  }, [machine?.id]);
  return <Dialog title={machine ? machine.name : uiText("机器概览", "Machine overview")} wide busy={false} elementRef={dialog}
    back={machine ? () => setSelectedId(undefined) : undefined} close={close}>
    <Suspense fallback={<p className="detail-empty">{uiText("正在打开概览…", "Opening overview…")}</p>}>
      <div hidden={Boolean(machine)}>
        <MachineFleet machines={machines} onInstall={onInstall} onDetails={(id, button) => {
          origin.current = button;
          overviewScroll.current = dialog.current?.scrollTop ?? 0;
          setSelectedId(id);
        }} />
      </div>
      {machine && renderDetails(machine.id)}
    </Suspense>
  </Dialog>;
}
