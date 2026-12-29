# 0.4.36 · 按目录分组的原生滚动

2026-12-28 · T-29 · [置顶区域与点击约定](pilot-0435.md)

## 体验检查

Mac「设置 → 通用 → 外观」开启「原生会话列表（试用）」，在一个包含多个目录、超过一屏普通会话的空间按目录分组。

1. 核对标题、组内数量和第二行路径。长路径从中间缩略，悬停标题可读机器名与完整路径。
2. 将指针从标题移到右侧图钉，图钉保持可见。空白处点击没有动作。单击图钉置顶整组，核对分隔线和组顺序。置顶组的图钉采用主题色实心样式。
3. 点击组标题折叠，取消置顶再展开。核对折叠状态、首条会话、右键菜单以及选中目标。横滑预览其他空间后取消，核对原有列表。

## 实现与边界

目录标签仍由 DirectoryLabel 根据可用宽度计算。AppKit 按文档坐标绘制标题、折叠箭头和图钉，点击由当前投影对应的按钮执行。组标题只切换展开状态，图钉只负责组置顶。布局变化时重建位置，旧通道丢弃。状态更新不可写到标题行。

适用范围是普通宽度、有滚动范围、最多 96 条可见普通会话且含标题在内不超过 192 行的列表。只有能完整绘制目录名、路径和数量的目录标题才进入此路径。标签分组、缺失路径、复杂标记、Tied、窄栏和归档仍使用已有滚动。未修改 Android、会话排序规则或同步数据。

## 验证与复现

- [旧版本失败](../../dist-mobile/reviews/native-0436/red.log) · [工作台专项](../../dist-mobile/reviews/native-0436/web2.log)。模拟 IPC，60 条会话、6 个目录、深浅主题，核对中文长路径、组置顶与取消、折叠、过期回调和选择。
- [无窗口原生回放](../../dist-mobile/reviews/native-0436/native.log) · [深色悬停](../../dist-mobile/reviews/native-0436/folders-dark.png) · [浅色置顶](../../dist-mobile/reviews/native-0436/folders-pinned-light.png)。在 WKWebView 下挂载产品控件，检查标题与图钉命中、提示、间隙和重叠拒绝。图片仅包含透明原生图层。物理触控板、系统提示停留时间与 VoiceOver 仍需实窗验证。

```sh
export D="$PWD/dist-mobile/reviews/native-0436"
mkdir -p "$D"
HAPPIEST_TEST_ARTIFACTS="$D" node scripts/test-space-workspaces.mjs --scroll-pilot
SIDEBAR_REPLAY="$PWD/dist-mobile/reviews/native-a12/light.json" SIDEBAR_PILOT="$D" sh scripts/test-mac-sidebar.sh
```
