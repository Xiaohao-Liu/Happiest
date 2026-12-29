# Mac 归档侧栏 · 0.4.27

2026-12-28 · T-12 · A-6 后的第六步

## 试用

Mac 设置 → 通用 → 外观 → 原生会话列表（试用）。沿用已有选择，首次默认关闭。打开侧栏独立的归档图标。

1. 普通会话显示归档盒，Tied 组显示链接图标，归档时间后保留 Tied。长标题与时间沿用两行排列。AppKit 使用界面已经排好的本地时间，不再解析时间戳。
2. 点击条目显示详情，仅当前条目有选中底色。查看详情不启动终端。仍需选择目标空间，再手动恢复。
3. 横滑预览时保留当前详情，放手后切至最后一个空间。回到归档，核对选中的条目。关闭试用开关即可恢复网页绘制。

## 证据

| 主题 | 普通会话选中 | Tied 组选中 | 网页回退的完整工作台 |
| --- | --- | --- | --- |
| 明亮 | [原生层](../../dist-mobile/reviews/native-0427/light-archive-single-appkit.png) | [原生层](../../dist-mobile/reviews/native-0427/light-archive-group-appkit.png) | [工作台](../../dist-mobile/reviews/native-0427/light-archive-fallback.png) |
| 暗黑 | [原生层](../../dist-mobile/reviews/native-0427/dark-archive-single-appkit.png) | [原生层](../../dist-mobile/reviews/native-0427/dark-archive-group-appkit.png) | [工作台](../../dist-mobile/reviews/native-0427/dark-archive-fallback.png) |

- [旧版复现](../../dist-mobile/reviews/native-0427/happiest-0427-red.log) 中归档详情已经打开，归档标题一直未交给 AppKit。原因是工作台启用条件排除了归档，投影也没有读取归档按钮。
- [原生测试](../../dist-mobile/reviews/native-0427/happiest-0427-pixels.log) 在 2× 离屏位图核对标题、时间和两个图标有像素，仅选中行有底色，底色与主题采样相符。归档盒和链环使用 Rust 的 NSBezierPath 按现有 Lucide 图形绘制。图标或任一文字列不可用时，行整体保留网页绘制。
- [整行回退测试](../../dist-mobile/reviews/native-0427/happiest-0427-guard.log) 使用 `node scripts/test-mac-sidebar.mjs` 模拟禁用按钮、隐藏时间列和重新启用，核对标题、图标和选中底色同时恢复。
- [交互测试](../../dist-mobile/reviews/native-0427/happiest-0427-restore.log) 从工作台入口验证两个归档条目的类型、标题、时间、选中切换、横滑、返回选中项和指定 Gamma 后恢复至普通 Tied 成员列表。测试使用隔离数据和模拟存储，无用户归档变更。

重跑时先执行 `HAPPIEST_TEST_ARTIFACTS="$PWD/dist-mobile/reviews/native-0427/workbench" node scripts/test-space-workspaces.mjs`，再执行 `SIDEBAR_FIXTURES="$PWD/dist-mobile/reviews/native-0427/workbench" sh scripts/test-mac-sidebar.sh`。

透明原生层截图与网页回退截图来自两个阶段。实际 Mac 窗口合成、触控板、跨屏缩放及 VoiceOver 仍需试用核对。没有在用户桌面前置窗口。归档内容、恢复后端、Android 行为未改。
