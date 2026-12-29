# 0.4.33 · 普通列表滚动与动态状态

2026-12-28 · T-20 · [上一轮范围](pilot-0432.md)

Mac「设置 → 通用 → 外观 → 原生会话列表（试用）」首次默认关闭，保留原有选择。在普通宽度、无分组、超过一屏且不超过 96 行的普通会话列表中试用。复杂标签、待检查、置顶分隔线、分组、Tied、窄栏和归档仍走网页滚动。Android 行为不变。

## 体验检查

1. 在列表中段让会话开始运行。运行点有淡色光晕，选中行沿用一次扩散提示。后台任务用绿色空心环。
2. 查看等待状态。批准、回答、登录和通用提示分别显示盾牌、问号、钥匙和感叹号。悬停提示包含状态和原有会话信息。
3. 切换状态后，核对滚动位置、左右键目标和省略号。横滑预览后取消，继续滚动。使用键盘时网页保留焦点和无障碍语义。

## 实现与验证

- 仅完整投影接管动态标记。颜色来自现有主题，Lucide 图形从项目安装的组件导出，原生只解码随包提供的四份图形。使用网页一次性动画的当前时间计算剩余脉冲，减少动态效果时不启动，原生层没有常驻刷新器。
- 保留上一版短暂撤下再重建列表的机制，网页同步保存位置。状态变化后可重新进入原生滚动。测试没有证明重建时物理惯性连续。
- [修复前失败](../../dist-mobile/reviews/native-0433/red.log) · [工作台专项](../../dist-mobile/reviews/native-0433/web2.log) · [AppKit 实际绘制](../../dist-mobile/reviews/native-0433/mounted.png) · [离屏回放](../../dist-mobile/reviews/native-0433/native-final.log)
- 60 行模拟工作台核对状态更新、375 点留位、过期回调、选择、菜单、横滑、焦点与脉冲不重播。无窗口 WKWebView 挂载产品 NSScrollView，用前期轨迹比对 13,230 个命中点。实窗触控板惯性、跨屏、动画观感和 VoiceOver 仍需人工体验。

```sh
export D="$PWD/dist-mobile/reviews/native-0433"
mkdir -p "$D"
HAPPIEST_TEST_ARTIFACTS="$D" node scripts/test-space-workspaces.mjs --scroll-pilot
SIDEBAR_REPLAY="$PWD/dist-mobile/reviews/native-a12/light.json" SIDEBAR_PILOT="$D" sh scripts/test-mac-sidebar.sh
```
