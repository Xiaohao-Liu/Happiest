# UI coverage review (T-4)

Independent, read-only check of every Happiest UI entry point, for the UI unification room (T-1). Reviewed version: the **working tree at 0.4.9** (`package.json`), including uncommitted dev changes, on 2026-12-26. Git HEAD is `d152e99` (0.4.6) and is the committed base only. No code, commits or builds were made for this review. Every source file named below was confirmed to exist in that working tree.

Use it in two ways:
1. **Coverage list.** Every page and state that the UI spec (T-2) and the architecture review (T-3) must cover, with its source file.
2. **Delivery bar.** What a design deliverable must contain before it can be implemented page by page.

## 1. Inventory facts

- **Size:** 24,205 lines across 105 `.tsx` files. `src/main.tsx` alone is 4,542 lines, which equals its `mainLineLimit` in `rule-baseline.json`, and holds most routing and dialog state.
- **Styles:** 20 CSS files. Shared tokens live in `src/style.css` (112 custom properties).
  - `scripts/check-rules.mjs` with `scripts/rule-baseline.json` enforces token use, and the baseline records the remaining exceptions.
  - `style.css` has 97 hex literals. 76 are token definitions (`--name: #…`), which is correct. **21 are hard-coded values outside token declarations.** No other CSS file has hex values outside token declarations.
- **Page routes:**
  - Settings pages: `SettingsPage` in `src/jump-places.tsx:9`.
  - Tied settings tabs: `TiedSettingsTab` in `src/tied-settings.tsx:17`.
  - Remote details tabs: `DetailsTab` in `src/remote-details.tsx:94`.
  - Tied Room tabs: `Tab` in `src/tied-room-panel.tsx:68`.
- **Existing capture tooling:**
  - `scripts/test-space-workspaces.mjs` is a headless Chrome test with seeded fixtures. `scripts/test-design-capture.mjs` and `scripts/test-preview-snapshot.swift` are also available.
  - **Today's screenshot set (Audit2, 2026-12-26):** `dist-mobile/reviews/ui-audit-2026-12-26/`, with 106 files in `workspaces/`, 27 in `preview/` and 13 in `room/`. Audit2 reports that the Room and preview runs passed; the workspace run was still in progress at the time of this review.

## 2. Page and state checklist

Mark each row ✅ only when the spec has a screenshot or mock **and** written rules for it, in light and dark themes.

### 2.1 Shell and navigation
| Item | Source | States to cover |
|---|---|---|
| Sidebar rail, toolbar, activity | `sidebar-rail.tsx`, `sidebar-toolbar.tsx`, `sidebar-activity.tsx`, `sidebar-reveal.ts` | collapsed / revealed, unread badge, attention, drag |
| Space switcher and settings | `space-switcher.tsx`, `space-settings.tsx`, `space-quotas.tsx` | many Spaces overflow, quota unknown / expired |
| Desktop island, dock, panel resize | `desktop.tsx`, `desktop.css`, `panel-resize.tsx` | divider centred (0.4.6), min / max widths |
| Jump search, session search | `jump-places.tsx`, `jump-search.ts`, `session-search.tsx` | no results, long names |
| Multi-window | `multi-window.tsx` | secondary window chrome |
| Dialog base | `dialog.tsx`, `native-form.tsx`, `select-field.tsx`, `setting-controls.tsx` | focus, error text, disabled |

### 2.2 Sessions and terminal
| Item | Source | States |
|---|---|---|
| Terminal deck and tools | `terminal-deck.tsx`, `terminal-tools.tsx`, `terminal-clipboard.tsx` | connecting, disconnected, read-only mirror |
| Session dialogs, actions, history, archives, rotation | `session-dialogs.tsx`, `session-actions.tsx`, `session-history.tsx`, `session-archives.tsx`, `session-rotation.tsx`, `session-management.tsx` | empty history, delete confirm, busy |
| Agent choice, usage, logos | `session-agent-choices.tsx`, `agent-usage.tsx`, `agent-logo.tsx` | limits unknown / exhausted |
| Outputs panel, ID copy, pins | `session-outputs-panel.tsx`, `session-id-copy.tsx` | empty |
| tmux install | `tmux-install-panel.tsx` | missing, installing, failed |

