# Mac 迁移验收清单 · 0.4.21

2026-12-28 · macOS 27.3.1 arm64。以下用例是发布门槛，已执行范围只见文末。对照 [DESIGN.md](../../DESIGN.md)、[统一规范](../ui-design/unified-spec.md)、[交互约定](../ui-design/interaction-contract.md) 和 [页面清单](../ui-design/page-traceability.md)。发生冲突时记录当前构建截图与预期，单独处理，不在迁移中悄悄改交互。

## 同一数据，双路径验收

用隔离 HOME、临时本机和模拟远端；固定 UUID、时间、字体、缩放和状态。每组同窗宽截图对比默认和原生路径，留存布局、按键和状态变更序列。原生焦点测试只上隔离显示器，不激活用户桌面。禁止发送真实指令。

| 范围 | 操作与必须保持的结果 | 现有入口或补测方式 |
| --- | --- | --- |
| 窗口 | 1×/2×、全屏、分屏、标题栏双击、三色按钮安全区，退到后台再恢复。关掉第二窗再重启只恢复第一窗，独立网页不计入 | windows.rs 单测；隔离显示器复验 |
| 侧栏 | 测默认 252、最小 148、带右栏、720/721px 临界值与自定义比例。普通、窄栏、隐藏分别还原，靠边滑出时不挤终端，浮层才有阴影 | style.css、sidebar-rail.tsx、sidebar-reveal.ts、main.tsx；检查活动入口和安全区 |
| 会话 | 长路径中间缩略、不同机器同名、置顶分割、标签和目录折叠、待确认、后台、已退出、已读。选中不重排，滚动时状态刷新不抢锚点 | sidebar-activity.test.mjs、session-polling.test.mjs；加 1/100/1000 行固定样本 |
| Tied | 同组不可拆，折叠行图标、主线、角色、汇总状态。展开后连接线对齐首行，第二行独立命中。手动折叠切回不重播，程序跳转可定位 | test-space-workspaces.mjs、test-tied-room-ui.mjs；逐行命中截图 |
| 空间 | 连续横滑只在会话区和规定的归档页发起，滚轮纵滑不切换，松手确认。⌥Tab、反向、Esc、失焦和输入法组合，隐藏侧栏临时预览后复原 | test-space-shortcuts.mjs；真实惯性和手势取消另测 |
| 终端 | 中文标点、Shift、候选词、选区复制、浏览历史与恢复输入；窄宽切换、双窗格焦点、链接、文件拖放、OSC 52 仅写入。两个窗口争用同一会话只允许一个写入者 | terminal-deck.tsx、terminal-ime.ts、terminal-browsing.ts、test-terminal-fit.mjs；隔离 PTY 比较实际字节 |
| 审批 | Tied、Room、协调组、设计批注与 Overleaf 逐项核对目标和版本。拒绝零写入，手动填入不代按回车，丢回复不重投，保留草稿 | test-android-room-cards.mjs、test-meeting-room-ui.mjs、test-preview-design-ui.mjs；模拟超时、重复点击、换窗 |
| 右栏 | 文件路径跳转、预览、手动刷新、编辑、删除及覆盖确认。网页随空间恢复，独立窗口不随空间；回右侧落在聚焦工作台。全局浮层无穿透 | web_preview.rs、test-space-workspaces.mjs；分隔线拖动中切换和网页双指缩放另测 |
| 搜索与设置 | ⌘T、过滤、最近项、无结果新建、回车和 Esc、焦点返还。中英文、深浅色、减少动态、VoiceOver 读序、弹层阻止背景操作 | session-search.tsx、jump-search.ts、desktop.tsx；真实辅助功能树需原生验证 |
| 概览与插件 | Rooms 内原地开会，点成员才切换。机器详情留在同层，连接中、离线、权限不足有可恢复反馈。Todos、实验、Skills、Dia、Overleaf 分别保留开关、草稿、滚动位置和审批 | test-overview-rooms.mjs、现有插件夹具与人工逐页对照 |
| 安卓保护 | 手机与 HD 使用同一配对协议；侧栏无 Mac 隐藏手势，分层返回、键盘收起、Room 触摸提交、终端网格正常 | Android 无头布局、配对回环与 APK 隔离设备测试 |

## 试点建议门槛

- 固定字体和缩放，行高、边距、分隔线和图标锚点与同窗基准差不超过 1pt，文字抗锯齿独立核对。长文不压缩状态按钮、无横向溢出。按键确认、取消、外部点击与读屏都只到达一个控件。
- 测 30 次热切换与连续滚动，记录 p50/p95、掉帧、内存、首帧及输入至可见回显。分别测 60/120Hz，不能只测事件返回。两条路径都用同一 Mac 和相同的录制；原生候选若 p95 劣于当前版超过 10%，或发生误投、失焦、重复连接、草稿丢失，维持旧版默认。百分比是提议值。
- 复用现有空闲预算，另以 Instruments 看原生进程与 WebContent 合计开销。隐藏后不得持续刷新列表。Chromium 数据不能替代实际 AppKit 进程数据。

## 本轮实测

- [工作台测试](evidence/workbench.log) · node --test scripts/session-polling.test.mjs scripts/sidebar-activity.test.mjs scripts/tied-room.test.mjs，18 通过。node scripts/test-space-shortcuts.mjs 通过，含输入法组合、失焦、弹窗和终端 Tab。
- [窗口测试](evidence/windows.log) · src-tauri 下 cargo test --lib windows::tests，9 通过，含归属转交、关闭后迟到存储及重启恢复。
- [Rust 探针](probe.rs) · 仓库根目录执行 sh docs/mac-native/probe.sh。依赖本机已缓存 Rust crates，临时目录离线编译，退出自清理。AppKit 主线程创建无窗口 NSTextField，检查不可编辑、内容回读和尺寸。[测量](evidence/probe.log) 中 11/13pt 对应 14/16pt 高，最宽一条 13pt 文本 192.5pt。仅为控件自然大小，不能据此直接指定行高。未创建应用窗口，未验证实际显示、选区或中文输入。
- [空闲场景](evidence/idle.log) · node scripts/test-idle-performance.mjs --json docs/mac-native/evidence/idle.json。使用种子数据和无头 Chromium，测现版，不是 Rust 试点的性能收益。

10 个空闲场景均通过预算，详见 [原始统计](evidence/idle.json)。
