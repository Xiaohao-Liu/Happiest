# A-47 · 双窗格宽栏纵向滚动

建议在 Mac 原生列表试用中接入。0.4.49 保持原样。实验用 scripts/split-wheel-probe.mjs 在测试构建中把 splitTerminals 传给侧栏，仅固定宽栏双窗格且存在可拖动行时扩展滚动登记。scripts/test-mac-sidebar.sh 仅在临时 Rust 副本增加 split 字段，宽度上限沿用 430 pt。沿用独立 NSScrollView 算纵向偏移，行的鼠标命中与拖放仍归 WebKit。

## 对照与证据

窗口 1280 × 900，列表 231 × 607，内容高 2505。0.4.49 原生滚动处理返回 -1（放行）。实验中同一纵向事件返回 240，传给测试通道后 WebKit 顶部偏移为 240。终端区域纵向和侧栏横向均返回 -1。行中心命中 WKWebView，没有可点击的原生覆盖层。

- 连续三次回到单窗格，原生列表恢复在 240。再次分栏后原生覆盖层释放，保留草稿及位置。过期事件不改变列表。
- 宽栏右键触发含 10 项的原生菜单请求，模拟取消后保留草稿。点击另一行打开对应会话。宽栏、窄栏和悬浮栏分别通过取消拖放、拒绝异空间目标、上下窗格投放和移动已打开会话。宽栏拖动期间原生滚动放行。移动已打开会话仍有一次断开再附着。
- 横滑预览「研究」时暂停登记，取消后仍为 240。实际切到「研究」为 0，回「开发」恢复 240、原窗格选择和滚动通道。
- 隐藏 WKWebView + Rust AppKit。滚轮使用合成 NSEvent，偏移由测试桥转交，空间手势另行注入。未覆盖实体触控板惯性、真实系统菜单跟踪、Tauri 通道延迟或 SSH 重连。结果证明交互可行，未测帧率收益。

## 重跑

```sh
export HAPPIEST_TEST_ARTIFACTS="$PWD/dist-mobile/reviews/split-a47"
mkdir -p "$HAPPIEST_TEST_ARTIFACTS"
node scripts/test-space-workspaces.mjs --webkit-offset --drop-probe
node scripts/test-space-workspaces.mjs --webkit-offset --drop-probe --split-wheel
npm run check:rules
```

两组退出 0。baseline.log 和 drop-*.json 对应现版，probe.log 和 split-*.json 对应实验。产品文件摘要与 0.4.49 相同。
