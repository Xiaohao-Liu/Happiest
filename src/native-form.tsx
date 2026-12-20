import { isTauri } from "@tauri-apps/api/core";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { invoke, mobileClient } from "./native";
import { uiText } from "./ui-language";

type Field = { label: string; value: string; placeholder: string; limit: number };
type Response = { cancelled?: boolean; values?: string[] };
type Props = {
  title: string; hint: string; fields: Field[]; web?: boolean; submit?: string;
  save: (values: string[]) => void | false; cancel: () => void; children: ReactNode;
};

/** Own one sheet per mounted edit. Keep the original form available on older Macs. */
export function NativeForm(props: Props) {
  const [fallback, setFallback] = useState(() => mobileClient || !isTauri() || !navigator.platform.startsWith("Mac"));
  const latest = useRef(props);
  latest.current = props;
  useEffect(() => {
    if (fallback) return;
    let active = true;
    // StrictMode can mount and immediately dispose the first effect.
    queueMicrotask(async () => {
      if (!active) return;
      const { title, hint, fields, web = false, submit = uiText("保存", "Save") } = latest.current;
      const request = { title, hint, fields, web, submit, cancel: uiText("取消", "Cancel"),
        dark: document.documentElement.dataset.theme === "dark" };
      const result = await invoke<Response | null>("mac_form", { request }).catch(() => null);
      if (!active) return;
      if (result?.cancelled) { latest.current.cancel(); return; }
      const values = result?.values;
      if (!Array.isArray(values) || values.length !== fields.length ||
          values.some((v, i) => typeof v !== "string" || v.length > fields[i].limit) ||
          latest.current.save(values) === false) setFallback(true);
    });
    return () => { active = false; };
  }, [fallback]);
  return fallback ? props.children : null;
}
