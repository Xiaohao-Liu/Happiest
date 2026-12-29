# P1 首个增量 · Mac 侧栏文字 · 0.4.22

决策 A-1 选 A。设置 → 通用 → 外观 → 原生会话列表文字（试用），默认关闭。开关使用本机外观偏好，关闭后立即清理当前窗口的原生文字。只在常规 Mac 侧栏试用。

## 实现边界

- [投影与回退](../../src/mac-sidebar.ts) 从当前列表采集完整可见的纯文本，取显示名称、标签、角色、机器和它们的 CSS 字重、颜色及矩形。不发送行的原始会话 ID、路径元数据、终端输出或指令。名称中用户本身可见的内容会送进本机视图。
- [命令](../../src-tauri/src/mac_sidebar.rs) 拒绝非工作台来源，在主线程访问当前 WKWebView。[视图](../../src-tauri/src/mac_sidebar/view.rs) 校验视口和边界，复用 NSTextField。原生层不参与命中，不增加读屏目标。视图随父 WebView 销毁。没有单独的会话写入、网络、存储或状态调度。
- 首版保持 WebKit 行布局，WebKit 继续绘制图标、连接线、选中背景、含编号的复合标题和部分可见行。原生展示成功才让对应网页字形透明。滚动、手势、切换空间、弹窗或宽度改变时恢复原绘制，稳定约 100ms 后重新投影。窄栏、隐藏栏及归档使用原绘制。原生失败不禁用会话。
- 此增量验证 Rust/AppKit 与现有工作台共存。尚未替换列表滚动容器、整行控件或终端，也没有测得端到端性能收益。当前每次重建可见区域的字符串投影，后续需评估高频刷新、长列表和混合绘制开销。

## 复验

1. node scripts/test-mac-sidebar.mjs 检查普通文字、角色、点击、未打开的看板、弹窗、横滑、迟到回执和错误。已复现并修复未打开的看板阻止投影以及横滑未撤销文字。
2. HAPPIEST_TEST_ARTIFACTS="$PWD/dist-mobile/reviews/native-0422" node scripts/test-space-workspaces.mjs 的起始场景使用真实 React 工作台及模拟 IPC，验证两种主题、Tied 选中与横滑回退，导出投影数据。
3. SIDEBAR_FIXTURES="$PWD/dist-mobile/reviews/native-0422" sh scripts/test-mac-sidebar.sh 在临时 Cargo 目录离线编译实际视图，离屏检查 NSView 和真实 WKWebView 的挂载、更新、移除与命中，生成透明文字层。对照发现短角色因宽度取整过早省略，已调整。原生和网页字体度量仍可能导致省略位置不同。

| 样本 | 工作台手势回退截图 | AppKit 离屏文字层 |
| --- | --- | --- |
| 明亮 | [原列表](../../dist-mobile/reviews/native-0422/light-fallback.png) | [文字层](../../dist-mobile/reviews/native-0422/light-appkit.png) |
| 暗黑 | [原列表](../../dist-mobile/reviews/native-0422/dark-fallback.png) | [文字层](../../dist-mobile/reviews/native-0422/dark-appkit.png) |

两列是不同阶段的独立截图。没有在用户桌面启动测试窗口。尚需对照实际合成、连续横滑、弹窗过渡、1×/2× 切屏和 VoiceOver。若有文字闪烁、错位、重影或截断，请关闭试用开关。扩大原生范围前先验证这些边界。
