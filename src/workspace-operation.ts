import type { RefObject } from "react";
import { uiText } from "./ui-language";

export async function runWorkspaceOperation(operation: () => Promise<unknown>, {
  busy, revision, setBusy, report,
}: {
  busy: RefObject<boolean>; revision: RefObject<number>;
  setBusy: (value: boolean) => void; report: (error?: unknown) => void;
}, propagate = false) {
  if (busy.current) {
    if (propagate) throw new Error(uiText("另一个会话操作仍在进行。", "Another session operation is in progress."));
    return;
  }
  busy.current = true;
  revision.current += 1;
  setBusy(true);
  report();
  try {
    await operation();
  } catch (error) {
    if (propagate) throw error;
    report(error);
  } finally {
    busy.current = false;
    setBusy(false);
  }
}
