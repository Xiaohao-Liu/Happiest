# A-53 · 标题栏安全区联动实验

仅测试。0.4.52 的应用改动限于会话列表字重，未加入标题栏联动。

- scripts/webkit-offset.swift 创建隐藏的带标准按钮的 NSWindow。把按钮组右移 12 pt、下移 5 pt，模拟与当前经典布局不同的间距。Rust read_lights 从 WKWebView 实际所属窗口读取三个矩形，返回 96 和 49。
- 使用原始 CSS 的负对照在 1100 pt 折叠状态失败。按钮下缘为 44，活动入口从 44 开始，未留 5 pt 间隔，底边 58 超出标题栏 1 pt。记录见 raw/chrome-1100.json。
- scripts/titlebar-probe.mjs 只在测试页面注入样式，右侧预留改为 96，标题行增高以对齐按钮中心，折叠时最小高度调到 54，活动入口偏移调到 1。实测入口从 49 至 63，保持间距且未越界。全屏布局不套用普通窗口的预留。
- 760、900、1100、1280 pt 以及 1100 pt 浅色空闲对照，共 45 态，全部通过。覆盖悬浮、窄栏、双窗格、活动入口及弹出、按钮命中、拖动与双击命令。SDK 14.4 经典按钮。未操作真实全屏、跨屏缩放或系统动态重排。此实验是启动时读取，正式接入需另处理尺寸变化和旧结果失效。

## 重跑

```sh
export HAPPIEST_TEST_ARTIFACTS="$PWD/dist-mobile/reviews/chrome-a53"
mkdir -p "$HAPPIEST_TEST_ARTIFACTS"
export HAPPIEST_TEST_INSETS_LIB="$HAPPIEST_TEST_ARTIFACTS/insets.dylib"
sh scripts/test-chrome-insets.sh
node scripts/test-space-workspaces.mjs --webkit-offset --titlebar-probe
mkdir -p "$HAPPIEST_TEST_ARTIFACTS/raw"
HAPPIEST_TEST_ARTIFACTS="$HAPPIEST_TEST_ARTIFACTS/raw" node scripts/test-space-workspaces.mjs --webkit-offset --titlebar-probe --raw-insets
```

最后一条为预期失败的负对照。
