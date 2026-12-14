import { closeSearchPanel, findNext, findPrevious, getSearchQuery, replaceAll, replaceNext,
  search, SearchQuery, selectMatches, setSearchQuery } from "@codemirror/search";
import { runScopeHandlers, type EditorView, type Panel, type ViewUpdate } from "@codemirror/view";
import { uiText as t } from "./ui-language";

const paths = {
  search: "m21 21-4.34-4.34 M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0",
  previous: "m18 15-6-6-6 6", next: "m6 9 6 6 6-6", close: "m18 6-12 12 M6 6l12 12",
  expand: "m9 18 6-6-6-6",
};

function icon(name: keyof typeof paths) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const [key, value] of Object.entries({ viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
    "stroke-width": "1.8", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) svg.setAttribute(key, value);
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("d", paths[name]);
  svg.append(path);
  return svg;
}

function button(label: string, action: () => void, content: string | SVGElement) {
  const element = document.createElement("button");
  element.type = "button";
  element.className = "overleaf-search-button";
  element.title = label;
  element.setAttribute("aria-label", label);
  element.append(content);
  element.onclick = action;
  return element;
}

function field(label: string, name: string) {
  const input = document.createElement("input");
  input.type = "text";
  input.name = name;
  input.placeholder = label;
  input.setAttribute("aria-label", label);
  input.setAttribute("form", "");
  input.autocomplete = "off";
  input.spellcheck = false;
  return input;
}

class TexSearchPanel implements Panel {
  readonly dom = document.createElement("div");
  readonly top = true;
  private query: SearchQuery;
  private find = field(t("查找", "Find"), "search");
  private replacement = field(t("替换为", "Replace with"), "replace");
  private status = document.createElement("span");
  private replaceRow = document.createElement("div");
  private expanded = false;
  private matches: { from: number; to: number }[] = [];
  private truncated = false;
  private options: { key: "caseSensitive" | "regexp" | "wholeWord"; button: HTMLButtonElement }[] = [];
  private actions: HTMLButtonElement[] = [];
  private replacements: HTMLButtonElement[] = [];
  private toggle: HTMLButtonElement;

  constructor(private view: EditorView) {
    this.query = getSearchQuery(view.state);
    this.dom.className = "overleaf-search";
    this.dom.setAttribute("role", "search");
    this.dom.setAttribute("aria-label", t("文档查找与替换", "Find and replace in document"));
    this.dom.onkeydown = (event) => {
      if (event.isComposing) return;
      if (runScopeHandlers(view, event, "search-panel")) event.preventDefault();
      else if (event.key === "Enter" && event.target === this.find) {
        event.preventDefault();
        (event.shiftKey ? findPrevious : findNext)(view);
      } else if (event.key === "Enter" && event.target === this.replacement) {
        event.preventDefault();
        if (!view.state.readOnly) replaceNext(view);
      }
    };
    const row = document.createElement("div");
    row.className = "overleaf-search-row";
    this.toggle = button(t("展开或收起替换", "Toggle replace"), () => {
      this.expanded = !this.expanded;
      this.refresh();
      view.requestMeasure();
    }, icon("expand"));
    this.toggle.classList.add("overleaf-search-toggle");
    const query = document.createElement("div");
    query.className = "overleaf-search-field";
    this.find.setAttribute("main-field", "true");
    query.append(icon("search"), this.find);
    const navigation = document.createElement("div");
    navigation.className = "overleaf-search-navigation";
    this.status.className = "overleaf-search-status";
    this.status.setAttribute("role", "status");
    this.status.setAttribute("aria-live", "polite");
    this.status.setAttribute("aria-atomic", "true");
    const previous = button(t("上一处 · Shift+Enter", "Previous match · Shift+Enter"), () => { findPrevious(view); }, icon("previous"));
    const next = button(t("下一处 · Enter", "Next match · Enter"), () => { findNext(view); }, icon("next"));
    this.actions.push(previous, next);
    navigation.append(this.status, previous, next);
    const close = button(t("关闭查找 · Esc", "Close search · Esc"), () => { closeSearchPanel(view); view.focus(); }, icon("close"));
    close.classList.add("overleaf-search-close");
    row.append(this.toggle, query, navigation, close);

    const options = document.createElement("div");
    options.className = "overleaf-search-options";
    for (const [key, label, content] of [
      ["caseSensitive", t("区分大小写", "Match case"), "Aa"],
      ["wholeWord", t("全字匹配", "Match whole word"), "ab"],
      ["regexp", t("正则表达式", "Regular expression"), ".*"],
    ] as const) {
      const option = button(label, () => {
        this.commit({ [key]: !this.query[key] });
      }, content);
      option.dataset.option = key;
      this.options.push({ key, button: option });
      options.append(option);
    }
    const all = button(t("选择全部匹配", "Select all matches"), () => { selectMatches(view); view.focus(); }, t("全选匹配", "Select all"));
    all.classList.add("overleaf-search-select");
    this.actions.push(all);
    options.append(all);

    this.replaceRow.className = "overleaf-search-replace";
    const replace = button(t("替换当前匹配", "Replace current match"), () => { replaceNext(view); }, t("替换", "Replace"));
    const replaceEvery = button(t("替换全部匹配", "Replace all matches"), () => { replaceAll(view); }, t("全部替换", "Replace all"));
    this.replacements.push(replace, replaceEvery);
    this.replaceRow.append(this.replacement, replace, replaceEvery);
    this.dom.append(row, options, this.replaceRow);
    for (const input of [this.find, this.replacement]) {
      input.oninput = (event) => { if (!(event as InputEvent).isComposing) this.commit(); };
      input.addEventListener("compositionend", () => this.commit());
    }
    this.refresh(true);
  }

