# T-67 · Mac 侧栏切换按钮

2026-12-29 · 基于 0.4.53 的工作区，未打包。当前范围为「原生会话列表（试用）」的固定宽栏和窄栏。

## 交互归属

- 工作台提交当前按钮的 CSS 位置、视口和提示。Rust 在该 WKWebView 上按 pageZoom 和坐标方向放置透明 NSButton，接管按压跟踪、悬停及提示。只允许标题区域内大小合规的矩形。按钮不发起拖窗。
- 保留现有网页图标、颜色、快捷键、Tab 顺序和辅助功能名称。与早期 Swift 原型不同，原生按钮不成为第一响应者，不注册第二个辅助功能节点。一次原生动作通过本窗口的通道调用原按钮，沿用原有的收起和展开逻辑。
- 进入悬浮、空间预览或弹窗时交回网页。视口、标题或位置改变时停用旧通道，布局稳定 90 毫秒后尝试重新注册。没有轮询。点击时再次校验位置与遮挡，拒绝已失效的事件。注册失败时网页按钮仍可操作。
- 弹窗移除监听与原生列表共用实现，避免订阅终端文本树。Android 与未开启试用的 Mac 不注册此控件。

## 后台验证

证据在 dist-mobile/reviews/t67。red.log 为接入前测试失败。dom.log、toggle-hover.png、toggle-rail.png 覆盖暗色英文宽栏、浅色中文窄栏、浮出固定、弹窗移除、注册拒绝后回车、过期和重复点击。截图使用模拟桥，原生输入由下列实验验证。

- native.log 使用产品 Rust 和 AppKit，检查按钮命中、缩放、移除、失效回调、禁用焦点与辅助功能重复入口。
- toggle-joint.json 使用系统 WKWebView 和实际 Rust 按钮，以本地脚本桥替代 Tauri IPC。按坐标命中后调用 performClick，收到一次收起动作，隐藏后原位置不再命中，重新固定后获得新通道。
- cost.log 复测 80 次状态变化和 2000 次模拟终端文本更新。idle2.json 的 remounts 同时计入按钮注册、移除及列表重挂载。
- 未在用户桌面激活窗口。真实鼠标拖出再松手、系统 Tab 与 VoiceOver、前台输入法和硬件功耗尚未实测。

## 复测命令

```sh
export HAPPIEST_TEST_ARTIFACTS="$PWD/dist-mobile/reviews/t67"
mkdir -p "$HAPPIEST_TEST_ARTIFACTS"
node scripts/test-space-workspaces.mjs --titlebar-toggle
node scripts/test-space-workspaces.mjs --webkit-offset --joint --toggle-joint
node scripts/test-space-workspaces.mjs --sidebar-cost
sh scripts/test-mac-sidebar.sh
HAPPIEST_PERF_SCENES=sidebar-web,sidebar-native node scripts/test-idle-performance.mjs --json "$HAPPIEST_TEST_ARTIFACTS/idle2.json"
npm run build
(cd src-tauri && cargo test --lib)
```
