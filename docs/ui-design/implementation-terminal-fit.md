# T-15 · Android 终端连续拟合

2026-12-27，Happiest 0.4.10。承接 [T-12 工作台整轮检查](implementation-shared.md#集成检查) 中的间歇性 `gridFits` 超时。应用改动仅在 [src/terminal-deck.tsx 的 fitTerminalPane](../../src/terminal-deck.tsx#L82)。

## 原因及修复

xterm 在 resize 时同步改变列数，屏幕元素的宽度可能仍然来自上一帧。Android 额外使用 `screen.width / xterm.cols` 估算单元格宽度。若连续拟合时把原先 80 列绘制出的 578 px 除以刚更新的 50 列，就会把字符宽度从约 7.2 px 高估为 11.56 px。下一次可用列数随之变为 32，反馈继续放大。后续绘制或再次拟合有时可使其恢复，因此单次通过不足以排除此问题。

删除这一项基于旧画面的二次限列，直接使用现有 `@xterm/addon-fit` 0.11.0 的 `proposeDimensions()`。它已从渲染器的 CSS 单元格尺寸、容器尺寸、内边距与滚动条预留计算列数。没有增加延时、重试、额外 resize 或常驻监听。窗口隐藏和零尺寸保护、桌面端、只读共享列数下限、原始大小开关、缩放行数及 300 行上限保持原逻辑。

## 修复前后对照

[专项脚本](../../scripts/test-terminal-fit.mjs) 在后台 Chromium 装载[真实终端组件](../../scripts/fixtures/terminal-fit.tsx)，使用 `TerminalPaneView`、`MirrorSize`、真实 xterm 6.0.0 与 FitAddon。先让 80 列完成绘制，再用临时样式将已绘制的屏幕宽度保持一个同步调用批次，连调生产函数八次，解除样式并复测实际网格边界。未改动列数计算、渲染器度量或返回值。连接标为未就绪，测试不接触用户终端。相同脚本在修改前退出 1，5 项失败。修复后退出 0，14 项通过。

| 布局与视口 | DPR | 界面缩放 / 字号 | 修复前连续拟合列数 | 修复后八次均为 | 实测网格 / 容器宽度 px |
| --- | ---: | --- | --- | ---: | --- |
| 手机 400×820 | 1 | 100% / 12 | 52 → 34 → 22 → 14 → 9 → 6 → 4 → 2 | 52 | 376 / 390 |
| 手机 400×820 | 1 | 100% / 18 | 34 → 15 → 6 → 2 | 34 | 368 / 390 |
| 手机 353×775 | 2.625 | 100% / 12 | 45 → 26 → 15 → 8 → 4 → 2 | 45 | 325 / 343 |
| 手机 388×820 | 1 | 100% / 12 | 50 → 32 → 20 → 13 → 8 → 5 → 3 → 2 | 50 | 361 / 378 |
| HD 1160×820 | 1 | 70% / 12 | 226 | 226 | 1143.1 / 1153 |
| HD 800×640 | 2 | 120% / 14 | 76 → 73 → 71 → 69 → 67 → 65 → 63 → 61 | 76 | 769.2 / 788 |
| HD 640×960 | 2.625 | 100% / 12 | 85 | 85 | 614 / 630 |

每种视口另有一项只读检查。100 列镜像在 52 列可用宽度下保留 100 列，缩放 0.52，点击原始大小后为 1，再点适应宽度恢复 0.52。宽屏容纳 226 列时，132 列是下限，按原逻辑不放大或截断。镜像行数、实际网格边界和关闭镜像后的正常拟合也由同一组件检查。

本地证据可查看[修复前测量](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-terminal-fit/baseline/measurements.json)和[修复后测量](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-terminal-fit/green/measurements.json)。专项为受控时序检查，手机及 HD 布局的完整工作台另用原套件验证。未实测 Android 真机、系统 WebView 及物理 GPU 的渲染差异。

## 复现

在项目根目录按顺序运行。脚本使用隔离浏览器配置，支持通过 `HAPPIEST_TEST_BROWSER` 指定本地 Chromium headless shell。

```sh
HAPPIEST_TEST_ARTIFACTS="$(mktemp -d)" node scripts/test-terminal-fit.mjs
HAPPIEST_TEST_ARTIFACTS="$(mktemp -d)" node scripts/test-space-workspaces.mjs
npm run check:rules
./node_modules/.bin/tsc --noEmit
```

规则检查、应用 TypeScript 检查和新增 TSX 测试入口的单独严格类型检查均通过。没有改动原工作台测试、通过门槛、版本号、Rust 或 CSS。发布构建由负责人统一执行。

## 完整工作台

**最终原套件退出 0。** 2026-12-27 00:36:06 至 00:37:38（新加坡时间）串行执行，22 组 PASS，保存 106 张截图。Android 手机网格、分数 DPR、只读镜像与原始大小往返、HD 详情覆盖和返回等均通过。脚本及 `src/terminal-deck.tsx` 的运行前后摘要一致。见[整轮日志](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-terminal-fit/workspaces-repeat/run.log)、[退出码](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-terminal-fit/workspaces-repeat/exit-code.txt)、[文件摘要](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-terminal-fit/workspaces-repeat/check.txt)、[普通终端](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-terminal-fit/workspaces-repeat/android-rounded.png)和[只读镜像](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-terminal-fit/workspaces-repeat/android-mirror-fit.png)。

### 另发现的桌面轮换焦点问题

[前一轮](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-terminal-fit/workspaces/run.log)在第 961 行等待 Paper 终端取得焦点时退出 1，当时尚未执行 Android 网格检查。轮换目标、会话归属和重试不重复创建的断言均通过。将原脚本的轮换场景单独重放 14 次，记录 DOM 变化及焦点调用，1 次复现了丢焦点。见[本地跟踪脚本](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-terminal-fit/focus/rotation.mjs)及[记录](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-terminal-fit/focus/run.log)的第 4 号样本（从 0 开始）。

该样本在 631.6 ms 已找到可见的 Paper xterm 输入区，但 `dialog:modal` 仍挡住输入，调用焦点前后活动元素都是 BODY。到 633.5 ms 轮换对话框才卸载。`session-rotation.tsx` 在操作结束和关闭弹窗前安排焦点，先于 React 提交的那一帧可能无法获得焦点。应在关闭提交后再次核对目标挂接状态并聚焦。已单独告知负责人。此次拟合修复不改桌面轮换或测试等待条件。
