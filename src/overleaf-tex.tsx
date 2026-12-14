import { basicSetup } from "codemirror";
import { autocompletion, type CompletionContext } from "@codemirror/autocomplete";
import { Compartment, EditorState, Prec } from "@codemirror/state";
import { Decoration, EditorView, keymap, lineNumbers, WidgetType } from "@codemirror/view";
import { bracketMatching, foldService, HighlightStyle, indentService, StreamLanguage, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import { stex } from "@codemirror/legacy-modes/mode/stex";
import { useEffect, useLayoutEffect, useRef } from "react";

const commands = ["documentclass{}", "usepackage{}", "begin{}", "end{}", "section{}", "subsection{}", "label{}", "ref{}", "eqref{}",
  "cite{}", "textbf{}", "emph{}", "underline{}", "includegraphics{}", "input{}", "include{}", "newcommand{}", "bibliography{}", "caption{}", "item"];
const environments = ["document", "abstract", "figure", "table", "tabular", "itemize", "enumerate", "equation", "align", "proof", "theorem", "verbatim"];
import type { Index } from "./overleaf-tex-index";
import { texKeymap } from "./overleaf-tex-keymap";
import { texSearch } from "./overleaf-tex-search";
import { textChange, type OverleafCursor } from "./overleaf-live-text";
import type { WordMark } from "./overleaf-word-diff";

const texHighlighting = syntaxHighlighting(HighlightStyle.define([
  { tag: [tags.keyword, tags.name, tags.tagName, tags.function(tags.name)], color: "var(--accent)" },
  { tag: [tags.string, tags.special(tags.string), tags.link], color: "var(--online)" },
  { tag: [tags.number, tags.atom, tags.operator], color: "var(--warning)" },
  { tag: [tags.comment, tags.meta], color: "var(--muted)", fontStyle: "italic" },
  { tag: tags.invalid, color: "var(--danger)", textDecoration: "underline" },
  { tag: tags.heading, color: "var(--accent)", fontWeight: "600" },
]));

function editorTheme(dark: boolean) {
  return EditorView.theme({
    "&": { color: "var(--fg)", backgroundColor: "var(--canvas)" },
    ".cm-gutters": { color: "var(--muted)", backgroundColor: "var(--toolbar)", borderColor: "var(--edge)" },
    // The active line sits above CodeMirror's selection layer.
    ".cm-activeLine": { backgroundColor: "color-mix(in srgb, var(--accent) 7%, transparent)" },
    ".cm-activeLineGutter": { backgroundColor: "var(--surface)" },
    ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--fg)" },
    ".cm-content": { caretColor: "var(--fg)" },
    ".cm-selectionLayer .cm-selectionBackground": {
      backgroundColor: "color-mix(in srgb, var(--accent) 18%, var(--canvas))",
    },
    "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground": {
      backgroundColor: "color-mix(in srgb, var(--accent) 34%, var(--canvas))",
    },
    ".cm-panels, .cm-tooltip": { color: "var(--fg)", backgroundColor: "var(--toolbar)", borderColor: "var(--edge)" },
    ".cm-tooltip-autocomplete > ul > li[aria-selected]": { color: "var(--fg)", backgroundColor: "var(--selected-bg)" },
    ".cm-textfield": { color: "var(--fg)", backgroundColor: "var(--input)", borderColor: "var(--edge-strong)" },
    ".cm-searchMatch": { backgroundColor: "var(--warning-bg)", outline: "1px solid var(--warning-edge)" },
  }, { dark });
}

