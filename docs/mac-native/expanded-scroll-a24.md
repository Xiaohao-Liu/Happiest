# 展开 Tied 组的滚动验证

2026-12-28 · A-24 / T-33 · 基于 0.4.38，仅测试和文档。

建议先迁移未激活的展开组。用户选中成员后，保留当前阅读位置，交回原列表。激活组需要单独处理布局变化。

## 实测

隔离工作台使用 60 条会话，其中一个双人组有 Room、主线和活动。关闭原生文字图层，直接测量当前 Web 布局。每个深浅主题、每种激活状态依次滚到 0、21、65、110、135、220、120、24、0 点。以按钮中心在视口内为采样条件。将两种布局分别投影到无窗口的 AppKit NSScrollView，用翻转坐标的文档和 NSView 做真实 hitTest。

| 每个主题 | 采样 | 命中正确 | 错误入口 | 落空 |
| --- | ---: | ---: | ---: | ---: |
| 未激活 | 53 | 53 | 0 | 0 |
| 激活后重测 | 73 | 73 | 0 | 0 |
| 激活后故意复用旧布局 | 73 | 10 | 30 | 33 |

最后一行是反例，并非已发布版本的故障率。第一位成员中心在列表文档内从 129 移到 146 点，旧布局第二位成员占 145–173 点。继续使用原坐标会把第一位成员的点击交给第二位成员。两种状态分别有 8、10 个入口。Room 与看板都用 tied-board-button 样式，必须按用途区分。

浏览器实点未激活组看板、成员、主线、活动信息栏、折叠、展开及 Room，核对目标面板。24 点折叠再展开仍为 24 点。SVG 分支对齐两位成员行中心，链接居中，最大垂直误差小于 0.001 CSS 像素。

## 实现约束

- 组 ID、成员键和动作共同确定目标。激活、折叠、成员顺序或入口改变时销毁旧回调，取消未完成的按压。不得仅复用数组下标。
- 同一滚动文档承载分支、链接和成员。分支终点跟随会话行中心，避开活动栏。链接只打开设置。
- 激活时先同步滚动偏移，交回原列表完成高度过渡。布局稳定后再评估能否重新接管。悬浮层、横滑、缺失几何和不支持的标记保留原路径。

本次仅验证稳定布局的矩形中心、偏移与网页入口。未在原生层绘制完整展开组，未验证边角、动画中点击、三人以上、实体触控板和 VoiceOver。

[工作台日志](../../dist-mobile/reviews/native-a24/web.log) · [AppKit 日志](../../dist-mobile/reviews/native-a24/native.log) · [未激活](../../dist-mobile/reviews/native-a24/inactive-light.png) · [激活](../../dist-mobile/reviews/native-a24/active-dark.png) · [活动详情](../../dist-mobile/reviews/native-a24/details-light.png) · [Room](../../dist-mobile/reviews/native-a24/room-dark.png)

```sh
export D="$PWD/dist-mobile/reviews/native-a24"
HAPPIEST_TEST_ARTIFACTS="$D" node scripts/test-space-workspaces.mjs --expanded-probe
SIDEBAR_EXPANDED="$D" sh scripts/test-mac-sidebar.sh
npm run check:rules
```
