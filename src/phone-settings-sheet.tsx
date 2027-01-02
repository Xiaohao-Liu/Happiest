import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Dialog } from "./dialog";

// Leave focus on the trigger before opening. Closing while still mounted lets the
// WebView restore it after Back, Escape, cancellation and successful submission.
export function PhoneSettingsSheet({ title, name, busy = false, close, children }: {
  title: string; name: string; busy?: boolean; close: () => void; children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    return () => element?.close();
  }, []);
  return <div className={"phone-settings-sheet " + name}>
    <Dialog elementRef={dialog} title={title} busy={busy} cancel={close} close={close}>{children}</Dialog>
  </div>;
}
