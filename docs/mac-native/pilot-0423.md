# Mac 会话行和选中态 · 0.4.23

2026-12-28 · T-5 · A-2 后的第二步

在 Mac 的设置 → 通用 → 外观打开「原生会话列表（试用）」。已有 0.4.22 的开关值继续生效，首次使用默认关闭。关闭后恢复网页绘制，无需重建会话。

## 试用时看什么

1. 打开两个上下排列的会话，依次点击上、下终端。当前行名称加重、底色稍深，另一行保留较淡的底色，普通未选中行保持透明。
2. 选择一个 Tied 成员。第一行有圆角底色，下面的 Monitor 仍可独立点击。切换浅色和深色，核对名称、角色、状态点、连接线与省略位置。
3. 滚动列表、左右滑动空间、按住 Option+Tab 预览后松开，再打开行菜单。留意重影、闪烁或焦点变化。遇到偏差可随时关掉试用。

## 分工和边界

WebKit 仍决定行的位置、宽度、滚动范围、分组及交互。Rust 从完整可见的行生成 AppKit 子视图，在行内排版标题和次要文字并绘制主题选中底色。普通行半径 9pt，Tied 成员 8pt。主窗格以 aria-current 为准，另一个已打开的窗格单独标识。原生层不接收点击，不持有终端焦点。网页只在当前快照获确认后让出对应文字和选中底色。滚动、空间预览、窄栏和弹窗沿用网页路径。Android 沿用原界面。

## 实测记录

| 场景 | 独立 AppKit 层 | 2× 透明度采样（0–255） |
| --- | --- | --- |
| [浅色列表](../../dist-mobile/reviews/native-0423/light-fallback.png) | [浅色 Tied](../../dist-mobile/reviews/native-0423/light-appkit.png) | 选中 34，行下方 0 |
| [深色列表](../../dist-mobile/reviews/native-0423/dark-fallback.png) | [深色 Tied](../../dist-mobile/reviews/native-0423/dark-appkit.png) | 选中 34，行下方 0 |
| 上下两个普通会话 | [双窗格](../../dist-mobile/reviews/native-0423/split-appkit.png) | 当前 32，另一窗格 16，普通 0 |

按 PNG 与快照逻辑宽度比取样，横坐标距行左边 13pt，纵坐标取行中心与行下方 3pt。[采样](../../dist-mobile/reviews/native-0423/alpha.txt)中 Tied 行高 28pt，普通行高 40pt。独立透明层不含网页图标。图片查看器的衬底会影响观感。

- `node scripts/test-mac-sidebar.mjs` 覆盖行数据、双窗格、弹窗、过期确认和回退。旧投影没有行结构，新增断言先失败再通过。
- `node scripts/test-space-workspaces.mjs` 通过工作台组件生成 light、dark、split 快照。在 `SIDEBAR_FIXTURES` 指向快照目录后运行 `sh scripts/test-mac-sidebar.sh`，用实际 Rust 视图离屏绘制，验证复用、命中穿透、边界和 WKWebView 挂载、更新与移除。
- `node scripts/test-space-shortcuts.mjs` 覆盖终端焦点、组合输入、预览和取消。未前置用户窗口。实窗合成、实际触控板、VoiceOver、跨屏缩放仍需试用核对。本轮没有测量性能收益。

下一步建议先核对实窗表现，再迁移静态 Agent 图标和行内标记，保留现有滚动和终端输入。
