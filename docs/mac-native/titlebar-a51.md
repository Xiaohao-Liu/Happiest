# A-51 · Mac 标题栏原生化边界

0.4.51，macOS 27.3.1，SDK 14.4 经典控件。窗口样式参考 src-tauri/src/windows.rs 和 tauri.conf.json。现有主窗口、恢复窗口和新工作台已由 AppKit 管理标准窗口按钮。Tauri 2.12.7 的 drag.js 处理拖动及双击。React 管理空间标题、会话菜单、活动、双窗格与工具动作。

## 离屏验证

scripts/webkit-offset.swift 在标题栏测试参数下创建隐藏的带标准按钮的 NSWindow，按 Tao 0.37.3 的 inset_traffic_lights 规则布置。scripts/titlebar-probe.mjs 从 Cargo.lock 对应本机依赖读取 drag.js，在 WKWebView 内派发鼠标事件，记录命令，不实际移动或缩放桌面窗口。AppKit 按钮坐标转到 WebKit 坐标后检查相交。

| 窗口 | 验证内容 |
|---|---|
| 760、900、1100、1280 pt，深色 | 各 9 态，含活动入口并实际执行弹出和关闭 |
| 1100 pt，浅色，无活动 | 同 9 态，额外检查折叠时无活动按钮 |
| 每轮 9 态 | 宽栏单窗格、双窗格、双窗格全屏布局、折叠、折叠全屏布局、悬浮、窄栏、窄栏全屏布局、退出全屏布局 |

45 个状态下记录 526 个交互控件中心。未发现与标准按钮相交、中心被遮挡或触发意外拖窗。80 个可见标题栏区域各取一个非交互点，均产生 start_dragging 与 internal_toggle_maximize 命令。只检查当前暴露的控件，浮层遮住的下层区域不要求可点。

- 标准按钮依次在 x=24、44、64，y=23，大小 14 × 16 pt。最右端 78，底部 39。保留设计预留的 84 pt，不能直接按末个按钮边缘裁剪。
- 1100 pt 宽栏下首个按钮从 x=95 开始，全屏布局为 11。窄栏首个按钮 y=66，全屏布局为 6。
- 折叠时活动入口在 (21,44)，71 × 14 pt，仅与三色按钮相距 5 pt。无活动时 Agent 图标从 x=95 开始。活动入口若换标准尺寸按钮会侵入安全区。
- 窄栏全屏时侧栏中央横线仅两个 6 pt 步长采样点可用于拖动。保留终端标题栏空白的拖动能力。会话名称具有菜单按钮语义。

## 推荐次序

1. 先在离屏样机用 Rust + objc2 读取每个窗口实际按钮矩形，与当前留白对照。保留窗口系统的标准按钮与双击偏好。保留经典控件和 Glass 回退值，坐标无效、窗口未挂载或正在全屏过渡时不覆盖现有布局。窗口间不共享测量缓存。
2. 再评估单个原生侧栏切换按钮。保留 26 × 28 pt 等实际命中区、可访问名称与快捷键，避免两套点击、焦点或文字叠加。验证拖动判定、折叠后活动入口、悬浮撤销和窄栏切换，再决定是否进入试用。
3. 后续单独评估会话菜单及右侧工具。保留现有空间横滑、双窗格选择、Todos、Room 和 Overleaf 的状态归属。暂不整体替换为 NSToolbar。

## 重跑

```sh
export HAPPIEST_TEST_ARTIFACTS="$PWD/dist-mobile/reviews/chrome-a51"
mkdir -p "$HAPPIEST_TEST_ARTIFACTS"
node scripts/test-space-workspaces.mjs --webkit-offset --titlebar-probe
npm run check:rules
```

记录为 chrome-{760,900,1100,1280,idle}.json 和 probe.log。两项命令通过，应用源码摘要与 0.4.51 一致。全屏通过模拟 is_fullscreen 返回值和 resize 通知验证。未操作真实全屏、标题栏自动显隐、前台焦点、Glass 控件或真实鼠标。未打包。
