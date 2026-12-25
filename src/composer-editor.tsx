import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { matches, trigger } from "./composer-model";
import { uiText as t } from "./ui-language";

export type Choice = { label: string; detail?: string; insert?: string; action?: () => void };
export function templates(): Choice[] {
  return [
    { label: "/plan", insert: t("先梳理需求、风险与验证步骤，给出实施计划。", "Outline requirements, risks and verification steps before implementation.") },
    { label: "/review", insert: t("审查当前改动，按严重性列出问题、位置和缺失的测试。", "Review the current diff for regressions and missing tests. Include severity and locations.") },
    { label: "/commit", insert: t("检查当前变更，运行相关测试，只提交本次任务相关的文件。", "Check the diff, run relevant tests and commit only changes for this task.") },
  ];
}

export function Choices({ items, index, pick }: { items: Choice[]; index: number; pick: (item: Choice) => void }) {
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { list.current?.children[index]?.scrollIntoView({ block: "nearest" }); }, [index]);
  return <div ref={list} className="composer-menu">
    {items.map((item, i) => <button type="button" key={i} data-highlight={i === index}
      onMouseDown={event => event.preventDefault()} onClick={() => pick(item)} title={item.detail ?? item.insert}>
      <span>{item.label}</span><small>{item.detail ?? item.insert}</small>
    </button>)}
  </div>;
}

type Props = {
  text: string; change: (text: string) => void; input?: RefObject<HTMLTextAreaElement | null>;
  locked?: boolean; approval?: boolean; placeholder?: string; mentions: (query: string) => Choice[];
  onMention?: () => void; commands?: () => Choice[]; send?: (fill: boolean) => void; back?: () => void;
  history?: () => void; paste?: (images: File[]) => void; dismiss?: () => void;
};

export function ComposerEditor(props: Props) {
  const local = useRef<HTMLTextAreaElement>(null);
  const input = props.input ?? local;
  const composing = useRef(false);
  const [token, setToken] = useState<ReturnType<typeof trigger>>();
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (token?.kind === "@") props.onMention?.();
  }, [token?.kind]);
  const items = token && !props.locked
    ? (token.kind === "@" ? props.mentions(token.query) : (props.commands ?? templates)())
      .filter(item => matches(item.label + " " + (item.detail || ""), token.query)).slice(0, 40) : [];
  useLayoutEffect(() => {
    const el = input.current!;
    el.style.height = "auto";
    el.style.height = el.scrollHeight + "px";
  }, [props.text, input]);
  function suggest(el: HTMLTextAreaElement) {
    setIndex(0);
    setToken(!composing.current && el.selectionStart === el.selectionEnd ? trigger(el.value, el.selectionStart) : undefined);
  }
  function pick(item: Choice) {
    if (!token || composing.current || input.current?.value !== props.text) return;
    const insert = item.insert ? item.insert + " " : "";
    const before = props.text.slice(0, token.start) + insert;
    props.change(before + props.text.slice(token.end));
    setToken(undefined);
    item.action?.();
    if (!item.action) requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(before.length, before.length);
    });
  }
  return <div className="composer-editor">
    {items.length > 0 && <Choices items={items} index={index} pick={pick} />}
    <textarea ref={input} className={props.approval ? "tied-message-draft" : "composer-input"}
      rows={props.approval ? 3 : 1} autoFocus={props.approval} value={props.text} readOnly={props.locked}
      placeholder={props.placeholder} aria-label={props.approval ? t("批准前编辑任务", "Edit the task before approving") : t("会话输入框", "Session input")}
      onChange={e => { props.change(e.currentTarget.value); suggest(e.currentTarget); }}
      onClick={e => suggest(e.currentTarget)} onFocus={props.dismiss}
      onBlur={e => { if (!e.relatedTarget?.closest(".composer-menu")) setToken(undefined); }}
      onCompositionStart={() => { composing.current = true; setToken(undefined); }}
      onCompositionEnd={e => { composing.current = false; suggest(e.currentTarget); }}
      onPaste={e => {
        const files = Array.from(e.clipboardData.files);
        if (files.length && props.paste) { e.preventDefault(); props.paste(files); }
      }}
      onKeyDown={e => {
        if (composing.current || e.nativeEvent.isComposing || e.keyCode === 229 || props.locked) return;
        if (e.key === "Escape") {
          e.preventDefault(); e.stopPropagation();
          if (items.length) setToken(undefined); else props.back?.();
          return;
        }
        if (items.length && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault(); setIndex((index + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length); return;
          }
          if (e.key === "Tab" || e.key === "Enter") {
            e.preventDefault(); if (!e.repeat) pick(items[index] ?? items[0]); return;
          }
        }
        if (e.key === "Enter" && props.send && !e.shiftKey && !e.altKey) {
          e.preventDefault(); setToken(undefined);
          if (!e.repeat) props.send(e.metaKey || e.ctrlKey);
        } else if (e.key === "ArrowUp" && !props.text && props.history) {
          e.preventDefault(); props.history();
        } else if (e.key.startsWith("Arrow") || ["Home", "End"].includes(e.key)) setToken(undefined);
      }} />
  </div>;
}
