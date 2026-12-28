# 0.4.10 统一 UI 整改交付

2026-12-27。A-6 已验收统一规范与代表稿，本轮按既有 React/CSS 体系落地。版本在 npm、Cargo、Tauri 五处同步为 0.4.10。

## 可审查产物

- [统一规范](unified-spec.md)、[交互契约](interaction-contract.md)、[全页面映射](page-traceability.md)、[工程审查](engineering-audit.md)、[整改清单](fix-plan.md)。保留基线、代表稿和复核记录。
- [公共 UI 实施](implementation-shared.md)：UI-001、003–009、011，含 35 项真实组件/完整前端测量和 12 色 × 双主题矩阵。
- [Room 实施](implementation-room.md)：UI-002、010、T-10 两项缺陷、精确公告 dismiss 与单次限制；含失败基线和修复后证据。
- [轮换焦点实施](implementation-rotation-focus.md)：T-16 正确认填入后的关闭/焦点顺序，以及用户新意图优先的确定性回归。
- [终端网格实施](implementation-terminal-fit.md)：T-15 连续拟合递减问题、真实 xterm 红绿与手机/HD 镜像回归。
- [独立复核](implementation-review.md)：覆盖真实侧栏切换、45 秒超时和 90 秒不重放、公共控件与配色、原生边界。

## 本轮行为

目标选择防止输入法确认误选；下拉随滚动定位；设置标题、分类与正文结构统一；机器详情同层进入并返回来源；Tied 草稿/保存语义清晰；Overleaf 加载、空、失败与恢复可区分；系统标签跟随语言；辅助文本可读性提升。

Room 在组间切换时保留开合、宽度、页签与草稿。显式关闭会保留；组外暂隐不丢状态；同组新一轮清理旧轮内容；短屏图和输入区互让。排队、正在准备、忙碌和结果未知分开表达。未知投递结果隔离保留、不自动重放。AGY 只对已核实的被动新模型公告发送一次受保护的 Esc，之后另次调度仍须重新验证输入框。

## 安装产物

- Mac ad-hoc：`dist-mobile/releases/0.4.10/Happiest.app`
- Mac ZIP：`dist-mobile/releases/0.4.10/Happiest-macOS.zip`
- Android：`dist-mobile/releases/0.4.10/Happiest-Android-arm64.apk`；最新副本 `dist-mobile/Happiest-Android-arm64.apk`
- 独立个人签名副本：`~/Library/Application Support/Happiest Local Builds/0.4.10/Happiest.app`，不进入发布归档。

最终整轮工作台回归退出 0，35 项共享 UI、14 项终端拟合、85 项 Node、131 项默认 Rust、23 项 Room Python、4 项隔离 Room PTY 与设计投递/快捷键检查通过。第一次整轮的会话轮换焦点超时已追踪为关闭竞争并由 T-16 单独修复，红绿证据和完整回归记录见实施报告。

构建和签名验证结果记在 RELEASES.md；源代码本轮不执行 commit、tag、push 或 GitHub release。PR 通过中央 Git Sync 处理，提交范围另见交接清单，实际推送需要房间决策卡授权。

真实系统输入法、物理手机/HD 的软键盘/安全区和辅助功能仍为平台实测边界；后台测试没有向用户的真实 CLI 发送测试唤醒。

## 实际界面截图

以下是真实前端组件的隔离数据截图，不是代表稿：

![Room 手机界面](../../dist-mobile/reviews/ui-implementation/room/room-phone-zh-dark.png)

![设置中的 Overleaf 账号](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-shared/colors/settings-overleaf-ok.png)

## 提交 PR 的具体范围

本地 HEAD 为 `0ca8dbd`，待同步内容包括尚未提交的 0.4.7–0.4.10：Room 基础功能与可靠性、统一 UI 实施及规范、已有 Android/LAN 改动、配套回归与五处版本同步。完整清单见 [PR 交接](pr-handoff-0.4.10.md) §1 与最终边界 §5。

待决策卡允许后，由 Git Sync 建立 `release/0.4.10-unified-ui`，按清单提交、推送分支并创建 PR，交用户审阅合并。本次授权仅为分支 PR；main、合并、tag、GitHub Release 与网站发布另行处理。本地配置、临时图、Python 缓存与构建产物均排除，已有无关文件保留。
