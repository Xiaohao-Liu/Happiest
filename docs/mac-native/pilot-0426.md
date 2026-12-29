# Mac 普通会话分组头 · 0.4.26

2026-12-28 · T-9 · A-5 后的第五步

## 试用方法

Mac 设置 → 通用 → 外观 → 原生会话列表（试用）。首次默认关闭，升级延续上版选择。

1. 按目录分组，收窄侧栏。核对文件夹名、第二行中间缩略的路径与右端会话数。悬停仍可查看完整路径。
2. 点击分组头，箭头由向下变为向右。即使所有组均已收起，也保留标题、路径和会话数。点分组置顶按钮应只改变置顶状态。
3. 重新展开后横滑空间。原生绘制和网页列表应一起切换，终端交互保持不变。若有重影，可在原处关闭试用。

## 实现

工作台提供完整可见分组按钮的坐标、目录缩略文字、主题前景色、计数和 aria-expanded。AppKit 使用原有会话行容器排版标题与数字，按原 24 单位图标网格绘制圆头、圆角的箭头。标题留出图钉和间距，数字右对齐。原生绘制确认后，网页让出对应的文字及箭头。图钉、操作列、悬停、焦点、读屏和键盘交互仍在原按钮上。未改变 Android 和极窄图标栏。

## 证据与重跑

| 主题 | 展开原生层 | 收起原生层 | 网页回退 |
| --- | --- | --- | --- |
| 浅色 | [展开](../../dist-mobile/reviews/native-0426/light-group-open-appkit.png) | [收起](../../dist-mobile/reviews/native-0426/light-group-closed-appkit.png) | [工作台](../../dist-mobile/reviews/native-0426/light-group-fallback.png) |
| 深色 | [展开](../../dist-mobile/reviews/native-0426/dark-group-open-appkit.png) | [收起](../../dist-mobile/reviews/native-0426/dark-group-closed-appkit.png) | [工作台](../../dist-mobile/reviews/native-0426/dark-group-fallback.png) |

- [旧版失败](../../dist-mobile/reviews/native-0426/happiest-0426-red.log) 可复现普通会话已投影、分组头缺失。新工作台样本含六个会话，目录显示为 `/fixture/ver…/测试/Prototype`，展开和收起时均保留数字 6。
- `node scripts/test-mac-sidebar.mjs` 另测置顶标题避让图钉、12 条会话计数、单独改变 aria-expanded、弹窗遮挡和横滑回退。
- `HAPPIEST_TEST_ARTIFACTS="$PWD/dist-mobile/reviews/native-0426/workbench" node scripts/test-space-workspaces.mjs` 生成真实工作台快照。使用 `SIDEBAR_FIXTURES="$PWD/dist-mobile/reviews/native-0426/workbench" sh scripts/test-mac-sidebar.sh` 离屏回放。[2× 像素检查](../../dist-mobile/reviews/native-0426/happiest-0426-pixels.log) 中两种主题下箭头有效覆盖范围均为展开 16×9、收起 8×16 像素。各文字列均有像素。

原生层截图有透明背景，仅包含 AppKit 负责的部分。没有前置用户窗口。实窗合成、触控板、跨屏缩放和 VoiceOver 仍需试用核对。未测量性能变化。
