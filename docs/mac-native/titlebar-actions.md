# T-68 · Mac 侧栏标题操作

2026-12-29，0.4.53 工作区增量。仅在 Mac「原生会话列表（试用）」开启后生效，未打包。

## 交互

- 固定标题栏的侧栏切换、空间名称、搜索、更多操作和新建会话共用一次 Rust 注册。实际挂载数量随布局和可用性变化。搜索入口处在菜单里时由网页处理，只有标题栏上可见的搜索按钮会单独注册。
- 右击空间名称打开当前空间设置。其他按钮的右击不创建会话。AppKit 负责鼠标跟踪，网页按钮保留绘制、键盘、辅助功能、菜单锚点和对话框的现有行为。
- 只有实际命中的可用目标参与注册。Rust 拒绝重复标识、互相覆盖、越界或非有限数值的整组布局。弹窗、菜单和悬浮侧栏沿用网页交互。窗口缩放或按钮几何变化后重新测量。切换会话或空间时退役旧通道，避免延迟到达的新建动作继承错误的工作目录。

## 证据

dist-mobile/reviews/t68 下的 red.log 和 search-red.log 记录了扩展前的两次预期失败。其余入口如下。

- five.log 使用产品 Rust 类验证五个 NSButton 的动作，合成右鼠标事件仅在空间按钮上产生设置请求。覆盖重复、重叠与无效布局。
- dom.log 在无头工作台中核对菜单方向键、Esc 焦点返回、右键设置、搜索宽度断点、窄栏、切换会话后的旧事件和新建弹窗去重。native-space.png、native-more.png 为模拟桥接截图。
- toggle-joint.json 使用隐藏 WKWebView 与真实 AppKit 按钮，按坐标命中后调用 performClick。验证空间和更多菜单打开后移除原生按钮、收起与重新固定、仅出现一个新建弹窗。测试桥代替生产 Tauri 传输。
- build-final.log、cargo.log 为前端构建及 Rust 测试。idle-final.json 中的 remounts 同时计入标题栏和列表。离屏验证不能替代物理鼠标跟踪、真实 VoiceOver、系统全屏和持续功耗实测。

## 复测

```sh
export HAPPIEST_TEST_ARTIFACTS="$PWD/dist-mobile/reviews/t68"
mkdir -p "$HAPPIEST_TEST_ARTIFACTS"
node scripts/test-space-workspaces.mjs --titlebar-toggle
node scripts/test-space-workspaces.mjs --webkit-offset --joint --toggle-joint
sh scripts/test-mac-sidebar.sh
HAPPIEST_PERF_SCENES=sidebar-web,sidebar-native node scripts/test-idle-performance.mjs --json "$HAPPIEST_TEST_ARTIFACTS/idle-final.json"
npm run build
(cd src-tauri && cargo test --lib)
```
