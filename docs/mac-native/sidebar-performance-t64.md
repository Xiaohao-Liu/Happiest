# 侧栏性能与标题栏按钮试验

2026-12-29，基于 0.4.53 工作区，未打包。

## T-64

现场抽样时运行的是 0.4.52。WebKit 内容进程负载波动，4 秒抽样可见页面布局及动画回调。没有同一现场、同一负载的试用开关对照，不能据此认定是某个模块导致整机发热。以下为可以稳定复现和验证的工作量，未测硬件 GPU 占用、整机温度或电池功耗。

| 操作 | 修正前 | 修正后 |
| --- | --- | --- |
| 60 条会话，80 次状态切换期间读取像素 | 80 次 | 1 次 |
| 从挂载起累计取色画布 | 81 张 | 1 张，1 × 1 像素 |
| 模拟终端 2000 次 DOM 替换，弹窗监听收到的无关变更 | 2000 条 | 0 条 |
| 鼠标移入普通行的 AppKit 重绘请求 | 全文档，高 2459 pt | 目标行及边缘，高 44 pt |

- 以解析后的颜色为键，缓存最多 256 项。每个工作台独立，画布上下文丢失后重建。80 次状态更新全部送达，未重新挂载列表。
- 对话框使用挂载后 show 或 showModal 产生的 open 变化。仅在对话框打开期间跟踪其祖先链的直接移除，覆盖不经 close 的卸载。新增弹窗应继续沿用此生命周期。
- AppKit 将悬停重绘限制在离开和进入的区域，单独处理 Tied 组中间的链接、Room 和信息栏。运行状态脉冲只刷新光晕范围。AppKit 最终可以合并无效区域，实际绘制面积由系统决定。
- 日志位于 dist-mobile/reviews/t64。before.log、stream-before.log 是两次分步红测，after.log 为通过结果。native.log 为离屏 AppKit，pilot.log 为前端交互。空闲用例为无头 Chromium 模拟桥接，不能用于推算真实 AppKit 的 CPU 占用。

## A-55

使用 A-54 系统 WebKit 测得的各窗口控件坐标，在不展示的 WKWebView 上放置一个 AppKit 按钮。35 个可见状态和 10 个隐藏状态通过。每个可见状态中心命中，左右相邻点不被按钮截获，窗口可在按钮与网页间切换第一响应者。程序点击和辅助功能触发各调用目标一次。实测离屏默认角色为 AXUnknown，默认辅助按压也未通过，因此试验显式指定按钮角色并将辅助按压指向同一动作。见 toggle.log。

此按钮仅验证 AppKit 交互，未接入应用。后续 Rust 接入时应只保留一个可交互、可访问的入口，侧栏动画与弹窗期间交还网页。隐藏窗口无法验证前台 Tab 遍历、VoiceOver 实机朗读和真实拖窗。

## 复测

```sh
D="$PWD/dist-mobile/reviews/t64"
mkdir -p "$D"
node scripts/test-space-workspaces.mjs --sidebar-cost
HAPPIEST_TEST_ARTIFACTS="$D/pilot" node scripts/test-space-workspaces.mjs --scroll-pilot
SIDEBAR_PILOT="$D/pilot" sh scripts/test-mac-sidebar.sh
HAPPIEST_PERF_SCENES=sidebar-web,sidebar-native node scripts/test-idle-performance.mjs --json "$D/final-idle.json"
HAPPIEST_TEST_ARTIFACTS="$D" node scripts/test-space-workspaces.mjs --webkit-offset --joint --joint-reuse
swiftc scripts/test-titlebar-toggle.swift -o "$D/toggle"
"$D/toggle" dist-mobile/reviews/chrome-a54/chrome-*.json
```
