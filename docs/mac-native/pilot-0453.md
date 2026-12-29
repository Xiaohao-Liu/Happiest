# 0.4.53 · 每个 Mac 工作台独立测量标题栏

开启「设置 → 通用 → 外观 → 原生会话列表（试用）」时生效。沿用系统三色按钮、现有拖动和双击处理。没有添加第二套标题栏或额外可点击图层。

## 实现

- src-tauri/src/mac_sidebar.rs 只接受工作台 WebView 的请求，在主线程从该 WKWebView 读取窗口与 pageZoom。mac_sidebar/insets.rs 校验三颗按钮的归属、可见性、尺寸、顺序与视口，将最后一个按钮右边缘加 6 pt、最下缘加 5 pt 后转换为 CSS 像素。遇到全屏、无窗口、无有效矩形、缩放或视口不匹配时返回空。
- src/mac-titlebar.ts 在初次启用、窗口 resize、focus、pageshow 和退出全屏时测量。70 ms 合并连续事件，不轮询。忽略过期回复，值相同不写样式。测量失败、关闭试用或进入全屏时撤销测量覆盖。
- src/desktop.css 维持原有非全屏最低留白 84 / 44 px。需要更大空间时增大宽栏左侧留白、窄栏标题区高度和折叠活动入口空间。测量有效时将活动入口的底部纳入标题栏。未改 Android。

## 证据

dist-mobile/reviews/chrome-a54 下 red/probe.log 为修复前退出全屏布局后留白仍为 84 的失败。probe.log 和 chrome-*.json 为右移 12、下移 5 pt 的偏移验证，应用读取 96 / 49，折叠活动入口位于 y=49。切换全屏布局、模拟旧读数晚到、读数无效和恢复均通过。disabled 下关闭试用时不调用测量，保留默认布局。每组包括 760、900、1100、1280 pt 和 1100 pt 空闲对照，共 45 个状态。

disabled/insets.log 含原生两窗 21 项检查及 5 个缩放用例。100%、125%、80% 的 Rust 输出分别为 84/44、68/36、105/55，前端对小于原留白的值使用最低留白。过期视口和无效缩放拒绝。测试使用产品 Rust 测量函数与隐藏 WKWebView，前端通过测试桥接收读数，采用实际应用 CSS。没有在用户桌面操作真实全屏过渡、跨屏切换、Liquid Glass 或正式 Tauri IPC。

## 重跑

```sh
export HAPPIEST_TEST_ARTIFACTS="$PWD/dist-mobile/reviews/chrome-a54"
mkdir -p "$HAPPIEST_TEST_ARTIFACTS/disabled"
export HAPPIEST_TEST_INSETS_LIB="$HAPPIEST_TEST_ARTIFACTS/insets.dylib"
sh scripts/test-chrome-insets.sh
node scripts/test-space-workspaces.mjs --webkit-offset --titlebar-probe
HAPPIEST_TEST_ARTIFACTS="$HAPPIEST_TEST_ARTIFACTS/disabled" node scripts/test-space-workspaces.mjs --webkit-offset --titlebar-probe --raw-insets
```

与 A-53 实验脚本不同，当前 --raw-insets 显式关闭原生试用，检查不登记和不干扰现有控件，不再向页面注入候选 CSS。