function complete(context: CompletionContext, indexes: Iterable<Index>, paths: string[]) {
  const argument = context.matchBefore(/\\(?:begin|end|[\w]*ref|[\w]*cite[\w]*|input|include|includegraphics)(?:\[[^\]]*\])?\{[^{}\n]*/);
  let choices: string[];
  let from: number;
  if (argument) {
    const name = argument.text.match(/^\\(\w+)/)?.[1]?.toLowerCase() ?? "";
    const content = argument.text.slice(argument.text.indexOf("{") + 1);
    const tail = content.slice(content.lastIndexOf(",") + 1).trimStart();
    from = context.pos - tail.length;
    choices = name === "begin" || name === "end" ? environments : name.includes("ref")
      ? [...indexes].flatMap((index) => index.labels) : name.includes("cite") ? [...indexes].flatMap((index) => index.cites) : paths;
  } else {
    const command = context.matchBefore(/\\[A-Za-z]*/);
    if (!command) return null;
    from = command.from + 1;
    choices = [...commands, ...[...indexes].flatMap((index) => index.macros)];
  }
  return { from, options: [...new Set(choices)].slice(0, 5000).map((label) => ({
    label,
    apply: !argument && label.endsWith("{}") ? (view: EditorView, _: unknown, start: number, end: number) => {
      view.dispatch({ changes: { from: start, to: end, insert: label }, selection: { anchor: start + label.length - 1 } });
    } : undefined,
  })) };
}

class CollaboratorCaret extends WidgetType {
  constructor(private readonly name: string, private readonly color: number) { super(); }
  eq(other: CollaboratorCaret) { return other.name === this.name && other.color === this.color; }
  toDOM() {
    const marker = document.createElement("span");
    marker.className = "overleaf-collaborator-caret";
    marker.dataset.color = String(this.color);
    marker.title = this.name;
    const label = document.createElement("span");
    label.textContent = this.name;
    marker.append(label);
    return marker;
  }
}

export type TexDraft = { text: string; clean: string; version: string; anchor?: number; head?: number; scroll?: number };
function editability(readOnly: boolean) {
  return [EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly),
    EditorView.contentAttributes.of(readOnly ? { "aria-readonly": "true", tabindex: "0" } : {})];
}

function wordDecorations(marks: readonly WordMark[]) {
  return EditorView.decorations.of(Decoration.set(marks.map(({ kind, from, to }) =>
    Decoration.mark({ class: "overleaf-word-" + kind }).range(from, to))));
}

