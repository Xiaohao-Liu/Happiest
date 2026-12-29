# 侧栏原生滚动隔离验证 · 0.4.31

2026-12-28 · A-12 / T-18 · macOS arm64，2× 离屏。源码摘要与 0.4.31 一致。仅新增测试和文档。

**建议下一步仅对固定行高的普通列表做试点。** 同一帧内用一个 NSClipView 的坐标绘制和判断点击，向工作台返回稳定的会话键和操作类型。保留当前网页路径作为回退。切勿把原生滚动位置异步传给网页后再按鼠标坐标找会话。

## 测到了什么

种子工作台使用 60 条普通会话。每种主题从多个滚动位置取得实际投影，复用 Rust 会话绘制器，建立一个离屏 NSScrollView。文档高度 2459 pt，视口 231 × 810 pt。每条会话下方有分别对应主体和省略号的两个 NSView 命中区。没有安装应用输入监听或操作真实会话。

|项目|每种主题的结果|
|---|---|
|上下往返|98 步，含 80 步指数衰减的合成惯性，原生与网页滚动位置完全一致|
|绘制连续性|在 0、375、376、1649 pt 分别抓取原生视口，共 2,993,760 像素与原生完整文档的对应区域逐字节一致|
|网页对照|左网页、右原生的 [浅色图](../../dist-mobile/reviews/native-a12/light-pair.png) 和 [深色图](../../dist-mobile/reviews/native-a12/dark-pair.png)；图标和行距基本对齐，原生文字偏粗|
|点击命中|每步 135 个点覆盖行内、操作按钮、边缘及空隙。AppKit hitTest 之后按网页实际 9 pt 圆角和 CSS 像素相交范围筛选，13,230 点与 elementFromPoint 一致|
|横滑|网页手势入口在 375 pt 开始，预览期间当前空间保持 Alpha，取消后恢复 375 pt，松手切到 Paper。惯性起止后仍在 Paper|

### 三种反例

1. 直接使用矩形命中区，1,116 个点不一致。圆角外的留白会误触发按钮。
2. 使用首次获取的全部按钮位置，206 个点不一致。初次滚动范围 1641 pt，完整测量后为 1649 pt。现有 CSS 对未进入可视区的行启用自动内容可见性和 38 px 占位。不能把初始估算当作最终布局。
3. 人为让命中坐标滞后一个采样步，13,095 个可比较点中 6,101 个不一致。采样集中在按钮边缘，回放含大幅位移。这个数字描述测试条件下的风险，不能作为用户误点概率。

## 下一步边界

试点应只在窗口和列表版本仍匹配时按会话键执行，布局或组关系改变后取消旧点击。保留横滑轴锁定、按键预览、取消、惯性抑制和各空间位置。遇到超出投影上限、动态行高、Tied、窄栏、归档、分组、拖放和覆盖层时，完整退回现有列表。避免两套滚动容器同时消费手势。

本轮通过程序改变网页 scrollTop 和 NSClipView 偏移。横滑回放在现有工作台入口完成，未连接到新 NSScrollView 的实窗事件链。没有测量物理触控板减速、弹性回弹、刷新率、读屏与跨屏焦点，也没有验证所有会话类别。原生视口的像素一致性只与原生完整文档比较。

## 复现

```sh
export D="$PWD/dist-mobile/reviews/native-a12"
HAPPIEST_TEST_ARTIFACTS="$D" node scripts/test-space-workspaces.mjs --scroll-prototype
SIDEBAR_SCROLL="$D" sh scripts/test-mac-sidebar.sh
node scripts/report-native-scroll.mjs "$D" > "$D/summary.txt"
npm run check:rules
node scripts/test-mac-sidebar.mjs
node scripts/test-space-shortcuts.mjs
```

[统计与手势记录](../../dist-mobile/reviews/native-a12/summary.txt) · [浅色轨迹](../../dist-mobile/reviews/native-a12/light-result.json) · [深色轨迹](../../dist-mobile/reviews/native-a12/dark-result.json)
