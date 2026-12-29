# T-69 · Mac 分隔条离屏验证

2026-12-29，0.4.53 工作树。只增加测试，未启用产品原生分隔条。

## 验证结果

- 无头 Chromium 加载真实工作台和 PanelResize，使用隔离会话、模拟 Tauri 通道与 CDP 鼠标键盘事件。原生侧栏试用关、开各 19 步，轨迹一致。1280 × 900 下初始 252px，向右越界限制为 430px。连续拖到原始宽度 112、111、117、118px 时，实际宽度依次为 148、108、108、148px。移出把手仍能拖动，释放捕获后继续移动保持 330px。
- 左右键每步 16px，最小宽度左键收窄，右键恢复 148px。Home 和窄栏双击均回到 252px。逐步核对实际宽度与 aria-valuenow。打开会话详情后左栏变成 232px，右栏按剩余 1048px 的 1/3 到 2/3 限制，读数为 349 和 699px，核对实际网格列宽。原终端连接 ID 保持不变。
- Rust 在禁止激活的 AppKit 进程内创建两个不可见 NSWindow，直接向各自 NSView 派发合成 NSEvent。按前端轨迹逐步移动第一个把手，第二个窗口交错拖动。验证按下点到当前位置的累计位移、拖出窗口、卸载取消、松手后忽略迟到事件、双击只产生一次复位，以及把手不接收键盘焦点、不拖窗、不提供第二个无障碍元素。
- 负对照只在临时编译副本中将 locationInWindow 改成 convertPoint_fromView 的局部坐标。第二步预期 648pt，实测 545pt，恰好少了首步的 103pt。窗口坐标版本通过。

## 接入边界

建议先仅在 Mac 试用中接管左栏鼠标输入。按窗口维护拖动序号，起点和累计位移使用窗口坐标，转换为 CSS 像素一次。前端沿用同一套宽度限制、滞回、焦点、键盘和无障碍逻辑。移动时保持原把手，切空间、窗口失焦或卸载必须取消旧拖动。右栏随详情布局变化，继续沿用现有逻辑。

本次分层测试未经过系统真实鼠标捕获、WKWebView 与 AppKit 之间的异步事件通道或 VoiceOver。接入前还需联合验证快速反向越过收窄阈值、丢失释放、缩放、旧事件及拖动期间触发的布局更新。

## 复测

在仓库根目录使用 Mac Rust 工具链执行。证据目录下保留 divider.json、divider-rail.png、divider-reset.png、web.log、native.log、negative.log 和 default.log。

```sh
export HAPPIEST_TEST_ARTIFACTS="$PWD/dist-mobile/reviews/t69"
mkdir -p "$HAPPIEST_TEST_ARTIFACTS"
node scripts/test-space-workspaces.mjs --divider-probe
SIDEBAR_DIVIDER="$HAPPIEST_TEST_ARTIFACTS/divider.json" sh scripts/test-mac-sidebar.sh
sh scripts/test-mac-sidebar.sh
npm run check:rules
```
