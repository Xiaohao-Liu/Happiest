# 0.4.35 · 原生滚动中的置顶区域

2026-12-28 · T-26 · [上一轮状态更新](pilot-0434.md)

## 体验检查

在 Mac「设置 → 通用 → 外观」中开启「原生会话列表（试用）」。使用普通宽度、未分组、超过一屏的普通会话列表。

1. 打开一条普通会话，右键置顶。标题仍指向该会话，选中底色跟随它移到「已置顶」下。核对图钉、计数和分隔线。
2. 点击「已置顶」折叠，再展开。分隔线和上下留白不触发操作。未置顶的第一条会话在折叠后仍应指向原有会话。
3. 右键取消置顶，检查分隔线消失后选中行回到原有排序。横滑预览、菜单和状态更新沿用现有规则。

## 实现范围

- 仅接管一个置顶标题和一条分隔线的混合列表。最多 96 条可见普通会话，另有一个可折叠标题。只显示置顶项、普通分组、Tied、归档、窄栏、复杂标签等继续沿用原有滚动方式。
- 标题复用 AppKit 箭头、图钉和文字绘制。分隔线使用页面测量的文档坐标与颜色，只在相邻两行之间绘制，不占会话索引。隐藏行不参与命中。行内状态更新不能写入标题。
- 置顶、取消置顶和折叠继续走现有操作，重建列表时废弃旧通道。没有改动会话存储、同步、终端或 Android 交互。

## 验证

[接入前失败](../../dist-mobile/reviews/native-0435/red.log) · [工作台专项](../../dist-mobile/reviews/native-0435/web2.log) · [AppKit 透明图层](../../dist-mobile/reviews/native-0435/pinned.png) · [原生检查](../../dist-mobile/reviews/native-0435/native2.log)

60 条会话的工作台使用模拟 IPC，执行右键菜单置顶、标题折叠与展开、取消置顶，核对选中位置、折叠后的状态索引和旧回调失效。无窗口 WKWebView 挂载实际产品控件，采样 3,465 个留白坐标，核对 1 点线条及上下会话的命中。物理触控板、实际系统菜单定位和 VoiceOver 仍需在实窗体验。

```sh
export D="$PWD/dist-mobile/reviews/native-0435"
mkdir -p "$D"
HAPPIEST_TEST_ARTIFACTS="$D" node scripts/test-space-workspaces.mjs --scroll-pilot
SIDEBAR_REPLAY="$PWD/dist-mobile/reviews/native-a12/light.json" SIDEBAR_PILOT="$D" sh scripts/test-mac-sidebar.sh
```
