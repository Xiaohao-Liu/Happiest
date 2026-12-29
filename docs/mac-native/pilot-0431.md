# 0.4.31 · Tied 成员右键菜单

2026-12-28 · A-11 / T-17

Mac「设置 → 通用 → 外观 → 原生会话列表（试用）」默认关闭。启用后，展开 Tied 组，在成员行或省略号上右键即可打开 Rust + AppKit 菜单。左键点击省略号仍显示原网页菜单。折叠组、窄栏卡片、归档列表、Android 沿用原交互。

## 使用与作用范围

- 第一项「打开 Room 面板」打开该组的面板。未开启 Room 时展示配置，由用户决定是否开启。
- 置顶、取消置顶、移动和归档作用于整组。归档继续使用原有确认和摘要模型选项。
- 「结束并移除」与整组归档之间有分隔线，确认框只显示选中的会话。复制、静音、编辑等仍调用原按钮。
- 菜单打开后换组、成员变化、目标消失或忙碌时，旧选择失效。原生请求失败且目标有效才显示网页菜单，取消选择不打开备用菜单。

菜单仅传输动作标识、标题和启用状态。组 ID 和成员键留在工作台本地比对。Rust 检查动作范围，普通菜单拒绝整组动作，Tied 菜单拒绝同名的单会话置顶、移动或归档动作。

## 验证

- `sh scripts/test-mac-sidebar.sh` 构造真实 NSMenu，覆盖 11 个操作和 5 条分隔线，检查 Room、整组归档和单成员结束的回调，混用范围被拒绝。
- `HAPPIEST_TEST_ARTIFACTS="$PWD/dist-mobile/reviews/native-0431/menu" node scripts/test-space-workspaces.mjs --session-menu` 使用隔离数据、真实工作台和模拟系统回执。改动前 Tied 成员未进入 Rust 菜单。改动后从第二成员发起整组移动，检查两位成员进入目标空间、另一个组的两位成员仍在原空间。另测置顶切换、Room 归属、成员变化、归档和结束确认、原生失败、开关关闭及普通菜单回归。
- [Room](../../dist-mobile/reviews/native-0431/menu/tied-menu-room.png) · [整组移动](../../dist-mobile/reviews/native-0431/menu/tied-menu-move-group.png) · [整组归档](../../dist-mobile/reviews/native-0431/menu/tied-menu-archive-group.png) · [单成员结束](../../dist-mobile/reviews/native-0431/menu/tied-menu-end.png)

截图为工作台收到菜单选择后的结果。测试未前置用户窗口、操作真实会话或确认删除。菜单在真实桌面的定位、VoiceOver 和多屏焦点未实测。
