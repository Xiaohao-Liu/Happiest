# 82场景设计追溯表

2026-12-26，统一规范0.3沿用本索引，并继承主规范§9–11的重新布局/组级与本轮边界。来源：[工程入口和逐行状态](engineering-audit.md)，全部82个ID；父级目标：[主规范](unified-spec.md)；交互继承：[交互契约](interaction-contract.md)；现状证据：[截图覆盖](screenshot-coverage.md)。105份TSX文件均在工程矩阵显式引用。

每行继承工程矩阵对应ID的正常、异常、权限、键盘与跨端验收条件；本表把这些条件绑定到设计模板和公共控件，不重新创造不同状态机。场景优先级不是现存bug数量。证据列是范围说明，不是通过标记；新设计样板与真实应用截图严格分开。

| ID | 入口与源码 | 主规范对应 | 公共设计族 | 证据与未验证边界 |
| --- | --- | --- | --- | --- |
| W01 | 初次启动、空空间、连接入口 · `main.tsx:4167`、`session-cloud-background.tsx`、`clouds.ts`、`phone-workbench.tsx` | §4.1、§5工作台/导航、§6 | 导航、会话行、终端/分屏、菜单、分隔条 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| W02 | 展开、紧凑、窄栏、隐藏和临时揭示 · `sidebar-toolbar.tsx`、`sidebar-rail.tsx`、`sidebar-reveal.ts`、`desktop.css` | §4.1、§5工作台/导航、§6 | 导航、会话行、终端/分屏、菜单、分隔条 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| W03 | 空间圆点、菜单、归档、总览 · `space-switcher.tsx`、`space-activity.ts`、`space-mapping.ts`、`trackpad-scroll.ts` | §4.1、§5工作台/导航、§6 | 导航、会话行、终端/分屏、菜单、分隔条 | 现状手势/导航基线；新视觉未验收 |
| W04 | 空间设置、主题、筛选和分组 · `space-settings.tsx`、`spaces.ts`、`directory-label-view.tsx` | §4.1、§5工作台/导航、§6 | 导航、会话行、终端/分屏、菜单、分隔条 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| W05 | 会话行、置顶、Tied 折叠 · `main.tsx:3520–4000`、`session-pins.ts`、`agent-logo.tsx`、`tied-board.tsx` | §4.1、§5工作台/导航、§6 | 导航、会话行、终端/分屏、菜单、分隔条 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| W06 | 底部活动和完成 · `sidebar-activity.tsx`、`activity-state.ts`、`agent-completions.ts`、`agent-attention.ts` | §4.1、§5工作台/导航、§6 | 导航、会话行、终端/分屏、菜单、分隔条 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| W07 | 空间额度 · `space-quotas.tsx`、`agent-usage.tsx` | §4.1、§5工作台/导航、§6 | 导航、会话行、终端/分屏、菜单、分隔条 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| W08 | 全局搜索和地点跳转 · `session-search.tsx:121–155`、`jump-search.ts`、`jump-places.tsx` | §4.1、§5工作台/导航、§6 | 导航、会话行、终端/分屏、菜单、分隔条 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| W09 | 命令面板、地址输入、上下文菜单 · `desktop.tsx:59–80,188–239`、`native-form.tsx`、`src-tauri/src/mac_panels.rs` | §4.1、§5工作台/导航、§6 | 导航、会话行、终端/分屏、菜单、分隔条 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| W10 | 多窗口与空间保留 · `multi-window.tsx`、`shared-sync.ts`、`retained-space.tsx`、`workspace-operation.ts` | §4.1、§5工作台/导航、§6 | 导航、会话行、终端/分屏、菜单、分隔条 | 多窗口/Space基线；真实系统焦点待验 |
| W11 | 调宽、聚焦、分屏 · `panel-resize.tsx`、`terminal-deck.tsx`、`desktop.tsx` | §4.1、§5工作台/导航、§6 | 导航、会话行、终端/分屏、菜单、分隔条 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| W12 | 终端连接、镜像、接管、恢复 · `terminal-pool.ts`、`terminal-deck.tsx`、`session-polling.ts`、`main.tsx` | §4.1、§5工作台/导航、§6 | 导航、会话行、终端/分屏、菜单、分隔条 | 完整App终端基线；真机镜像/授权待验 |
| W13 | 浏览、输入、选择、链接 · `terminal-browsing.ts`、`terminal-ime.ts`、`terminal-gestures.ts`、`terminal-links.ts`、`terminal-clipboard.tsx` | §4.1、§5工作台/导航、§6 | 导航、会话行、终端/分屏、菜单、分隔条 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| W14 | 添加文件及路径插入 · `terminal-tools.tsx`、`session-file-drop.ts`、`terminal-drop-path.ts`、`main.tsx:4219` | §4.1、§5工作台/导航、§6 | 导航、会话行、终端/分屏、菜单、分隔条 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| W15 | 手机壳与系统返回 · `phone-workbench.tsx`、`android-corners.tsx`、`android-window.ts`、`workbench-scale.ts`、`dialog.tsx`、`back-navigation.ts` | §4.1、§5工作台/导航、§6 | 导航、会话行、终端/分屏、菜单、分隔条 | 手机/HD fixture；真实系统Back/软键盘/安全区待验 |
| S01 | 新建、安装与继续 · `main.tsx:4319–4408`、`session-agent-choices.tsx`、`session-history.tsx`、`tmux-install-panel.tsx` | §3、§5会话生命周期 | Dialog、字段、Agent选择、危险确认、结果提示 | coverage会话正常/空/错/加载图；写入场景待验 |
| S02 | 临时终端、匿名临时会话 · `session-dialogs.tsx:50`、`main.tsx:4349–4385` | §3、§5会话生命周期 | Dialog、字段、Agent选择、危险确认、结果提示 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| S03 | 新建并绑定 Tied · `session-tied-fields.tsx`、`tied-sessions.ts` | §3、§5会话生命周期 | Dialog、字段、Agent选择、危险确认、结果提示 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| S04 | 操作、改名、标签、移动、复制 ID · `session-actions.tsx`、`session-id-copy.tsx`、`session-dialogs.tsx:102`、`main.tsx:4431` | §3、§5会话生命周期 | Dialog、字段、Agent选择、危险确认、结果提示 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| S05 | 切换 Agent · `session-rotation.tsx` | §3、§5会话生命周期 | Dialog、字段、Agent选择、危险确认、结果提示 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| S06 | worktree 创建、状态和清理 · `worktree-ui.tsx:17,117,152`、`worktrees.ts` | §3、§5会话生命周期 | Dialog、字段、Agent选择、危险确认、结果提示 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| S07 | 归档与恢复 · `session-archives.tsx`、`archive-dashboard.tsx` | §3、§5会话生命周期 | Dialog、字段、Agent选择、危险确认、结果提示 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| S08 | 结束并移除 · `session-dialogs.tsx:12`、`src-tauri/src/session_removal.rs` | §3、§5会话生命周期 | Dialog、字段、Agent选择、危险确认、结果提示 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| M01 | 通用 · `workbench-settings.tsx`、`setting-controls.tsx`、`select-field.tsx`、`desktop.tsx` | §4.2、§5机器/同步/设置、§8 | 设置壳、Select、Switch/Radio、列表、授权确认 | UI-003/004复现和设置现状图；新设置样板另验 |
| M02 | 会话及空间管理 · `session-management.tsx:52–105`、`ui-language.ts` | §4.2、§5机器/同步/设置、§8 | 设置壳、Select、Switch/Radio、列表、授权确认 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| M03 | 机器设置、机器概览、详情 · `machine-overview-dialog.tsx`、`remote-details.tsx:170–272` | §4.2、§5机器/同步/设置、§8 | 设置壳、Select、Switch/Radio、列表、授权确认 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| M04 | 新增机器、SSH 配置、指纹、二次认证 · `machine-connection-form.tsx`、`machine-connection-options.tsx`、`async-feedback.tsx` | §4.2、§5机器/同步/设置、§8 | 设置壳、Select、Switch/Radio、列表、授权确认 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| M05 | Tailscale 来源 · `tailscale-devices.tsx`、`src-tauri/src/tailscale.rs` | §4.2、§5机器/同步/设置、§8 | 设置壳、Select、Switch/Radio、列表、授权确认 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| M06 | 机器组、成员和代理 · `machine-group-settings.tsx`、`machine-groups.ts` | §4.2、§5机器/同步/设置、§8 | 设置壳、Select、Switch/Radio、列表、授权确认 | 组详情现状图，UI-006；真实代理/硬件待验 |
| M07 | 重命名、移除机器 · `session-dialogs.tsx:60–101`、`sync-cleanup.ts` | §4.2、§5机器/同步/设置、§8 | 设置壳、Select、Switch/Radio、列表、授权确认 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| M08 | 局域网同步 · Mac · `lan-sync.tsx:71–257` | §4.2、§5机器/同步/设置、§8 | 设置壳、Select、Switch/Radio、列表、授权确认 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| M09 | 局域网同步 · 手机 · `lan-sync.tsx:22,258`、`nearby-macs.ts`、`phone-workspace.ts` | §4.2、§5机器/同步/设置、§8 | 设置壳、Select、Switch/Radio、列表、授权确认 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| M10 | 插件列表与详情 · `plugin-settings.tsx`、`todos.tsx:82–115`、`dia-browser.tsx` | §4.2、§5机器/同步/设置、§8 | 设置壳、Select、Switch/Radio、列表、授权确认 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| M11 | Skills · `skills-settings.tsx:112–223` | §4.2、§5机器/同步/设置、§8 | 设置壳、Select、Switch/Radio、列表、授权确认 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| M12 | 快捷键 · `workbench-shortcuts.tsx`、`native-space-keys.ts` | §4.2、§5机器/同步/设置、§8 | 设置壳、Select、Switch/Radio、列表、授权确认 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| M13 | 关于 · `about-settings.tsx` | §4.2、§5机器/同步/设置、§8 | 设置壳、Select、Switch/Radio、列表、授权确认 | About静态页现状图；不新增更新/复制 |
| F01 | 详情导航和状态 · `remote-details.tsx:94,1034–1105`、`agent-usage.tsx` | §4.4、§5文件/预览/评审、§8 | 阅读/编辑壳、路径、tabs、版本/草稿、批注、结果提示 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| F02 | 文件树与路径输入 · `remote-details.tsx:714–879` | §4.4、§5文件/预览/评审、§8 | 阅读/编辑壳、路径、tabs、版本/草稿、批注、结果提示 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| F03 | 修改文件与目录 · `remote-details.tsx:878–1033`、`session-file-drop.ts` | §4.4、§5文件/预览/评审、§8 | 阅读/编辑壳、路径、tabs、版本/草稿、批注、结果提示 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| F04 | 纯文本编辑 · `remote-details.tsx:459–543` | §4.4、§5文件/预览/评审、§8 | 阅读/编辑壳、路径、tabs、版本/草稿、批注、结果提示 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| F05 | 文件预览和链接 · `remote-details.tsx:390–458,544–713`、`code-file-preview.tsx`、`markdown-preview.tsx`、`mermaid-preview.tsx`、`pdf-preview.tsx` | §4.4、§5文件/预览/评审、§8 | 阅读/编辑壳、路径、tabs、版本/草稿、批注、结果提示 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| F06 | 会话产出 · `session-outputs-panel.tsx:75–102`、`session-outputs.ts` | §4.4、§5文件/预览/评审、§8 | 阅读/编辑壳、路径、tabs、版本/草稿、批注、结果提示 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| F07 | 端口转发和 localhost 提示 · `port-forwards.tsx`、`port-links.tsx:94–106` | §4.4、§5文件/预览/评审、§8 | 阅读/编辑壳、路径、tabs、版本/草稿、批注、结果提示 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| F08 | 停靠网页、独立窗口、HTML、最小化 · `web-preview.tsx`、`html-page.ts`、`workbench-web-previews.ts`、`src-tauri/src/web_preview.rs` | §4.4、§5文件/预览/评审、§8 | 阅读/编辑壳、路径、tabs、版本/草稿、批注、结果提示 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| F09 | 网页批注、目标和填入 · `preview-design.tsx`、`preview-annotation-notes.tsx`、`design-target-picker.tsx`、`preview-design-float.ts`、`src-tauri/src/web-preview-design.js` | §4.4、§5文件/预览/评审、§8 | 阅读/编辑壳、路径、tabs、版本/草稿、批注、结果提示 | UI-001隔离复现失败；原生独立预览待验 |
| F10 | 代码评审、对比及行批注 · `review-panel.tsx:93–408`、`review-diff.ts` | §4.4、§5文件/预览/评审、§8 | 阅读/编辑壳、路径、tabs、版本/草稿、批注、结果提示 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| O01 | 工作概览、空间筛选与项目详情 · `overview.tsx`、`overview-data.ts`、`overview-icon.tsx` | §4.3、§4.5、§5概览/工作流 | 指标/列表、筛选、任务卡、审批、投递队列 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| O02 | 指标、简报、资源 · `overview-metrics.tsx`、`overview-brief.tsx`、`overview-resources.tsx` | §4.3、§4.5、§5概览/工作流 | 指标/列表、筛选、任务卡、审批、投递队列 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| O03 | 等我处理、稍后提醒和归档 · `decisions.tsx`、`overview.tsx`、`tied-room-cards.tsx` | §4.3、§4.5、§5概览/工作流 | 指标/列表、筛选、任务卡、审批、投递队列 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| O04 | 运行中、最近完成 · `overview.tsx`、`overview-data.ts`、`work-log.ts` | §4.3、§4.5、§5概览/工作流 | 指标/列表、筛选、任务卡、审批、投递队列 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| O05 | 项目待做 · `overview-ignore.tsx`、`overview.tsx` | §4.3、§4.5、§5概览/工作流 | 指标/列表、筛选、任务卡、审批、投递队列 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| O06 | 协作看板、流程编辑与关卡 · `workflow.tsx`、`coordination.ts` | §4.3、§4.5、§5概览/工作流 | 指标/列表、筛选、任务卡、审批、投递队列 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| O07 | 本机自动检查 · `autopilot.tsx:63–113`、`check-history.ts`、`src-tauri/src/autopilot.rs` | §4.3、§4.5、§5概览/工作流 | 指标/列表、筛选、任务卡、审批、投递队列 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| O08 | 指令投递及记录 · `dispatch.tsx:24–91`、`work-log.ts` | §4.3、§4.5、§5概览/工作流 | 指标/列表、筛选、任务卡、审批、投递队列 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| O09 | 设计验收与返工 · `note-acceptance.tsx`、`dispatch.tsx:94` | §4.3、§4.5、§5概览/工作流 | 指标/列表、筛选、任务卡、审批、投递队列 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| O10 | 今日计划和写入会话 · `overview-agenda.tsx`、`todos-writer.tsx` | §4.3、§4.5、§5概览/工作流 | 指标/列表、筛选、任务卡、审批、投递队列 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| T01 | 组摘要、主线和成员浮窗 · `tied-board.tsx`、`tied-monitor.tsx` | §4.3、§5Tied/Room、§8 | 草稿设置、组织图/列表、六类决定、线程、输入区 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| T02 | 设置 → 协作、成员与连线 · `tied-settings.tsx:17`、`tied-graph.tsx` | §4.3、§5Tied/Room、§8 | 草稿设置、组织图/列表、六类决定、线程、输入区 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| T03 | Monitor、Tied 职责和整理连线 · `tied-monitor.tsx`、`tied-organize.tsx`、`tied-graph.tsx` | §4.3、§5Tied/Room、§8 | 草稿设置、组织图/列表、六类决定、线程、输入区 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| T04 | 设置 → 对外 · `tied-external.tsx`、`tied-bridge.ts`、`tied-bridge-risk.ts` | §4.3、§5Tied/Room、§8 | 草稿设置、组织图/列表、六类决定、线程、输入区 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| T05 | 设置 → 远程主机 · `tied-hosts.tsx`、`machine-groups.ts` | §4.3、§5Tied/Room、§8 | 草稿设置、组织图/列表、六类决定、线程、输入区 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| T06 | 设置 → 共享 · `tied-settings.tsx:200–218` | §4.3、§5Tied/Room、§8 | 草稿设置、组织图/列表、六类决定、线程、输入区 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| T07 | 设置 → 收件箱 · `tied-settings.tsx:226–279`、`tied-inboxes.ts`、`tied-delivery.ts` | §4.3、§5Tied/Room、§8 | 草稿设置、组织图/列表、六类决定、线程、输入区 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| T08 | 新成员请求 · `tied-spawn.tsx`、`tied-settings.tsx`、`worktree-ui.tsx` | §4.3、§5Tied/Room、§8 | 草稿设置、组织图/列表、六类决定、线程、输入区 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| T09 | Room 入口和组织图 · `tied-room-panel.tsx`、`tied-room-canvas.tsx`、`tied-room-chart.ts` | §4.3、§5Tied/Room、§8 | 草稿设置、组织图/列表、六类决定、线程、输入区 | Room现状图和高度复现；原生焦点待验 |
| T10 | 开启 Room · `tied-room-open.tsx`、`tied-room-templates.ts`、`tied-room-controls.tsx` | §4.3、§5Tied/Room、§8 | 草稿设置、组织图/列表、六类决定、线程、输入区 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| T11 | 决策卡及跨端回答 · `tied-room-cards.tsx:54–137`、`tied-room-host.ts` | §4.3、§5Tied/Room、§8 | 草稿设置、组织图/列表、六类决定、线程、输入区 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| T12 | 任务树、线程和输入区 · `tied-room-view.tsx`、`tied-room-panel.tsx:174–212`、`tied-room-controls.tsx` | §4.3、§5Tied/Room、§8 | 草稿设置、组织图/列表、六类决定、线程、输入区 | UI-002/010及Room现状；真实键盘/Back待验 |
| T13 | 动态、白板、提醒 · `tied-room-view.tsx`、`tied-room-panel.tsx` | §4.3、§5Tied/Room、§8 | 草稿设置、组织图/列表、六类决定、线程、输入区 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| T14 | Room 设置与存档 · `tied-room-panel.tsx:190–207`、`tied-room-view.tsx`、`tied-room.ts` | §4.3、§5Tied/Room、§8 | 草稿设置、组织图/列表、六类决定、线程、输入区 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| P01 | Very Happy 登录和设备 · `very-happy.tsx`、`very-happy-pairing.ts`、`very-happy-client.ts` | §4.4、§5插件/Overleaf、§8 | 插件详情、领域编辑/阅读、授权、版本/产物、结果提示 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| P02 | Dia 浏览器管理 · `dia-browser.tsx`、`src-tauri/src/dia_browser.rs` | §4.4、§5插件/Overleaf、§8 | 插件详情、领域编辑/阅读、授权、版本/产物、结果提示 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| P03 | Dia 扩展弹窗、审批与页面批注 · `extensions/dia-browser/popup.html`、`extensions/dia-browser/popup.js`、`extensions/dia-browser/approve.html`、`extensions/dia-browser/approve.js`、`extensions/dia-browser/design-mode.js`、`extensions/dia-browser/design-capture.js`、`extensions/dia-browser/design-targets.js` | §4.4、§5插件/Overleaf、§8 | 插件详情、领域编辑/阅读、授权、版本/产物、结果提示 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| P04 | Todos 设置、浮岛、日历 · `todos.tsx`、`todos-calendar.tsx`、`todos-controller.ts`、`todos-phone.ts` | §4.4、§5插件/Overleaf、§8 | 插件详情、领域编辑/阅读、授权、版本/产物、结果提示 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| P05 | 实验设置、授权与角标 · `experiments.tsx:27–116`、`experiments-controller.ts` | §4.4、§5插件/Overleaf、§8 | 插件详情、领域编辑/阅读、授权、版本/产物、结果提示 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| P06 | 实验看板、详情、比较 · `experiments.tsx:117–378` | §4.4、§5插件/Overleaf、§8 | 插件详情、领域编辑/阅读、授权、版本/产物、结果提示 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| P07 | Overleaf 账号、项目选择和许可 · `overleaf-settings.tsx`、`overleaf-agent-brief.tsx`、`overleaf-controller.ts` | §4.4、§5插件/Overleaf、§8 | 插件详情、领域编辑/阅读、授权、版本/产物、结果提示 | Overleaf账号正常/空/失败/加载现状；真实账号/授权待验 |
| P08 | Overleaf 布局、目录与文件管理 · `overleaf-workspace.tsx:53–76,583–766`、`overleaf-file-manager.tsx`、`overleaf-file-preview.tsx` | §4.4、§5插件/Overleaf、§8 | 插件详情、领域编辑/阅读、授权、版本/产物、结果提示 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| P09 | TeX 编辑、搜索与冲突 · `overleaf-tex.tsx`、`overleaf-tex-search.ts`、`overleaf-tex-keymap.ts`、`overleaf-live-text.ts` | §4.4、§5插件/Overleaf、§8 | 插件详情、领域编辑/阅读、授权、版本/产物、结果提示 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| P10 | 建议、上传与删除审批 · `overleaf-review.tsx:12–147`、`overleaf-word-diff.ts` | §4.4、§5插件/Overleaf、§8 | 插件详情、领域编辑/阅读、授权、版本/产物、结果提示 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| P11 | 编译、PDF 阅读与下载 · `overleaf-pdf-reader.tsx`、`overleaf-pdf-gestures.ts`、`pdf-engine.ts`、`overleaf-workspace.tsx:766` | §4.4、§5插件/Overleaf、§8 | 插件详情、领域编辑/阅读、授权、版本/产物、结果提示 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |
| P12 | PDF 区域批注与投递 · `overleaf-pdf-design.tsx`、`overleaf-pdf-marks.tsx`、`overleaf-pdf-notes.ts` | §4.4、§5插件/Overleaf、§8 | 插件详情、领域编辑/阅读、授权、版本/产物、结果提示 | 现状与源状态见覆盖表；逐场景异常/原生待核验 |

## 最终签收规则

每个ID由后续实施记录实际设计页/变更、例外、同尺寸前后图、行为断言和平台结果。未实现的候选样板、未运行的状态与未到手的设备不能标通过。新修复必须先通过UI-001/002/003等已冻结复现，再按所触及的ID回归。仅Mac入口在手机测试不可达/可阅读替代边界，不新增手机授权或编辑能力。