### 2.3 Machines and remote
| Item | Source | States |
|---|---|---|
| Machine form, options, groups, overview | `machine-connection-form.tsx`, `machine-connection-options.tsx`, `machine-group-settings.tsx`, `machine-overview-dialog.tsx` | validation errors, offline host |
| Remote details: status / files / recent / forwarding / link | `remote-details.tsx` (1,105 lines, 18 state classes) | each tab: loading, empty, error |
| Ports, Tailscale, nearby Macs | `port-forwards.tsx`, `port-links.tsx`, `tailscale-devices.tsx` | none found |
| LAN sync and pairing | `lan-sync.tsx` | unpaired, pairing, background sync off |

### 2.4 Settings, all sub-pages (`SettingsPage`)
`general`, `sessions`, `machines`, `sync`, `plugins`, `skills` (`skills-settings.tsx`), `shortcuts` (`workbench-shortcuts.tsx`), `about` (`about-settings.tsx`), plus `workbench-settings.tsx`. Each page needs a default layout, a long-content layout and a narrow-window layout.

### 2.5 Plugins (`plugin-settings.tsx`, `PluginEntry`)
| Plugin | Source | States |
|---|---|---|
| Todos | `todos*.tsx`, `todos.css` | desktop island, Overview, phone, calendar, writer |
| Very Happy | `very-happy.tsx`, `very-happy-pairing.ts` | signed out, signing in, network error, reconnecting |
| Overleaf | `overleaf-*.tsx`, `overleaf.css`, `overleaf-pdf-design.css` | settings, file manager, TeX editor, PDF reader and marks, review |
| Dia browser | `dia-browser.tsx` | not installed (未安装), installed, local HTML access |
| Experiments, autopilot | `experiments.tsx`, `autopilot.tsx` | idle, running, failed |
The plugin row pattern (installed / not installed / disabled / with action) must be specified once and reused.

### 2.6 Tied
| Item | Source | States |
|---|---|---|
| Tied settings tabs: collaboration / external / hosts / shared / inbox | `tied-settings.tsx`, `tied-external.tsx`, `tied-hosts.tsx` | empty inbox, host unreachable |
| Board, graph, monitor, organize, spawn | `tied-board.tsx`, `tied-graph.tsx`, `tied-monitor.tsx`, `tied-organize.tsx`, `tied-spawn.tsx` | large DAG, no members |
| **Tied Room**: tasks / feed / notes / settings, canvas, cards, controls, open | `tied-room-panel.tsx`, `tied-room-view.tsx`, `tied-room-canvas.tsx`, `tied-room-cards.tsx`, `tied-room-controls.tsx`, `tied-room-open.tsx`, `tied-room.css` | every card kind (confirm, choose, questions, checklist, verdicts, compare), task statuses todo / in_progress / in_review / blocked / done |
| **Approvals and manual fill** | `main.tsx` (29 approval sites), `tied-spawn.tsx`, `session-tied-fields.tsx`, `decisions.tsx`, `tied-bridge-risk.ts` | pending, risky (bridge risk), refused and retried, relaying files (0.4.6), read-only target |

### 2.7 Previews and design
| Item | Source | States |
|---|---|---|
| **Standalone preview** (separate browser) | `web-preview.tsx` (17 standalone refs), `overview.tsx`, `html-page.ts` | child WebViews present, notes kept across workbenches |
| Design mode, annotations, target picker | `preview-design.tsx`, `preview-annotation-notes.tsx`, `design-target-picker.tsx`, `note-acceptance.tsx` | compact comparison controls, no target |
| File previews | `code-file-preview.tsx`, `markdown-preview.tsx`, `mermaid-preview.tsx`, `pdf-preview.tsx` | large file, unsupported, render error |
| Review panel and diff | `review-panel.tsx`, `review.css` | no changes, conflict |

### 2.8 Overview
`overview.tsx`, `overview-agenda.tsx`, `overview-brief.tsx`, `overview-metrics.tsx`, `overview-resources.tsx`, `overview-ignore.tsx`, `archive-dashboard.tsx`: empty workspace, many projects, metrics unknown.

