import { indentLess, indentMore, isolateHistory } from "@codemirror/commands";
import { EditorSelection, Transaction } from "@codemirror/state";
import type { Command, KeyBinding } from "@codemirror/view";
import { texFormatKeys, texIndentKeys } from "./overleaf-tex-shortcuts";

function balancedArgument(text: string) {
  let depth = 0;
  let inComment = false;
  for (let offset = 0; offset < text.length; offset++) {
    const char = text[offset];
    if (inComment) {
      if (char === "\n") inComment = false;
      continue;
    }
    if (char === "\\") {
      if (++offset === text.length) return false;
      continue;
    }
    if (char === "%") inComment = true;
    if (char === "{") depth++;
    if (char === "}" && --depth < 0) return false;
  }
  // A closing brace appended to an unterminated comment would be ignored.
  return depth === 0 && !inComment;
}

function toggleFormat(macro: string): Command {
  const opener = "\\" + macro + "{";
  return ({ state, dispatch }) => {
    if (state.readOnly) return false;
    const edit = state.changeByRange((selection) => {
      const { from, to } = selection;
      const selected = state.sliceDoc(from, to);
      const select = (start: number, length: number) => selection.anchor <= selection.head
        ? EditorSelection.range(start, start + length)
        : EditorSelection.range(start + length, start);

      if (selected.startsWith(opener) && selected.endsWith("}")) {
        const body = selected.slice(opener.length, -1);
        if (balancedArgument(body)) {
          return { changes: { from, to, insert: body }, range: select(from, body.length) };
        }
      }
      if (from >= opener.length && state.sliceDoc(from - opener.length, from) === opener &&
          state.sliceDoc(to, to + 1) === "}" && balancedArgument(selected)) {
        const start = from - opener.length;
        return { changes: { from: start, to: to + 1, insert: selected }, range: select(start, selected.length) };
      }
      if (!balancedArgument(selected)) return { range: selection };
      return { changes: { from, to, insert: opener + selected + "}" }, range: select(from + opener.length, selected.length) };
    });

    if (!edit.changes.empty) {
      dispatch(state.update(edit, { annotations: [Transaction.userEvent.of("input.format"), isolateHistory.of("full")], scrollIntoView: true }));
    }
    // An incomplete TeX group shouldn't fall through to a different shortcut.
    return true;
  };
}

export const texKeymap: readonly KeyBinding[] = [
  { key: texIndentKeys.key, run: indentMore },
  { key: texIndentKeys.shift, run: indentLess },
  ...texFormatKeys.map(({ key, macro }) => ({ key, run: toggleFormat(macro) })),
];
