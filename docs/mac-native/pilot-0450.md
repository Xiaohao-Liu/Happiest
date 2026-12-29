# 0.4.50 · 双窗格宽侧栏纵向滚动

Mac「设置 → 通用 → 外观 → 原生会话列表（试用）」开启时，双窗格的固定宽侧栏复用窄栏与悬浮栏的独立 AppKit 滚动视图。可拖动行仍由 WebKit 命中。单窗格沿用 0.4.49 的列表恢复逻辑。

- src/main.tsx 用实际可见的双窗格作为入口。src/mac-sidebar.ts 区分固定宽栏、窄栏、悬浮栏及归档。src/mac-rail-wheel.ts 仅在列表可见、可滚动、有可拖动会话行时登记双窗格宽栏。拖放期间调整窗口尺寸不会提前恢复滚动。
- src-tauri/src/mac_sidebar/rail.rs 增加默认关闭的 split 标志，正常宽栏上限 430 pt，窄栏仍为 220 pt。保留视口、窗口及命中区域校验。未修改终端输入、会话重连或 Android 交互。

## 复现

```sh
export HAPPIEST_TEST_ARTIFACTS="$PWD/dist-mobile/reviews/native-0450"
mkdir -p "$HAPPIEST_TEST_ARTIFACTS"
node scripts/test-space-workspaces.mjs --webkit-offset --drop-probe
```

移除 [A-47 实验](split-wheel-a47.md) 的前端源码注入和临时 Rust 改写。以上命令直接测试应用实现。0.4.49 的 red.log 记录缺少宽栏滚动登记，修复后 probe.log 退出 0。

| 证据 | 结果 |
| --- | --- |
| drop-wide.json | 231 × 607 列表纵向移动 240，横向和终端区域事件放行。命中 WKWebView。三轮切换偏移均为 240。右键产生 10 项菜单请求，取消后草稿保留。点击选择成功。 |
| drop-wide.json | 横滑预览取消后位置 240。切去研究为 0，回开发后恢复 240、双窗格及会话选择。拖动期间模拟 resize 后仍放行滚轮。 |
| drop-rail.json、drop-float.json、drop-wide.json | 取消和异空间投放不改变连接。上下投放保留另一侧模拟草稿。已打开会话跨窗格移动仍有一次断开再附着。 |
| drop-disabled.json | 关闭试用后原生处理返回 -1，交给 WebKit。 |

隐藏 WKWebView 与 AppKit 使用测试桥和合成事件。未测实体触控板惯性、真实菜单跟踪、真实 SSH 重连和端到端帧率。
