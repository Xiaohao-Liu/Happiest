# 0.4.12 · 悬浮工作面板底色

2026-12-27 · T-23 / T-22 · [统一规范 §12](unified-spec.md#12-t-22-面板底色补充2026-12-27)

**工作面板使用中性底色，空间颜色保留在侧栏、面板外的间隙、选中项和焦点标记。** 用户单独选择终端明暗时，正文区按该偏好显示。面板标题和右侧详情仍跟随界面明暗。

## 现象与根因

同一份实际前端在隔离工作台内按空间逐一启动。修复前，桌面端同主题的 24 个样本中，侧栏、标题、分屏标题、终端、下方空窗格和右栏在各自截图里取到了相同的颜色。例如暗色红空间均为 `#373030`，暗色青绿空间均为 `#2C3434`。原设计的中性画布分别为暗色 `#1A1A1A` 和浅色 `#FAFAFA`。

- `src/style.css` 中，`.app[data-space-color]` 从空间色计算 `--sidebar`，同时为 `--toolbar` 混入 4% 强调色。`src/desktop.css` 旧版的同主题 `--terminal-paper`、工作区、页眉、分屏标题和 `.detail-docked` 直接引用了 `--sidebar`。xterm 的透明部分因此也露出空间底色。
- `src/tied-room.css` 的 Room 内层底色和 `src/overleaf.css` 的文件树又各自引用了一次 `--sidebar`。Overleaf 标签栏、行号栏和手机页眉还继承了染色的 `--toolbar`。网页工具栏本身已有独立的 `--dialog`，受影响的是停靠容器。
- 修复在上述四个 CSS 文件中完成。工作区和停靠区局部使用中性工具栏，Room 与文件树均使用 `--canvas`，缺少 tmux 时的提示卡片使用 `--dialog`。同主题下桌面与手机的终端视口使用画布色。独立明暗仍取自 `src/desktop.tsx` 的终端偏好。应用 JS、xterm 调色板、连接、挂接、网格拟合、滚动及输入均未改动。

## 取样结果

下表为真实 PNG 像素，取自 1380 × 860 工作台。每个桌面组合检查侧栏、上方标题、分屏标题、终端中部、下方空窗格和右侧详情。终端之外各工作面板的取样一致，故合为一列。

| 界面与空间 | 侧栏，修复前后相同 | 标题、空窗格和右栏 | 终端跟随界面 | 终端独立选择相反明暗 |
| --- | --- | --- | --- | --- |
| 深色 · 红 | `#373030` | `#1A1A1A` | `#1A1A1A` | `#FAFAF9` |
| 深色 · 青绿 | `#2C3434` | `#1A1A1A` | `#1A1A1A` | `#FAFAF9` |
| 浅色 · 红 | `#E9DFE0` | `#FAFAFA` | `#FAFAFA` | `#19191B` |
| 浅色 · 青绿 | `#DCE4E4` | `#FAFAFA` | `#FAFAFA` | `#19191B` |

| 截图对照 | 原始面板 | 修复后跟随界面 | 修复后独立终端 |
| --- | --- | --- | --- |
| 深色 · 红 | [旧底色](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/red/surface-dark-red.png) | [中性深色](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/matrix/surface-dark-red.png) | [亮终端](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/matrix/surface-dark-red-opposite.png) |
| 浅色 · 青绿 | [旧底色](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/red/surface-light-teal.png) | [中性浅色](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/matrix/surface-light-teal.png) | [暗终端](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/matrix/surface-light-teal-opposite.png) |

- 每种明暗下，12 种空间的侧栏与强调色分别有 12 个不同值。切换终端偏好不影响这两个值。
- 隐藏侧栏、专注和全屏均通过。专注模式隐藏标题时，上方控件留白随终端偏好。普通分屏中两窗格之间的空白仍使用工作区底色。
- Room 外壳与内部底色、Overleaf 文件树、标签栏、行号栏、编辑器和 PDF 外壳均使用中性画布。PDF 纸张仍为 `#FFFFFF`。网页内层保留中性对话框色，暗色 `#222222`、浅色 `#F1F1F2`。测试仅覆盖预览外壳，网页内容自行决定配色。
- 手机和 HD 的页眉、终端外围、快捷键区分别为 `#1A1A1A` / `#FAFAFA`。实际 WebGL 绘制的正文区为原 xterm 调色板 `#19191B` / `#FAFAF9`。后者覆盖透明视口，因此单看 CSS 值无法确认最终画面。

## 验证和复跑

`scripts/audit-ui-interactions.mjs --surfaces` 加载 `scripts/fixtures/audit-panel-surfaces.mjs`。启动前写入独立浏览器环境中的实际空间和 `happiest.desktop.appearance` 偏好。通过界面打开会话、分屏、详情、Room、Overleaf 和专注模式。全屏与网页停靠使用模拟的 Tauri 窗口状态和事件。实际运行 React、xterm、CodeMirror 与 PDF.js。测量时向上查找透明元素的底色，并通过 Chromium 截屏核对最终终端像素。没有给产品 DOM 注入主题属性或覆盖样式。

```sh
HAPPIEST_TEST_ARTIFACTS="$(mktemp -d)" node scripts/audit-ui-interactions.mjs --surfaces
HAPPIEST_TEST_ARTIFACTS="$(mktemp -d)" node scripts/test-space-workspaces.mjs
npm run check:rules
npm run build
```

| 阶段 | 结果 | 本地证据 |
| --- | --- | --- |
| 修改前，同一初版检查 | 40 项失败，10 项通过，退出码 1 | [日志](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/red/run.log) |
| 修改后，原检查 | 50 项全部通过 | [日志](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/after/run.log) |
| 扩展终端偏好矩阵和像素核验 | 74 项通过。48 个桌面配色组合、18 个专项场景、2 项侧栏与强调色检查、6 项基础交互 | [完整结果](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/matrix/measurements.json) |
| 独立读取整张 PNG 的 6 个位置 | 24 张原图、48 张修复后图片，48 组对照全部通过 | [取样记录](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/pixels.json) · [复核脚本](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/check-pixels.py) |
| 规则、TypeScript、Vite | 通过，构建输出使用隔离目录。依赖指令和大分块警告仍在 | [构建日志](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/build/run.log) |

专项截图 · [隐藏侧栏](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/matrix/surface-light-hidden.png) · [专注](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/matrix/surface-dark-focus.png) · [全屏](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/matrix/surface-dark-fullscreen.png) · [Room](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/matrix/surface-dark-room.png) · [网页](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/matrix/surface-dark-web.png) · [Overleaf](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/matrix/surface-light-overleaf.png) · [手机](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/matrix/surface-dark-phone.png) · [HD](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/matrix/surface-light-hd.png)

验证使用后台 Chromium 和隔离数据，未对用户实际终端发起连接。手机和 HD 采用 Android 用户代理与视口模拟。原生 macOS 窗口合成与 Android 真机显示仍由设备验收覆盖。0.4.12 版本与打包由负责人统一处理。

## 完整工作台回归

使用同一份 `scripts/test-space-workspaces.mjs` 串行运行，各轮独立保存日志和截图。套件中的 Tauri 调用和账号均使用隔离数据。

- [首轮日志](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/workspaces/run.log) 在 Android 手机只读镜像检查第 1647 行 `mirrorFits` 超时，退出码 1，已完成 14 组检查并保存 82 张图。此前已看到缩放标记。该断言同时要求实际网格右缘不超出容器、初次只读挂接为 132 列。超时时未保留这两个子条件的具体值，因此无法判定哪一项首先失效。未修改原断言、超时、终端逻辑或应用样式。
- [原脚本重跑](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/workspaces-repeat/run.log) 退出码 0，22 组通过，106 张截图。12 次带回滚内容的反向空间切换中，旧画面、延迟激活、额外原生调用及额外拟合均为 0。[源码核对](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/workspaces-repeat/check.txt)确认原脚本、4 份 CSS 及 main.tsx 在两轮前后哈希一致。
- [隔离只读镜像诊断](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/mirror-probe/measurements.json) 另外使用同一工作台的初次挂接流程、原始 `mirrorFits` 条件和新的隔离数据，在 8 次启动中第 2 和第 8 次出现初次只读 `attach` 发送 80 × 24。随后 `terminal_resize` 已改成 132 列，xterm 为 132 列，实际网格右缘为 375 px，容器右缘为 389 px。夹具的 `attachments` 只记录初次挂接参数，仍保留 80 列，足以单独触发原断言的超时。每次启动经过原始宽度、窄屏和恢复宽度 3 个阶段，共 24 次采样。24 次最终画面均在边界内，合并初次挂接参数的原断言通过 18 次、失败 6 次，诊断脚本退出码 1。这说明初次挂接尺寸仍有间歇性问题。首轮完整运行缺少子条件快照，不能断定触发原因相同。详见 [原始记录](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/mirror-probe/run.log) 与 [诊断脚本](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/mirror-probe/probe.mjs)。本次保持终端行为和原套件不变，后续可独立跟踪初次挂接尺寸。

完整回归截图 · [工作台](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/workspaces-repeat/desktop-workbench.png) · [收起侧栏与右侧详情](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/workspaces-repeat/sidebar-collapsed-with-details.png) · [Room](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/workspaces-repeat/room-panel.png) · [Overleaf](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/workspaces-repeat/overleaf-layout.png) · [Android 只读镜像](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/workspaces-repeat/android-mirror-fit.png)

与打包负责人记录的 0.4.12 源码摘要 `07eb696fc36c2b6724b53aec0982fcc9731cc154d556e31bee43b66a760abd71` 对应。本次补充只更新报告和验证证据，未更改产品。Mac ZIP 与通用 APK 的 [SHA-256 校验清单](../../dist-mobile/releases/0.4.12/SHA256SUMS) 已复核。
