# T-12 公共控件与页面状态实施记录

2026-12-27 · [统一规范](unified-spec.md) · [交互契约](interaction-contract.md) · [问题清单](fix-plan.md) · [交叉检查](implementation-review.md)

应用基线为 0.4.9。改动沿用现有 React 和 CSS。主设置的分类数据和命令搜索共用一份，主设置与 Tied 设置共用 Dialog 和 SettingsNav。机器列表和设置窗口已从 `main.tsx` 拆出。版本和发布产物由负责人统一处理。本记录限定于 T-12 的九项，Room 的两个测量仅报告共用脚本的结果。

## 交付矩阵

下表的截图名相对仓库下的 [本轮实测目录](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-shared/colors/)。目录里的 [measurements.json](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-shared/colors/measurements.json) 含 35 项实际测量，全部通过。截图由真实组件或完整应用前端在隔离 Chromium 中生成，Tauri 调用由固定数据响应。未访问用户机器、真实账号、CLI 或真实终端。

| 编号 | 原问题与实现 | 结果及复查入口 |
| --- | --- | --- |
| UI-001 | 组合输入的 Enter 和 229 曾直接把目标改成 Reviewer。`design-target-picker.tsx` 按目标 key 跟随高亮，拦截组合态选择，接收方消失时不默认选中替代项，确认或 Esc 后焦点回到触发器。 | `target-composing`、`target-229` 保持搜索焦点和原目标。`target-after-composition` 只在下一次明确 Enter 选择一次。`target-reordered`、`target-removed` 验证刷新顺序和消失。真实网页预览和独立批注浮窗另测，见下文。 |
| UI-003 | `select-field.tsx` 仅在展开时监听锚点祖先滚动、尺寸和可视视口变化。按帧重定位，锚点离开裁剪区时关闭，卸载清理观察器。 | `select-scroll` 父容器移动 140 px 后，修复前间距从 4 变为 136 px，修复后仍为 4 px。`select-internal` 选项列表滚动 100 px 不关菜单。`select-cancel` 回焦，`select-offscreen` 关闭且字号保持 12 px。 |
| UI-004 | `settings-dialog.tsx`、`dialog.tsx`、`setting-controls.tsx` 固定标题和分类，正文滚动。分类提供单一 Tab 入口、左右键及 Home / End。分类和文字尺寸改变时滚动到当前项。 | `settings-stable` 桌面 1120×840 下通用、同步、快捷键、关于四页均为 720×720，分类顶部 y=123，原来约为 138 / 301 / 75 / 281。`settings-keys` 验证 End → 左键。`settings-phone` 及 `settings-hd` 为单行，当前项完整可见，按钮高 44 px。HD 70% / 120% 实测可点击高度 44 / 52.8 px，外层无溢出。 |
| UI-005 | `tied-settings.tsx` 以 SwitchRow 展示自动准入，明确保存生效。协作、对外、共享保留草稿并标未保存。关闭脏表单提示继续编辑或放弃。远程主机与收件箱按各自操作生效，底部不放保存按钮。保存使用 PendingButton，仅实际保存时显示保存进度。 | `tied-auto` 原标签高 35 px、输入宽 479 px，现为 19 / 29 px。`tied-confirm`、`tied-cancel`、`tied-save` 验证切页和退出、放弃后重新打开、保存前后存储中开启组数 0 → 1。`tied-submit-focus` 验证真实鼠标 hover 时聚焦主按钮保留主色。未更改任务投递或授权逻辑。 |
| UI-006 | `machine-settings.tsx`、`settings-dialog.tsx`、`main.tsx` 与 `very-happy.tsx` 让机器详情在同一对话框里接替设置内容，保留来源页 DOM 和浏览位置。返回时恢复可用来源按钮，来源消失时回当前分类。 | `settings-machine-detail` 顶层详情显示 Studio 下的 Lab GPU 1 和返回操作。`settings-machine-return` Esc 回到 Studio 详情按钮。完整工作台测试只选择可见按钮，避免误点隐藏插件里的同名操作。真实可见入口已验证文件 → 端口转发 → 返回插件 Files 按钮。 |
| UI-007 | `overleaf-settings.tsx` 账号列表和项目选择共用账号读取逻辑。首读和刷新延迟 200 ms 显示进度，空状态只在确认成功后显示。刷新失败保留账号，禁用写操作，重试仅读取列表。 | `settings-slow`、`settings-overleaf-none`、`settings-overleaf-fail` 区分加载、空与失败。`settings-overleaf-refresh-fail` 保留 Lab account，`settings-overleaf-recovered` 两次调用均为 accounts，重试成功清除错误。 |
| UI-008 | 账号名称和服务器地址分行排版，地址可换行。读取失败时保留原始诊断并提供局部重试。 | `settings-overleaf-ok` 断言名称下缘不超过地址上缘。`settings-overleaf-fail` 检查 alert 和 Retry。 |
| UI-009 | `session-history.tsx`、`session-management.tsx`、`machine-settings.tsx`、`remote-details.tsx` 的日期、会话数、机器详情、空间操作、状态单位与文件动作反馈跟随语言。保留用户名称和机器返回内容。 | `history-en`、`history-zh` 对三个有日期的历史条目逐行检查。`settings-session-en` 核对实际计数和可访问名称。`settings-machine-detail` 核对英文详情入口与 GPU 缺省说明。 |
| UI-011 | `style.css`、`desktop.css` 提高辅助文字对比度，选中项说明和路径采用前景色，空间色用于标记和较强的角色文字，移除第二次透明度衰减。执行中按钮保持文字可读。 | `space-contrast` 覆盖 12 空间色 × 明暗，按最终样式采样 sRGB，包含叠底的组与角色。见下表。 |

