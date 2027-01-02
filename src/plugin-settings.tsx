import { ArrowLeft, ChevronRight, type LucideIcon } from "lucide-react";
import { createContext, useContext, useLayoutEffect, useRef, type ReactNode, type Ref } from "react";
import { uiText } from "./ui-language";

export function PluginList({ children }: { children: ReactNode }) {
  return <div className="settings-content"><section className="plugin-list" aria-label={uiText("插件管理", "Manage plugins")}>
    {children}
  </section></div>;
}

export function PluginEntry({ name, status, icon: Icon, open, entry, action, disabled }: {
  name: string; status: string; icon: LucideIcon; open?: () => void; entry?: Ref<HTMLButtonElement>; action?: ReactNode; disabled?: boolean;
}) {
  const label = <><Icon className="plugin-entry-icon" aria-hidden="true" />
    <span className="plugin-entry-name"><strong>{name}</strong><small>{status}</small></span></>;
  return <div className="plugin-entry">
    {open ? <button ref={entry} type="button" className="plugin-entry-info" aria-label={name} disabled={disabled} onClick={open}>
      {label}<ChevronRight className="plugin-entry-arrow" aria-hidden="true" />
    </button> : <div className="plugin-entry-info">{label}</div>}
    {action}
  </div>;
}

// Mobile has one app bar. Its Up button, Escape and Android Back should pop the same page.
export const PluginNavigation = createContext<((entry: { back: () => void } | undefined) => void) | null>(null);

export function PluginDetail({ children, close }: { children: ReactNode; close: () => void }) {
  const register = useContext(PluginNavigation);
  const latest = useRef(close);
  latest.current = close;
  useLayoutEffect(() => {
    if (!register) return;
    register({ back: () => latest.current() });
    return () => register(undefined);
  }, [register]);
  const back = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => { back.current?.focus({ preventScroll: true }); }, []);
  if (register) return <div className="settings-content plugin-detail">{children}</div>;
  return <div className="settings-content" onKeyDown={(event) => {
    if (event.key === "Escape" && !event.defaultPrevented) { event.preventDefault(); event.stopPropagation(); close(); }
  }}>
    <div className="plugin-detail-nav">
      <button ref={back} type="button" className="text-button" onClick={close}>
        <ArrowLeft aria-hidden="true" />{uiText("返回插件列表", "Back to plugins")}
      </button>
    </div>
    {children}
  </div>;
}
