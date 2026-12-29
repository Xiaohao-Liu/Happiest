# Mac 自适应窄侧栏 · 0.4.28

2026-12-28 · T-13 · A-7 已接受

## 试用路径

设置 → 通用 → 外观 → 原生会话列表（试用）。保留原选择，首次默认关闭。拖动侧栏右边界到窄栏，无需切换新的开关。

1. 选中会话后收窄侧栏。检查图标、短名称、重名后缀及左侧主题色竖条。上下双窗格时另一会话有浅边线，只有当前会话有竖条。
2. 按目录分组，收起当前会话所在组。分组头保留名称、计数和选中边线。展开后恢复到会话行。置顶组用图钉替换箭头。
3. 收起 Tied 组，核对链接和成员图标顺序，点击只展开。悬停查看卡片，移开收回，右键固定后点击关闭。拉宽回到原有会话列表。
4. 横滑空间时查看焦点和终端有没有跳动。若出现重影，可直接关闭试用。

## 分工

AppKit 接管可见图标和标签、分组图钉或箭头、计数、折叠组链接、选中轮廓及当前行的主题色竖条。底色留在原按钮下方，避免遮挡仍由 WebKit 更新的状态点、脉冲、角标、键盘焦点环。鼠标、快捷键、上下文菜单、读屏和拖放仍由同一套网页控件接收。卡片打开、横滑、滚动和遮挡时交回原列表。侧栏完全隐藏后的悬浮展开和 Android 不在本轮范围。

## 回归证据

| 场景 | 浅色 | 深色 |
| --- | --- | --- |
| 会话与展开组 | [原生层](../../dist-mobile/reviews/native-0428/light-rail-appkit.png) | [原生层](../../dist-mobile/reviews/native-0428/dark-rail-appkit.png) |
| 收起当前分组 | [原生层](../../dist-mobile/reviews/native-0428/light-rail-closed-appkit.png) | [原生层](../../dist-mobile/reviews/native-0428/dark-rail-closed-appkit.png) |
| 置顶分组 | [原生层](../../dist-mobile/reviews/native-0428/light-rail-pin-appkit.png) | [原生层](../../dist-mobile/reviews/native-0428/dark-rail-pin-appkit.png) |
| 折叠 Tied | [原生层](../../dist-mobile/reviews/native-0428/light-rail-tied-appkit.png) | [原生层](../../dist-mobile/reviews/native-0428/dark-rail-tied-appkit.png) |
| 固定卡片 | [工作台](../../dist-mobile/reviews/native-0428/light-rail-card.png) | [工作台](../../dist-mobile/reviews/native-0428/dark-rail-card.png) |

- [旧版复现](../../dist-mobile/reviews/native-0428/happiest-0428-red.log) 中进入窄栏后原生选中会话检查失败。此前启用条件直接排除了窄栏。
- [双窗格原生层](../../dist-mobile/reviews/native-0428/split-rail-appkit.png) 和 [横滑回退工作台](../../dist-mobile/reviews/native-0428/split-rail-fallback.png)。测试用原有调宽控件进入和退出窄栏，以无头鼠标移动打开、移开悬浮卡片，另测右键固定和关闭。卡片展示时无原生标记，关闭后自动恢复。
- 在本次 108pt 侧栏样本中，绘制区宽 97pt，会话图标宽 18pt，折叠组成员图标宽 11pt。[原生像素检查](../../dist-mobile/reviews/native-0428/happiest-0428-split.log) 覆盖图标、文字列、选中边线、当前竖条及其内侧的透明区域。

重跑时先执行 `HAPPIEST_TEST_ARTIFACTS="$PWD/dist-mobile/reviews/native-0428/workbench" node scripts/test-space-workspaces.mjs`，再运行 `SIDEBAR_FIXTURES="$PWD/dist-mobile/reviews/native-0428/workbench" sh scripts/test-mac-sidebar.sh`。

透明原生层与网页回退截图来自两个阶段。未前置用户桌面窗口，实窗合成、实际触控板、跨屏缩放及 VoiceOver 仍需验证。本轮未测量性能收益。