export function TexEditor({ draft, revision, paths, indexes, onDraft, onSave, dark, readOnly = false,
  cursors, onCursor, label, firstLine = 1, autoFocus = false, marks }: {
  draft: TexDraft; revision?: number; paths: string[]; indexes: Map<string, Index>;
  onDraft?: (value: TexDraft) => void; onSave?: () => void; dark: boolean;
  readOnly?: boolean; cursors?: OverleafCursor[]; onCursor?: (row: number, column: number) => void;
  label?: string; firstLine?: number; autoFocus?: boolean; marks?: readonly WordMark[];
}) {
  const element = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView | null>(null);
  const theme = useRef(new Compartment());
  const collaboration = useRef(new Compartment());
  const editing = useRef(new Compartment());
  const comparison = useRef(new Compartment());
  const cursorTimer = useRef<number | undefined>(undefined);
  const current = useRef({ draft, paths, indexes, onDraft, onSave, dark, onCursor });
  current.current = { draft, paths, indexes, onDraft, onSave, dark, onCursor };
  useLayoutEffect(() => {
    if (!element.current) return;
    const initial = current.current.draft;
    const anchor = Math.min(initial.anchor ?? 0, initial.text.length);
    const head = Math.min(initial.head ?? anchor, initial.text.length);
    const view = new EditorView({
      parent: element.current,
      state: EditorState.create({ doc: initial.text, selection: { anchor, head }, extensions: [
        basicSetup, texSearch, Prec.highest(keymap.of(texKeymap)), EditorView.lineWrapping, StreamLanguage.define(stex), bracketMatching(), texHighlighting,
        editing.current.of(editability(readOnly)),
        comparison.current.of([]),
        label ? EditorView.contentAttributes.of({ "aria-label": label }) : [],
        firstLine > 1 ? lineNumbers({ formatNumber: (line) => String(firstLine + line - 1) }) : [],
        indentService.of((context, position) => {
          const previous = context.state.doc.lineAt(Math.max(0, position - 1));
          const currentLine = context.state.doc.lineAt(position);
          const indentation = previous.text.match(/^ */)?.[0].length ?? 0;
          return Math.max(0, indentation + (/\\begin\{/.test(previous.text) ? context.unit : 0) - (/^\s*\\end\{/.test(currentLine.text) ? context.unit : 0));
        }),
        foldService.of((state, _start, end) => {
          const line = state.doc.lineAt(end);
          const environment = line.text.match(/\\begin\{([^{}]+)\}/)?.[1];
          if (!environment) return null;
          const opening = "\\begin{" + environment + "}";
          const closing = "\\end{" + environment + "}";
          let depth = 1;
          for (let number = line.number + 1; number <= state.doc.lines; number++) {
            const candidate = state.doc.line(number);
            if (candidate.text.includes(opening)) depth++;
            if (candidate.text.includes(closing) && --depth === 0) return { from: end, to: candidate.from - 1 };
          }
          return null;
        }),
        theme.current.of(editorTheme(current.current.dark)),
        autocompletion({ override: [(context) => complete(context, current.current.indexes.values(), current.current.paths)] }),
        collaboration.current.of(EditorView.decorations.of(Decoration.none)),
        keymap.of(["Mod-s", "Ctrl-s"].map((key) => ({
          key, preventDefault: true, run: () => {
            if (!current.current.onSave) return false;
            current.current.onSave();
            return true;
          },
        }))),
        EditorView.updateListener.of((update) => {
          if (update.focusChanged || update.selectionSet || update.docChanged) {
            window.clearTimeout(cursorTimer.current);
            if (view.hasFocus) cursorTimer.current = window.setTimeout(() => {
              const head = view.state.selection.main.head;
              const line = view.state.doc.lineAt(head);
              current.current.onCursor?.(line.number - 1, head - line.from);
            }, 110);
          }
          if (!update.docChanged && !update.selectionSet) return;
          const { anchor, head } = update.state.selection.main;
          current.current.onDraft?.({ ...current.current.draft, text: update.state.doc.toString(), anchor, head, scroll: view.scrollDOM.scrollTop });
        }),
      ] }),
    });
    editor.current = view;
    const scroll = () => {
      if (!view.scrollDOM.clientHeight) return;
      const { anchor, head } = view.state.selection.main;
      current.current.onDraft?.({ ...current.current.draft, text: view.state.doc.toString(), anchor, head, scroll: view.scrollDOM.scrollTop });
    };
    view.scrollDOM.scrollTop = initial.scroll ?? 0;
    if (autoFocus) view.focus();
    view.scrollDOM.addEventListener("scroll", scroll);
    return () => { window.clearTimeout(cursorTimer.current); view.scrollDOM.removeEventListener("scroll", scroll); view.destroy(); editor.current = null; };
  }, []);
  useEffect(() => {
    editor.current?.dispatch({ effects: editing.current.reconfigure(editability(readOnly)) });
  }, [readOnly]);
  useEffect(() => {
    editor.current?.dispatch({ effects: theme.current.reconfigure(editorTheme(dark)) });
  }, [dark]);
  useEffect(() => {
    const view = editor.current;
    if (view && view.state.doc.toString() !== draft.text) {
      const change = textChange(view.state.doc.toString(), draft.text);
      view.dispatch({ changes: change });
    }
  }, [draft]);
  useEffect(() => {
    if (!marks) return;
    editor.current?.dispatch({ effects: comparison.current.reconfigure(wordDecorations(marks)) });
  }, [marks, draft.text]);
  useEffect(() => {
    const view = editor.current;
    if (!view) return;
    const decorations = (cursors ?? []).flatMap((cursor) => {
      if (cursor.row < 0 || cursor.row >= view.state.doc.lines || cursor.column < 0) return [];
      const line = view.state.doc.line(cursor.row + 1);
      const position = Math.min(line.to, line.from + cursor.column);
      const color = Array.from(cursor.id).reduce((hash, character) => (hash * 31 + character.charCodeAt(0)) >>> 0, 0) % 4;
      return [Decoration.widget({ widget: new CollaboratorCaret(cursor.name, color), side: 1 }).range(position)];
    });
    view.dispatch({ effects: collaboration.current.reconfigure(EditorView.decorations.of(Decoration.set(decorations, true))) });
  }, [cursors, draft.text]);
  useEffect(() => {
    const view = editor.current;
    if (!view || revision === undefined || draft.anchor === undefined) return;
    const anchor = Math.min(draft.anchor, view.state.doc.length);
    view.dispatch({ selection: { anchor }, scrollIntoView: true });
    view.focus();
  }, [revision]);
  return <div className="overleaf-tex" ref={element} />;
}
