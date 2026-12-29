# 0.4.37 · 标签分组与会话行内标签

2026-12-28 · T-30 · [目录分组](pilot-0436.md)

## 体验检查

Mac「设置 → 通用 → 外观」开启「原生会话列表（试用）」，在超过一屏的普通会话列表中选择按标签分组。

- 机器名后显示首个标签与额外数量。未标记的会话仍显示机器名。
- 从第二个标签组打开同一会话，检查两个位置的选中与运行提示。置顶后只出现一次。分组标题和图钉沿用上一版命中规则。
- 筛选 Beta 时只保留带 Beta 的会话。若某条也带 Alpha，它仍会出现在两个组中，沿用原筛选方式。

## 实现与限制

按可见行索引核对会话按钮及会话标识。每个绘制位置独立记录是否选中，状态变化按行更新，不会因复用会话标识而遗漏第二个位置。普通行和带标签行分别校验高度。原生图层使用实测标签尺寸和主题色。工作树标记、恢复入口、Tied、窄栏、归档、无法完整绘制的条目继续走原有路径。上限仍为 96 条可见会话行、含标题不超过 192 行，总文字项不超过 384。多个组中的重复位置分别计数。

## 验证

- [旧版失败](../../dist-mobile/reviews/native-0437/red.log) · [工作台专项](../../dist-mobile/reviews/native-0437/web3.log)。模拟 IPC，60 条会话对应 61 个可见位置。筛选后 30 条不同会话对应 31 个位置。核对状态同步、点击、置顶和筛选。
- [原生离屏回放](../../dist-mobile/reviews/native-0437/native.log) · [深色标签](../../dist-mobile/reviews/native-0437/tags-dark.png) · [浅色选中](../../dist-mobile/reviews/native-0437/tags-selected-light.png)。在无窗口 WKWebView 中核对两个位置的点击、脉冲、底色和越界拒绝。图片为透明图层。实窗触控板和 VoiceOver 待体验。

```sh
export D="$PWD/dist-mobile/reviews/native-0437"
mkdir -p "$D"
HAPPIEST_TEST_ARTIFACTS="$D" node scripts/test-space-workspaces.mjs --scroll-pilot
SIDEBAR_REPLAY="$PWD/dist-mobile/reviews/native-a12/light.json" SIDEBAR_PILOT="$D" sh scripts/test-mac-sidebar.sh
```
