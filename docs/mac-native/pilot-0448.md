# 0.4.48 · 悬浮侧栏精确纵向滚动

Mac「设置 → 通用 → 外观 → 原生会话列表（试用）」保持原默认值。折叠侧栏后靠近左边缘，列表完全滑出并稳定后接管精确纵向输入。短列表、关闭试用和 Option+Tab 预览沿用原交互。

## 交接方式

- src/main.tsx 与 src/mac-sidebar.ts 区分悬浮显示和固定显示。悬浮时仅启用滚动位置同步，保留 WebKit 的行绘制、事件与辅助功能。不会在终端上方添加整块可点击的原生列表。
- src/mac-rail-wheel.ts 检查可见性、动画完成、列表命中及高度。暂停动画后仅依赖 transitionend 可能错过接管时机，现同时监听动画完成并核对当前代次。旧动画、旧空间和旧滚动回调不能覆盖新位置。
- src-tauri/src/mac_sidebar/rail.rs 新增 floating 标志，沿用侧栏 430 点宽度上限，普通窄栏仍按 220 点限制。保留现有边缘延迟、离开缓冲、阴影和手势逻辑。

## 复现

```sh
export HAPPIEST_TEST_ARTIFACTS="$PWD/dist-mobile/reviews/native-0448"
node scripts/test-space-workspaces.mjs --webkit-offset --float-probe
node scripts/test-space-workspaces.mjs --webkit-offset --archive-probe
```

- red.log 记录移除 A-43 临时注入后 0.4.47 缺失滚动登记。final.log、float-light.json、float-dark.json 是直接运行应用源码的结果。试用关闭时原生输入放行。
- 两个主题分别测试短暂路过、动画中途 Esc、暂停两次再恢复、移出 80 ms 后移回、禁用动画后展开。悬浮原生滚动 240 px，另一个独立 WebKit 事件再移动 20 px。撤销登记后旧回调不能改位置，浮层外的原生请求放行。
- 工作台宽 1262 px，原终端保持连接。悬浮行的 pointerdown、wheel、click 没有传入下方工作区。Option+Tab 预览「研究」期间不接管，松开后切换并收起。重新固定后恢复一个包含 61 个目标的原生滚动视图。
- window.log 的双窗口 52 项通过，leak.log 故意放行后检测到 38 项错误。archive.log 记录归档回归。测试使用隐藏的系统 WKWebView、测试桥和合成事件。未测实体触控板、前台合成、独立网页窗口遮挡和真实 Tauri 通道延迟。
