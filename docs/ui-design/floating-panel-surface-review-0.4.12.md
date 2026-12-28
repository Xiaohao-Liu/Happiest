# Independent review: neutral floating panels and Space-tint isolation (T-22 / T-23 / T-24)

- **Reviewer:** Git Sync. Read-only: no application, Dev-script or version changes, and no Git operations.
- **Compared:** the frozen 0.4.11 snapshot (**before**) against the main tree at 0.4.12 with Dev's CSS-only fix in `desktop.css`, `overleaf.css`, `tied-room.css` and `style.css` (**after**).
- **Source tested = packaged source:** the main tree's application hash is `07eb696f…` (326 files, using the manifest method with paths sorted by path segment). That is the hash root is packaging 0.4.12 from, so these results apply to the packages.
- **Method:** headless app fixture, no user windows. Colours are **sampled from screenshot pixels**, so they include transparent layers over the xterm, rather than read from CSS tokens.
- **Evidence:** `dist-mobile/reviews/floating-panel-surface-0.4.12/t24/`. My probe is `scripts/review-floating-panels-t24.mjs` (review-only).

**Verdict: T-22 fixed (after-fix PASS, C + R).** The sidebar still follows the Space colour. The workspace, terminal header and terminal body are neutral black or white in every Space, and an independent terminal theme keeps its own palette.

## 1. Before (0.4.11, my probe, 1280×800)
Every floating surface takes the sidebar's tint. In dark mode the sidebar, workspace and header are all `#37302f` with red and `#2c3434` with teal (xterm `#383332` / `#2d3737`). Light-mode red is `#e8dfdf`. This matches Dev's red reproduction (`#373030` / `#2c3434`).

## 2. After (0.4.12, my probe, 12 Space colours × dark / light)

| Size | Theme | Sidebar | Workspace | Header | Terminal body |
|---|---|---|---|---|---|
| 1280×800 | dark | 12 distinct tints (`#242425` … `#37302f`) | `#1a1a1a` in all 12 | `#1a1a1a` | `#1b1e1e` in all 12 (scrollbar edge, see note) |
| 1280×800 | light | 12 distinct tints (`#efeff0` … `#e9dfdf`) | `#fafafa` in all 12 | `#fafafa` | `#f6f8f8` in all 12 (scrollbar edge, see note) |
| 1160×720 (HD) | dark / light | 12 tints | `#1a1a1a` / `#fafafa` | same | `#1b1e1e` / `#f6f8f8` |

**Correction on the terminal column:** my probe's terminal point (30 px in from the bottom-right corner of the viewport) lands on the scrollbar and overlay area. Its values `#1b1e1e` / `#f6f8f8` carry a slight blue-green cast, so they are **not strictly neutral RGB**. They only show that this point does not change with the Space colour, and "does not vary by Space" is not the same as "neutral". The strict judgement that the terminal body is neutral rests on the 74 `--surfaces` cases in §3. Their centre `pixel` samples are neutral (`#1a1a1a` / `#fafafa`, phone `#19191b`), and so are Dev's full-PNG samples. Audit2 also checked the dark-red and light-teal-opposite screenshots by eye.

On the 400-wide view (session list), comparing every visible surface between the default and red Spaces: only the app background (the sidebar's role) and the accent "create" button change. That is the same before and after, so there is no regression.

## 3. Floating panels, independent terminal, modes (Dev's `--surfaces` audit, re-run by me)
`node scripts/audit-ui-interactions.mjs --surfaces`: **exit 0, 74 / 74 PASS**, including the 6 base cases.
- **12 Spaces × 2 themes × same and opposite terminal theme:** canvas, workspace, header, pane, details and pixel are `#1a1a1a` (dark) / `#fafafa` (light). The frame and sidebar keep the tint (for example red `#373030`, teal `#2c3434`).
- **Independent terminal theme:** a dark app with a light terminal gives area, screen and pixel `#fafaf9`. A light app with a dark terminal gives `#19191b`. The terminal palette is kept, not forced to the canvas.
- **Modes:** sidebar hidden, focus and fullscreen are neutral. Room (`room #1a1a1a`), web shell, Overleaf (tree, tabs, editor and gutter `#1a1a1a`; the PDF page stays `#ffffff`), phone (keys `#1a1a1a`, rendered pixel `#19191b`) and HD all pass.
- `palette-dark` confirms all 12 sidebar frames are still distinct.

## 4. Scope and boundary
- **Scope:** a CSS-only diff. No product JS or terminal behaviour change.
- **Not verified on real devices:**
  - the native macOS window with vibrancy and traffic lights
  - a real Android phone and HD with the soft keyboard
  - the real system appearance switching while the app is open
  - a high-contrast or custom terminal palette from the user's own settings