## 最低文字对比度

按各主题和空间色取最小值，保守截到小数点后两位。基线取自 `color-red`，后加的组和角色测量取自 `sidebar-red`。主按钮用最终主色与前景组合采样，另在真实提交按钮上核对悬停、聚焦和主色。组和角色分别合成桌面与移动样式的侧栏、组、会话容器及选中伪元素。此矩阵限于列出的应用控件，不覆盖终端内容、编辑器语法色、页面正文或系统原生对比度。

| 组合 | 之前 | 本轮 |
| --- | ---: | ---: |
| 辅助字 / surface | 4.40 | 6.06 |
| 辅助字 / surface-hover | 4.09 | 5.62 |
| 辅助字 / 侧栏 | 4.09 | 5.63 |
| 辅助字 / 选中背景 | 3.31 | 4.55 |
| 下拉选中项 / 说明 | 3.80 / 3.31 | 7.60 / 7.60 |
| Tied 组信息 / 选中角色 | 3.85 / 3.05 | 5.66 / 5.19 |
| 主按钮 / 悬停 / 执行中 | 5.95 / 7.47 / 未测 | 5.95 / 7.47 / 5.95 |

## 复现与边界

从仓库根目录运行，设置 `HAPPIEST_TEST_ARTIFACTS` 为可写空目录即可保留截图。输出文件仅在本地检查目录。

```sh
HAPPIEST_TEST_ARTIFACTS="$(mktemp -d)" node scripts/audit-ui-interactions.mjs --shared
HAPPIEST_TEST_ARTIFACTS="$(mktemp -d)" node scripts/test-preview-design-ui.mjs
node --test scripts/preview-design.test.mjs scripts/tied-auto.test.mjs scripts/tied-queue.test.mjs scripts/tied-bridge-risk.test.mjs
HAPPIEST_TEST_ARTIFACTS="$(mktemp -d)" node scripts/test-space-workspaces.mjs
npm run check:rules
npm run build
```

- [修复前](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-shared/red/run.log)以应用改动前可运行的用例为准。原六项为 1 通过、5 失败。新增的稳定窗口、目标重排与删除、机器详情、账号四态、开关排版和移动导航均复现失败。早期英文筛选误用了空选择器，已改为必须找到实际计数和操作名，未将旧的空集合结果当作有效证据。
- [预览回归](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-shared/preview-ime/run.log)通过。覆盖侧栏中英 × 明暗四组，以及独立浮窗 520 px 浅色、320 px 深色。组合 Enter / 229 不改变接收方与送达次数，普通 Enter 对照、草稿恢复和失败重试仍通过。[单测](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-shared/unit/run.log) 16/16 通过。
- 真实系统输入法事件序列、Android 软键盘和安全区、触屏手感、VoiceOver / TalkBack、系统窗口焦点与原生 WebView 叠层仍需平台实测。所有 UI 检查均在后台隔离环境执行。UI-002 和 UI-010 由负责人另行验收，本轮只记录共同脚本中两种 Room 窗高均无外层溢出。

### 集成检查

- **最新完整工作台回归通过，退出码 0。** 2026-12-27 00:27:49 至 00:29:22（新加坡时间），确认没有旧实例运行后，在 0.4.10 上单独运行原始的 `node scripts/test-space-workspaces.mjs`。日志含 22 组 PASS，保存 106 张截图。此前超时的 Android `gridFits` 及其后的手机、HD 流程均通过。测试前后脚本、终端、主界面及两份全局样式的文件摘要一致。见[完整日志](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-shared/workspaces-serial/run.log)、[退出码](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-shared/workspaces-serial/exit-code.txt)和[版本与文件摘要](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-shared/workspaces-serial/check.txt)。单次通过无法排除此前观察到的终端渲染时序问题，本次没有改动终端代码。
- `npm run check:rules` 和 `npm run build` 在负责人已升至 0.4.10 的工作树中退出 0。`main.tsx` 当时为 4471 行。Vite 保留大块文件体积警告。见[构建日志](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-shared/final-build/run.log)。
- 工作台用例已改为点击可见的 Very Happy 文件和端口转发按钮，验证返回原插件 Files 后再关闭设置。英文版的删除空间入口使用 `Delete space Paper`。保留页下的隐藏按钮不应被自动化误点。负责人另行修订 Room 的可见性断言。
- [工作台整轮日志](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-shared/workspaces-en/run.log)覆盖桌面插件返回、空间移除、手机 Tied、Android 概览等，**未全绿**。当时第 1823 行的 Android `gridFits` 在 400 px 视口超时。单独截取该页及后续原有断言时，[第一次测量](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-shared/tail/run.log)得到终端宿主宽 378 px、渲染网格宽 70 px。另一次在临时入口记录 FitAddon 与 resize 时，网格保持 578 px 而列数已从 80 改为 50，连续拟合又缩至 32 和 20 列。在这次跟踪中，后续一次拟合恢复至 52 列和 364 px。[隔离后段](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-shared/tail-debug/run.log)通过 HD 文件返回、普通手机和 HD 的 Very Happy 账号与文件流程。后段结果不能替代整轮通过。已在任务中交给负责人，未改终端尺寸逻辑或放宽该断言。
- T-12 不改版本文件、Rust、Python、Room 源码或发布记录，未单独签名、打包、提交或推送。