  private commit(options: Partial<Pick<SearchQuery, "caseSensitive" | "regexp" | "wholeWord">> = {}) {
    const query = new SearchQuery({ search: this.find.value, replace: this.replacement.value,
      caseSensitive: this.query.caseSensitive, regexp: this.query.regexp, wholeWord: this.query.wholeWord,
      literal: this.query.literal, ...options });
    if (!query.eq(this.query)) this.view.dispatch({ effects: setSearchQuery.of(query) });
  }

  private refresh(rescan = false) {
    const query = this.query = getSearchQuery(this.view.state);
    if (this.find.value !== query.search) this.find.value = query.search;
    if (this.replacement.value !== query.replace) this.replacement.value = query.replace;
    if (rescan) {
      this.matches = [];
      this.truncated = false;
      if (query.valid) {
        const cursor = query.getCursor(this.view.state);
        for (let result = cursor.next(); !result.done; result = cursor.next()) {
          if (this.matches.length === 1000) { this.truncated = true; break; }
          this.matches.push({ from: result.value.from, to: result.value.to });
        }
      }
    }
    const selection = this.view.state.selection.main;
    const index = this.matches.findIndex(({ from, to }) => from === selection.from && to === selection.to);
    const invalid = Boolean(query.search && !query.valid);
    this.find.setAttribute("aria-invalid", String(invalid));
    this.dom.dataset.invalid = String(invalid);
    const total = this.matches.length + (this.truncated ? "+" : "");
    this.status.textContent = !query.search ? "" : invalid ? t("表达式无效", "Invalid pattern")
      : !this.matches.length ? t("无匹配", "No matches") : index >= 0 ? `${index + 1} / ${total}` : t(`${total} 处`, `${total} matches`);
    for (const { key, button } of this.options) button.setAttribute("aria-pressed", String(query[key]));
    for (const action of this.actions) action.disabled = !query.valid || !this.matches.length;
    const readOnly = this.view.state.readOnly;
    this.toggle.disabled = readOnly;
    this.toggle.setAttribute("aria-expanded", String(this.expanded && !readOnly));
    this.toggle.style.visibility = readOnly ? "hidden" : "";
    this.replaceRow.hidden = !this.expanded || readOnly;
    for (const action of this.replacements) action.disabled = readOnly || !query.valid || !this.matches.length;
  }

  update(update: ViewUpdate) {
    this.refresh(update.docChanged || !getSearchQuery(update.state).eq(this.query));
  }

  mount() { this.find.focus(); this.find.select(); }
}

export const texSearch = search({ top: true, createPanel: (view) => new TexSearchPanel(view) });
