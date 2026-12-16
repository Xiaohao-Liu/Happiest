import { StreamLanguage, type StreamParser } from "@codemirror/language";
import { c, cpp, csharp, java, kotlin } from "@codemirror/legacy-modes/mode/clike";
import { cmake } from "@codemirror/legacy-modes/mode/cmake";
import { css, sCSS } from "@codemirror/legacy-modes/mode/css";
import { dockerFile } from "@codemirror/legacy-modes/mode/dockerfile";
import { go } from "@codemirror/legacy-modes/mode/go";
import { javascript, json, typescript } from "@codemirror/legacy-modes/mode/javascript";
import { python } from "@codemirror/legacy-modes/mode/python";
import { ruby } from "@codemirror/legacy-modes/mode/ruby";
import { rust } from "@codemirror/legacy-modes/mode/rust";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import { standardSQL } from "@codemirror/legacy-modes/mode/sql";
import { stex } from "@codemirror/legacy-modes/mode/stex";
import { swift } from "@codemirror/legacy-modes/mode/swift";
import { toml } from "@codemirror/legacy-modes/mode/toml";
import { xml } from "@codemirror/legacy-modes/mode/xml";
import { yaml } from "@codemirror/legacy-modes/mode/yaml";
import { highlightTree, tagHighlighter, tags } from "@lezer/highlight";
import { useMemo, type ReactNode } from "react";
import "./code-file-preview.css";

const parsers: Record<string, StreamParser<unknown>> = {
  c, cpp, csharp, java, kotlin, cmake, css, scss: sCSS, docker: dockerFile,
  go, javascript, json, typescript, python, ruby, rust, shell, sql: standardSQL,
  tex: stex, swift, toml, xml, yaml,
};
const styles = tagHighlighter([
  { tag: [tags.keyword, tags.tagName, tags.typeName], class: "code-keyword" },
  { tag: [tags.string, tags.regexp], class: "code-string" },
  { tag: [tags.number, tags.atom, tags.bool], class: "code-number" },
  { tag: [tags.comment, tags.meta], class: "code-comment" },
  { tag: [tags.propertyName, tags.function(tags.variableName)], class: "code-name" },
]);

export default function CodeFilePreview({ text, language }: { text: string; language: string }) {
  const pieces = useMemo(() => {
    const parser = parsers[language];
    if (!parser) return text;
    const tree = StreamLanguage.define(parser).parser.parse(text);
    const pieces: ReactNode[] = [];
    let cursor = 0;
    highlightTree(tree, styles, (from, to, style) => {
      if (from > cursor) pieces.push(text.slice(cursor, from));
      pieces.push(<span key={from} className={style}>{text.slice(from, to)}</span>);
      cursor = to;
    });
    if (cursor < text.length) pieces.push(text.slice(cursor));
    return pieces;
  }, [text, language]);
  return <pre className="preview-text preview-code"><code>{pieces}</code></pre>;
}
