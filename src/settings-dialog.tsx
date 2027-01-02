import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Dialog } from "./dialog";
import { settingsPages, type SettingsPage } from "./jump-places";
import { endpointId, machineName, type Profile } from "./machines";
import { SettingsNav } from "./setting-controls";
import { uiText } from "./ui-language";
import { mobileClient } from "./native";
import { PhoneSettings, type PhoneSettingsSummary, type SettingsDestination } from "./phone-settings";
export type { SettingsDestination } from "./phone-settings";

type MachineTab = "files" | "forwarding";
type Inspect = (profile: Profile, tab?: MachineTab) => void;

export function SettingsDialog({ page, select, update, close, machines, details, children, summary }: {
  page: SettingsPage | "index"; select: (page: SettingsDestination) => void; update: boolean; close: () => void;
  summary: PhoneSettingsSummary;
  machines: Profile[]; details: (profile: Profile, close: () => void, tab?: MachineTab) => ReactNode;
  children: (inspect: Inspect) => ReactNode;
}) {
  const [target, setTarget] = useState<{ id: string; tab?: MachineTab }>();
  const profile = machines.find(machine => endpointId(machine) === target?.id);
  const dialog = useRef<HTMLDialogElement>(null);
  const origin = useRef<HTMLElement | null>(null);
  const inspect: Inspect = (machine, tab) => {
    origin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setTarget({ id: endpointId(machine), tab });
  };
  useLayoutEffect(() => {
    if (!dialog.current) return;
    if (target && !profile) setTarget(undefined);
    if (profile) {
      dialog.current.scrollTop = 0;
      dialog.current.querySelector<HTMLButtonElement>(".dialog-header-back")?.focus({ preventScroll: true });
    } else if (origin.current) {
      const source = origin.current.getClientRects().length && !origin.current.matches(":disabled") ? origin.current
        : dialog.current.querySelector<HTMLElement>('.settings-nav [aria-pressed="true"], .dialog-header-back, [data-settings-page][aria-current="page"]');
      source?.focus({ preventScroll: true });
      origin.current = null;
    }
  }, [target, profile?.host]);

  if (mobileClient) return <PhoneSettings dialog={dialog} page={page} select={select} close={close} update={update} summary={summary}
    machine={profile && { title: machineName(profile), back: () => setTarget(undefined), content: details(profile, close, target?.tab) }}>
    {children(inspect)}
  </PhoneSettings>;
  return <Dialog elementRef={dialog} title={profile ? machineName(profile) : uiText("设置", "Settings")} busy={false}
    settings={!profile} wide={!!profile} back={profile ? () => setTarget(undefined) : undefined} close={close}>
    <div className="settings-pages" hidden={!!profile}>
      <SettingsNav label={uiText("设置分类", "Settings categories")} value={page}>
        {settingsPages().map(([key, zh, en]) => <button type="button" key={key} aria-pressed={page === key}
          tabIndex={page === key ? 0 : -1} onClick={() => select(key)}>
          {uiText(zh, en)}{key === "sync" && update && <span className="completion-dot" aria-label={uiText("有可用更新", "Update available")} />}
        </button>)}
      </SettingsNav>
      <div className="settings-body" key={page}>{children(inspect)}</div>
    </div>
    {profile && details(profile, close, target?.tab)}
  </Dialog>;
}