### 2.9 Mobile and HD
| Item | Source | States |
|---|---|---|
| Phone workbench | `phone-workbench.tsx`, `phone-workbench.css`, `phone-workspace.ts` | portrait, landscape, keyboard open (`terminal-ime.ts`), back navigation (`back-navigation.ts`) |
| HD / tablet overlay | `main.tsx` (HD screen), `workbench-settings.tsx` | file / preview over terminal, Back returns to terminal |
| Device corners | `android-corners.tsx`, `android-window.ts` | auto (bottom edge in portrait, right edge in landscape), custom, insets |
| Read-only mirror scaling | `phone-workbench.tsx` | fit vs actual size |

### 2.10 Cross-cutting states, needed on every page above
- **Loading:** skeleton or spinner. `async-feedback.tsx` is the shared candidate.
- **Empty:** text and an action.
- **Error:** inline vs toast, plus retry.
- **Disabled and busy.**
- **Offline / reconnecting.**
- **Long text and truncation:** `directory-label-view.tsx`.
- **Language:** Chinese and English (`ui-language.ts`, `uiText`).
- **Themes:** light and dark, plus the Space tint.
- **Accessibility:** focus ring, keyboard shortcuts, aria labels.

## 3. Gaps found

1. **Approvals have no single source.** Approval UI is spread across `main.tsx`, `tied-spawn.tsx`, `decisions.tsx` and `session-tied-fields.tsx`. The spec needs one approval / manual-fill component family before restyling.
2. **State classes are ad hoc.** Empty, loading and error states use per-file class names: 18 in `remote-details.tsx`, 10 in `main.tsx`, 6 in `overleaf-workspace.tsx`. No shared empty / loading / error component exists apart from `async-feedback.tsx`.
3. **21 hard-coded colours remain.** All are in `style.css`, outside token declarations; the 76 token definitions are not defects. The spec must map each of the 21 to a semantic token and lower `rule-baseline.json` to match.
4. **Recently removed memory UI.** Hindsight and the memory panel were removed in 0.4.6. The spec must not include them, and any leftover CSS should be listed for deletion.
5. **Screenshots need mapping to the checklist.** The same-day set in `dist-mobile/reviews/ui-audit-2026-12-26/` covers a lot of ground, judged by file name:
   - Room tabs in both languages and themes (`room/`), and design preview (`preview/`).
   - Manual fill and relay: `tied-manual-filled`, `tied-relay`.
   - HD: `hd-files`, `hd-preview`, `hd-narrow-preview`.
   - Android: corners, mirror fit, compact and comfortable density.
   - Experiments, Overleaf (including `overleaf-approval`), Tailscale states, and Very Happy network states.

   Not found by name: settings sub-pages other than `light-settings`, the plugin list, Dia, tmux install, remote-details tabs, and generic loading and error states. Use this set as the "before" baseline, and tie each §2 row to a named screenshot.
6. **`main.tsx` concentration.** Routing, settings, approvals and HD live in one 4,542-line file. A per-page rollout needs these split along the sections above, as AGENTS.md's line budget asks.
7. **Mobile and HD in a desktop-first spec.** Phone, HD and corner rules must be first-class sections, not footnotes.

## 4. Delivery bar for the UI spec (T-2 / T-3)

A deliverable is implementable page by page only if it has all of these:
- [ ] **Token sheet:** colour, type scale, spacing, radius, elevation and motion. Light and dark values, mapped to the existing `style.css` variables, renamed where needed.
- [ ] **Component catalogue:** button, icon button, input, select, toggle, list row, plugin row, tab, dialog, card (including every Tied card kind), toast, badge, empty / loading / error blocks. Each with variants and states.
- [ ] **Page sheets** for every row in §2, each listing the source file, layout, the components used and all states in §2.10.
- [ ] **Mobile and HD sheets** with portrait and landscape, insets and corners.
- [ ] **Reference rationale:** which patterns come from Orca or Paperclip-style ADEs and why. Name the pattern rather than copying either product's look.
- [ ] **Rollout order** with acceptance per step: screenshot diff, `npm run check:rules` passing with a lower baseline, and no behaviour change.
- [ ] **Coverage table** (this §2) with every row ticked, or explicitly deferred with a reason.
