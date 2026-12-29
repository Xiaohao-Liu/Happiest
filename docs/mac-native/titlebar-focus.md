# 标题栏切换按钮离屏验证 · T-1

2026-12-29，基于 0.4.53 工作区。仅更新测试，未接入产品，未打包。

## 两层验证

1. 系统 WKWebView 运行实际工作台组件与锁定版本的 Tauri 拖窗脚本，拦截拖动和双击最大化命令。每个标题栏采样一个有效拖动点，检查按钮四边内侧、可聚焦属性和英文辅助名称。覆盖 760、900、1100、1280 pt 以及 1100 pt 空闲对照。每组验证宽栏、双窗格、模拟全屏、隐藏、悬浮、窄栏和恢复。
2. Swift AppKit 试验将第一步的坐标转换到隐藏窗口中的 WKWebView，在同一位置放置一个 NSButton。使用 hitTest 检查内外边界。用另一个隐藏窗口记录第一响应者和独立动作次数。键盘检查直接向按钮传入合成的 NSEvent，按压通过目标动作计数。

| 检查 | 实测 |
| --- | --- |
| 可见与隐藏 | 35 个可见，10 个隐藏，隐藏后原位置不可命中 |
| 按钮边缘 | 四边内侧 140 点命中，外侧 140 点均未命中 |
| 标题栏空白 | 按钮可见时的 70 个拖动样点均未命中按钮，网页拖动、双击命令序列正确 |
| 焦点 | 按钮取得焦点后隐藏，交还所属窗口网页。另一窗口第一响应者保持，收到 0 次操作 |
| 激活 | 程序点击、辅助按压、空格、回车各 35 次，共 140 次。自动重复、Command+空格、失焦后的回车、禁用和隐藏时的辅助按压不触发 |
| 反例 | 临时删除重复按键保护，触发 key activation count。临时扩大按钮四边 2 pt，触发 outside edge |

## 接入条件

原生按钮只在工作台当前有效、可见且启用时处理输入。隐藏或移除时，只有自己持有焦点才交还所属网页。按钮范围使用网页布局测量值，保留相邻拖动区。接入时需避免 DOM 与原生双重键盘入口和双重辅助功能节点。

本次分别验证网页与原生按钮，没有在同一运行中接入正式 Rust 事件桥。未验证物理拖窗、真实全屏、系统 Tab 遍历、VoiceOver 朗读和终端输入法恢复。不能将程序点击等同于真实鼠标全链路。

## 复测

从仓库根目录运行，使用本地 Rust 工具链及系统 Swift。全程不显示测试窗口。

```sh
D="$PWD/dist-mobile/reviews/titlebar-focus"
mkdir -p "$D"
export HAPPIEST_TEST_INSETS_LIB="$D/insets.dylib"
sh scripts/test-chrome-insets.sh
HAPPIEST_TEST_ARTIFACTS="$D" node scripts/test-space-workspaces.mjs --webkit-offset --titlebar-probe
swiftc scripts/test-titlebar-toggle.swift -o "$D/toggle"
"$D/toggle" "$D"/chrome-*.json
```

本次复用了 chrome-a54/insets.dylib。原始证据在 dist-mobile/reviews/titlebar-focus 下的 web.log、chrome-*.json、native.log 和 negative.log。
