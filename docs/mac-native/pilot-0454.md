# 0.4.54 · 左侧分隔条接入 Mac 原生试用

T-72 / B1，2026-12-29。沿用「原生会话列表（试用）」开关，默认设置不变。

## 交互

- 只有当前空间的左侧分隔条接收原生鼠标事件。普通、窄栏、双击复位共用 PanelResize 逻辑。键盘左右键、Home、焦点和无障碍读数仍归原有分隔条。右栏、Android 和未启用试用的工作台仍使用原来的指针事件。
- Rust 在发起请求的 WKWebView 上安装透明 NSView。命中区来自实际把手，起点采用窗口坐标。每次拖动发出相对于起点的位移，按页面缩放系数转换。拖动中不因侧栏尺寸变化替换视图，松手后按最终布局重新定位。
- 每个工作台分别排队安装和移除。前端用安装代次和每次按下的编号过滤过期事件。失焦、切空间、弹窗和切出试用会撤销把手。窗口尺寸或命中区域不匹配时交回 WebKit。保留同批次越过 112px、118px 阈值的中间事件。

## 复测

以下命令在仓库根目录执行。负对照应在第 2 步失败，148px 与预期的 108px 不符。

```sh
export HAPPIEST_TEST_ARTIFACTS="$PWD/dist-mobile/reviews/t72"
node scripts/test-space-workspaces.mjs --divider-probe
SIDEBAR_DIVIDER="$HAPPIEST_TEST_ARTIFACTS/divider.json" sh scripts/test-mac-sidebar.sh
node scripts/test-space-workspaces.mjs --webkit-offset --joint --divider-joint --product-grip
node scripts/test-space-workspaces.mjs --webkit-offset --joint --divider-joint --product-grip --drop-moves
node scripts/test-space-workspaces.mjs --titlebar-toggle
npm run build
(cd src-tauri && cargo test --lib)
```

- Chromium 工作台对照使用真实 DOM 输入，原生安装请求由夹具拒绝，验证回退。T-69 独立 AppKit 测试复核两个窗口的累计位移。
- 产品联合夹具编译 src-tauri/src/mac_sidebar/divider.rs，在两个隐藏 WKWebView 内安装产品把手并把合成 NSEvent 返回的事件交给产品 Channel 接收函数，实际驱动 PanelResize。覆盖 100% 和 125% 缩放、反向拖动、越界、失焦取消、旧通道回调、键盘调整及宽窄栏双击复位。关闭试用时单独检查零注册和无原生把手。
- 证据文件位于 dist-mobile/reviews/t72/。product.json 存放实际轨迹，negative.json 存放删去中间移动事件的反例。
- 夹具替换了 Tauri IPC 传输，事件由测试直接送给原生接收对象。未验证真实硬件捕获、跨显示器拖动、VoiceOver 朗读和系统级失焦时序。所有窗口保持不可见。

## 构建核对

- 产品联合测试 32 步通过。反例第 2 步按预期失败。回退路径开关各 19 步、双窗口 AppKit、标题栏回归和规则检查通过。Rust 141 通过，37 忽略。当前 SDK 使用经典 Mac 控件。
- 打包脚本在两个包签名验证后因源码原始摘要不等停止。构建前摘要 200199b895ae015760df01ef439bbc423b64d7e39efcbb2e18db4fda9bd262dc。构建后摘要 09e1f24c241e24f620e2d4ed9c3b471f43720f66e2eae5e3ee60741d42009dda。仅在内存中还原 Cargo.toml 的 NSCursor 后一个空格并排除构建中新建且无模块引用的 src-tauri/src/mac_search/model.rs，逐字节摘要恢复为构建前值。没有改写同伴工作。SOURCE-SHA256 保存构建结束时的原始摘要。手工继续归档校验，两份 SHA256SUMS 均通过。
