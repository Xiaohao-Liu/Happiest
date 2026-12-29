# 折叠 Tied 组 · 0.4.25

2026-12-28 · T-7 · A-4 后的第四步

## 在工作台试用

打开 Mac 设置 → 通用 → 外观 → 原生会话列表（试用）。沿用上版选择，首次默认关闭。

1. 选中 Tied 成员，点组信息行收起。会话保持选中。第一行按原顺序排最多三个 Agent 图标，更多成员沿用 +N，标题为主线或首个会话名。
2. 收窄侧栏，看第二行机器、标签和右侧角色。实际宽度来自原工作台。文字放不下时保留现有提示。过窄且已有截断的字段由网页继续显示，避免机器名只剩省略号。
3. 横滑空间再返回，核对折叠状态。点击折叠行只展开，展开后原生文字恢复普通行对齐。键盘、拖动、链接、未读徽标、看板控件及终端焦点仍由原组件处理。

## 离屏验证

| 主题 | 网页回退时的工作台 | AppKit 独立透明层 | 行快照 |
| --- | --- | --- | --- |
| 浅色 | [工作台](../../dist-mobile/reviews/native-0425/light-folded-fallback.png) | [原生层](../../dist-mobile/reviews/native-0425/light-folded-appkit.png) | [数据](../../dist-mobile/reviews/native-0425/light-folded.json) |
| 深色 | [工作台](../../dist-mobile/reviews/native-0425/dark-folded-fallback.png) | [原生层](../../dist-mobile/reviews/native-0425/dark-folded-appkit.png) | [数据](../../dist-mobile/reviews/native-0425/dark-folded.json) |

两张图对应不同绘制阶段。单独的原生层不含链接、箭头、网页保留的窄字段和操作按钮。测试未前置用户桌面窗口，实窗合成、触控板、跨屏缩放与 VoiceOver 仍需试用确认。

- [旧版复现](../../dist-mobile/reviews/native-0425/happiest-0425-red.log) 中折叠行只有标题。新版工作台对明暗两套折叠行检查图标顺序、末尾角色、手势回退与重新展开。
- 在 231×40pt 的样本中，图标位于 x=42 和 55，宽 11pt，标题从 x=70 开始。角色列约 76.45pt。两种主题的 2× 图片均能测到图标及文字，列未相交。[像素记录](../../dist-mobile/reviews/native-0425/pixels.log)
- `node scripts/test-mac-sidebar.mjs` 在五成员样本验证 Antigravity、Codex、Claude 三个图标的顺序、+2、标题和尾对齐角色，移除后仍可正常回退。
- [原生回放](../../dist-mobile/reviews/native-0425/happiest-0425-ui2.log) 另测三图标、65pt 长角色、同一控件恢复左对齐、拒绝越界的第四个图标和旧视图移除。真实组超过三人时，网页只提交前三个图标和额外人数。
- 复现方法为运行 `HAPPIEST_TEST_ARTIFACTS="$PWD/dist-mobile/reviews/native-0425/workbench" node scripts/test-space-workspaces.mjs`，再运行 `SIDEBAR_FIXTURES="$PWD/dist-mobile/reviews/native-0425/workbench" sh scripts/test-mac-sidebar.sh`。这套测试采用隔离工作台与不挂窗口的 WKWebView，未测性能变化。

建议下一步迁移普通分组标题、数量与折叠箭头的绘制，保持现有会话点击、菜单和滚动行为。
