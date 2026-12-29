# T-70 · 左侧分隔条联合验证

2026-12-29，0.4.53 工作树，测试夹具阶段。两个未显示的 NSWindow 共用 Rust 动态库，各自承载一个非持久化 WKWebView。主窗口使用 100%，第二个窗口使用 125% 实际页面缩放。

## 联合链路

脚本从真实工作台读取左侧分隔条矩形。Rust 在对应 WKWebView 上定位 NSView，检查命中，按测试轨迹派发合成 NSEvent。拖动时保留同一控件，按窗口坐标计算累计位移，再用视图宽度与页面视口宽度之比转换。脚本通过 WKScriptMessageHandlerWithReply 异步接收结果，向真实 PanelResize 派发 PointerEvent。只有测试把手模拟指针捕获方法。每个窗口单独维护拖动序号，取消、松手和重新按下都能阻止旧批次影响新拖动。

17 步通过。两个窗口初始及双击复位均为 252px。主窗口在一次回调内先经过 111 再回到 117，保持 108px，继续到 118 展开至 148px，越界限制在 430px。另一个窗口移动 85pt 后增加 68px，达到 320px。交错取消、重按、迟到投递、释放后继续移动以及各自复位均符合预期，拖动时 DOM 焦点保留在分隔条上。

## 两个反例

| 临时测试变体 | 预期 | 实测 |
| --- | --- | --- |
| 批次只送最后一个位置 | 经过 111px 后在 117px 仍收窄 | 第 2 步得到 148px，应为 108px |
| 取消重按后不核对旧批次序号 | 125% 窗口保持 320px | 第 10 步误跳到 369px |

步号从 0 开始。原生接入应保留批次内跨阈值的样本，即使只绘制一次。接收端必须核对所属窗口、控件及本轮拖动序号。

## 复测与边界

```sh
export HAPPIEST_TEST_ARTIFACTS="$PWD/dist-mobile/reviews/t70"
node scripts/test-space-workspaces.mjs --webkit-offset --joint --divider-joint
SIDEBAR_DIVIDER="$PWD/dist-mobile/reviews/t69/divider.json" sh scripts/test-mac-sidebar.sh
npm run check:rules
```

原始证据在 dist-mobile/reviews/t70/ 下的 divider-joint.json、joint.log、stale.log、coalesce.log 与 t69.log。反例仅临时改变测试模块。未改应用入口、版本或安装包。真实系统鼠标捕获、失焦回调、Tauri Channel 调度和 VoiceOver 未由本夹具验证。应用接入时应抽取共享拖动逻辑，避免在正式环境模拟 DOM 捕获。
