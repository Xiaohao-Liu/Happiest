# Mac 会话行图标和静态状态 · 0.4.24

2026-12-28 · T-6 · A-3 后的第三步

## 试用

Mac 设置 → 通用 → 外观 → 原生会话列表（试用）。保留上版选择，首次使用默认关闭。随时关掉即可恢复网页列表，无需重连。

1. 在普通会话和已展开的 Tied 组中核对三个 Agent 的图标大小、透明度和形状。悬停提示应正常，点击图标应选中同一行。
2. 留意会话从空闲进入运行再返回空闲时的状态点。运行时仍由网页显示脉冲，空闲时只显示一个静态点。后台仍是空心环。
3. 上下滚动、横滑预览空间、打开弹窗，确认图标和标题一起回退。双窗格高亮与 Tied 的 Monitor 行保持上一版布局。

## 实现和边界

AppKit 根据会话行内相对位置绘制图标与空闲、未知、不可用实心点。三份 SVG 在编译时嵌入，按需解码并缓存。仅接受枚举值，前端无法传入任意图片地址、文件路径或图形代码。解码失败、坐标越界或快照过期时，网页保留绘制权。原生层不接收输入。网页继续提供提示、无障碍信息、未读活动徽标和动态状态。折叠组、窄栏、Android 及终端均保持原路径。

## 可重复验证

| AppKit 离屏样本 | 24×24 采样中透明度超过 10% 的点数 | 48×48 与 Chromium 平均绝对透明度差（0–255） |
| --- | ---: | ---: |
| [Claude](../../dist-mobile/reviews/native-0424/claude.png) | 269 | 1.70 |
| [Codex](../../dist-mobile/reviews/native-0424/codex.png) | 421 | 1.30 |
| [Antigravity](../../dist-mobile/reviews/native-0424/antigravity.png) | 128 | 0.61 |

表格的点数来自 `sh scripts/test-mac-sidebar.sh`。单图用 24pt 放大验证图形，正式列表使用页面实际大小。透明度差为本次 2× 离屏截取与 headless Chromium 48px Canvas 的一次性逐像素对照，[原始测量](../../dist-mobile/reviews/native-0424/happiest-0424-compare.log)。未测量性能收益。

原 Codex SVG 紧凑圆弧参数在 CoreSVG 上解码成功但轮廓缺失，[旧图回放](../../dist-mobile/reviews/native-0424/happiest-0424-redsvg.log) 仅 304 点。只在圆弧标志之间补空格，浏览器修改前后 RGBA 一致，[修正后](../../dist-mobile/reviews/native-0424/happiest-0424-native.log) 通过覆盖率检查。

- `node scripts/test-mac-sidebar.mjs` 验证透明度、空闲切换运行、弹窗、横滑、延迟确认、禁用和不可用回退。
- `HAPPIEST_TEST_ARTIFACTS="$PWD/dist-mobile/reviews/native-0424/workbench" node scripts/test-space-workspaces.mjs` 验证普通双窗格、明暗主题 Tied 成员和工作台流程。
- 设置 `SIDEBAR_FIXTURES` 指向包含 light.json、dark.json、split.json 的工作台输出目录，再运行 `CORESVG_VERBOSE=1 sh scripts/test-mac-sidebar.sh`。检查实际 Rust 视图与无窗口 WKWebView 的挂载、复用、穿透和移除。

[明亮](../../dist-mobile/reviews/native-0424/light-appkit.png) · [暗黑](../../dist-mobile/reviews/native-0424/dark-appkit.png) · [双窗格](../../dist-mobile/reviews/native-0424/split-appkit.png)

以上图片只包含透明原生层。网页负责的运行状态和操作按钮不会出现在独立图中。未在用户桌面前置应用，实窗层叠、触控板、VoiceOver 和跨屏缩放仍需核对。下一步建议先覆盖折叠 Tied 组标题、角色和图标组合，再扩大到菜单和滚动。
