# 0.4.38 · 折叠 Tied 组原生滚动

2026-12-28 · T-32 · [上一版标签分组](pilot-0437.md)

## 在 Mac 上试用

在「设置 → 通用 → 外观」打开「原生会话列表（试用）」。默认关闭。把超过一屏的列表中的 Tied 组折叠，滚到列表中段。

- 点链接图标打开 Tied 设置，关闭后仍保持折叠。
- 点右端看板图标打开该组看板。两处操作均保留当前终端。
- 点行主体或箭头展开成员，检查当前阅读位置。重新折叠后可继续原生滚动。
- 检查两种主题下的汇总状态、Agent 图标、标题、机器、标签和角色。

## 范围

AppKit 依据原行实际位置绘制。隐藏的成员不占行号。回调核对按钮归属和受控区域，忽略旧通道事件。展开组、带远程主机标记的折叠行、过窄或控件不完整的列表继续由原列表滚动。自适应窄栏、归档和 Android 沿用原有交互。

## 证据

- [旧版断言失败](../../dist-mobile/reviews/native-0438/red.log) · [工作台专项通过](../../dist-mobile/reviews/native-0438/web2.log)。模拟原生消息，滚动位置 330 点，展开和重新折叠后均为 330。核对旧回调、设置与看板入口。
- [原生回放](../../dist-mobile/reviews/native-0438/native2.log) · [浅色](../../dist-mobile/reviews/native-0438/fold-light.png) · [深色](../../dist-mobile/reviews/native-0438/fold-dark.png)。离屏 AppKit 验证三个命中区域、图标像素、工具提示和边界。图片是透明绘制层。真实触控板惯性和 VoiceOver 仍需实窗体验。

```sh
export D="$PWD/dist-mobile/reviews/native-0438"
mkdir -p "$D"
HAPPIEST_TEST_ARTIFACTS="$D" node scripts/test-space-workspaces.mjs --scroll-pilot
SIDEBAR_REPLAY="$PWD/dist-mobile/reviews/native-a12/light.json" SIDEBAR_PILOT="$D" sh scripts/test-mac-sidebar.sh
```
