# Releases

## 0.4.70 — 2027-01-03

- 全局画布缩到远景时，项目名与状态保持固定大小，项目自动留出间距。中景放大叶节点文字，近景减轻字重。
- 空闲项目的大纲与折叠数量统一按未隐藏节点统计。搜索结果保留项目名，便签首行能看到更多内容。
- 检查通过。前端构建、规则检查、118 次布局扫描、18 项项目测试、Rust 库测试（163 通过，41 默认跳过）、全局与原画布回归、16 组总览布局。无头 Chromium 增加 50 × 15 条便签后连续平移缩放 120 帧，未观察到超过 50ms 的长任务。未做真机手势测试。[截图与验证](dist-mobile/reviews/canvas-t19/index.md)
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`（4070），归档 `dist-mobile/releases/0.4.70/`。独立个人签名副本 `~/Library/Application Support/Happiest Local Builds/0.4.70/Happiest.app`。版本、签名、归档摘要均已验证。

## 0.4.69 — 2027-01-03

- 总览的「项目」默认展示全局思维导图。空闲项目自动折叠，支持三级缩放、小地图、⌘F 定位、大纲和右侧详情。项目列表、统计和原单项目画布仍可打开。
- 支持框选、拖动调整、命名关联和撤销布局。跨项目交接会分别核对材料来源和接收会话，填入后仍由用户按回车。新布局独立保存，保留旧项目数据。
- 检查通过。前端构建与规则检查、118 次布局扫描、17 项项目测试、Rust 库测试（163 通过、41 默认跳过），以及全局画布、原画布、总览与隔离远程工作区回归。无头 Chromium 增加 50 × 15 节点后连续 120 帧平移缩放，未记录超过 50 ms 的长任务。未做真机手势测试。[截图与验证](dist-mobile/reviews/canvas-t18/index.md)
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`（4069），归档 `dist-mobile/releases/0.4.69/`。独立个人签名副本 `~/Library/Application Support/Happiest Local Builds/0.4.69/Happiest.app`。版本、签名、归档摘要均已验证。

## 0.4.68 — 2027-01-02

本版把两次只在本地构建过的版本（本地 0.4.66 文件下载、本地 0.4.67 弱网修复）移植到 origin/main `4675016`（含远端 0.4.66 远程工作区与 Happiest Server、项目画布、Room 决策引用和手机设置），两边功能都保留。移植清单和冲突处理见 [合并记录](dist-mobile/reviews/merge-0.4.68/index.md)。

- 文件下载（曾为本地 0.4.66，T-8）：
  - 目录和会话产出可直接下载，显示进度，支持并行、取消和失败重试，Mac 保存后可在 Finder 中显示；
  - 配对手机和 HD 经 Mac 分块下载，保存到系统文档选择器指定的位置；
  - 托管工作区下由服务器中转，不显示进度。
- 弱网预览（曾为本地 0.4.67，T-10）：
  - SSH 预览按链路调整 SFTP 并发，分块读取并显示进度，切换文件即取消；
  - 中断后间隔 1 秒、3 秒各重试一次，从断点续读；
  - 手机 / HD 经 Mac 读取时分帧传输（含配对 Mac 的项目预览），放弃的请求释放 Mac 读文件名额；
  - 弱网时轮询放慢到三倍，用户等待时让路。
  - 300 ms + 2% 丢包 + 1 Mbps 下，预览成功率 SSH 从 50% 升到 100%、中继从 75% 升到 100%。详见 [T-10 记录](dist-mobile/reviews/weak-network-t10/index.md)。
- 修复项目画布时间线：重试在「回执不明」的同一秒内填入成功时，「已填入 CLI」记录不再被当作重复丢弃。修复前远端 `--project-canvas` 测试间歇失败（8 次中 3 次）。
- 检查通过：
  - 规则检查、TypeScript（工作台与服务器）、Node 单测 197 项、`cargo test --lib`（163 通过，41 默认跳过）、服务器引擎 `cargo check`（0 警告）、前端构建；
  - 界面测试：弱网预览、下载、项目画布（修复后连续 10 次通过）、手机设置、托管工作区、完整工作台回归 24 段；
  - 布局巡检：快速 114 次、HD 58 次，0 问题。
- 打包验证：
  - Mac 临时签名、ZIP 解压副本和个人签名副本都已校验；
  - Android：包名 `dev.happiest.prototype`，versionCode 4068，arm64-v8a，沿用原证书（SHA-256 `4954f0d0…474b`）的 v2 签名；
  - 构建前后源码摘要一致。
- Artifacts（在 0.4.68 独立 worktree 中）：
  - `src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`；
  - 归档 `dist-mobile/releases/0.4.68/`：`Happiest-macOS.zip`（SHA-256 `fcd4fced…23ab`）、`Happiest-Android-arm64.apk`（SHA-256 `8497e090…403f`）；
  - 个人签名版：`~/Library/Application Support/Happiest Local Builds/0.4.68/Happiest.app`。
  - 本版未重新制作 Happiest Server Linux 包；服务器引擎的版本已同步为 0.4.68，并通过编译检查。

## 0.4.66 — 2026-12-30

- 增加 [Happiest Server 和远程工作区](docs/remote-workspace.md)。Linux 或 WSL2 主机管理登录、SSH / Very Happy、tmux、文件、转发及后台调度。Mac 和 Android 在「设置 → 工作区」配对，沿用现有工作台。终端明确区分输入和旁观，接管后跟随控制端尺寸，断线不重放按键。Tied、设计批注和手动投递核对会话与回执。
- 原 Mac 可预览迁移，默认保留登录在本机。复制到空主机前先备份，回读并校验后由原 Mac 交接调度。首次打开保留当前 Space、侧栏和分屏。原本机进程、文件和钥匙串留在 Mac。清除本地副本需通过复查并单独确认。原设备保留配对时可离线恢复备份。
- [实测和截图](dist-mobile/reviews/remote-workspace-0.4.66/index.md) 覆盖 Node 158 项、Rust 常规 153 项（另有 38 项默认跳过）、隔离 PTY 及跨机用例、工作台 24 段、终端尺寸 14 组、设计模式、102 次布局巡检。客户端与主机类型检查、规则检查和构建通过。Ubuntu ARM64 与 QEMU x86_64 各通过 10 组主机集成和独立 PTY 配对测试。Android 15 模拟器通过覆盖安装、冷启动、SSH、传输与重连。未使用真实 WSL2、Tailscale 网络、线上插件账号、Mac 前台窗口或实体手机。
- Mac ARM64 调试应用位于 `src-tauri/target/debug/bundle/macos/Happiest.app`，临时签名及 ZIP 解压校验通过。本机未配置个人签名身份。手机与平板共用 `dist-mobile/Happiest-Android-arm64.apk`，包名 `dev.happiest.prototype`，versionCode 4066，v2 证书与原包一致。
- 本地归档目录为 `dist-mobile/releases/0.4.66/`，包含 `Happiest.app`、`Happiest-macOS.zip`、`Happiest-Android-arm64.apk`、`Happiest-Server-linux-x64.tar.gz`、`Happiest-Server-linux-arm64.tar.gz` 和 [SHA256SUMS](dist-mobile/releases/0.4.66/SHA256SUMS)。Linux 包内含 Node.js 24.24.0、Rust 引擎和中文手册。

## 0.4.65 — 2026-12-29

- 总览移除「协作看板」「指令投递」「设计验收」三个视图，保留工作概览、等我处理、Rooms、运行中、项目待做、最近完成六个视图。单个 Tied 组的工作流改为从项目卡或提醒进入，带返回按钮。设计预览、Dia 和 Overleaf PDF 批注不再登记验收批次（T-2）。
- 工作概览改为方案 O1（T-5）。顶部指标、环图、柱图与简报不变，下方依次为：
  - 「等我处理」：小卡片，最多 6 张，超出时显示「查看全部 N」，没有待处理时整段隐藏。展开回复、审批或 Room 卡时，该卡片占满整行。
  - 「进行中」：活跃的 Tied 组与单会话合成双列卡片，按最近活动排序。点组卡原位展开，点会话卡跳到终端。
  - 近 24 小时完成。
  - 底部「空闲项目与会话」折叠条：默认折叠，本机记住展开状态，展开后每项一行。没有进行中的工作时只显示一行空态，并预览前 4 项空闲内容。
- Rooms 组织架构默认活跃优先（R1，T-6，Dev）。只完整显示活跃组织和全局协调组，空闲组织收为每个空间栏底部的「+N 个空闲组织」胶囊；全部空闲的空间收进右侧汇总列。顶部可切换「展开全部空闲」，本机记住；搜索命中空闲组时会自动展开。组织间连线不变。
- 检查记录：[三视图移除](dist-mobile/reviews/overview-trim-t2/index.md)、[工作概览 O1](dist-mobile/reviews/overview-o1-t5/index.md)、[Rooms R1](dist-mobile/reviews/rooms-r1-t6/index.md)。
  - 测试：O1 分区单测 4 项，加总览单测共 11 项；O1 界面测试覆盖桌面、窄窗、HD、手机 × 中英 × 深浅，以及 6 张上限、空态和折叠记忆，前后对照截图都在检查记录里。组织架构单测 13 项、`test-overview-rooms`（含 50 组用时）、完整工作台回归 24 段、`cargo test --lib`（142 通过、36 忽略）均通过。
  - 规则检查、布局巡检（快速 98 次、HD 50 次，0 问题）、前端构建均通过。
  - 打包验证通过：Mac 临时签名、ZIP 解压副本和个人签名副本；Android ARM64 包名、versionCode 4065、原证书 v2 签名；构建前后源码摘要一致。
- Artifacts 包括 `src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.65/Happiest-macOS.zip`（SHA-256 `2001696a…8bd1`）和 `dist-mobile/releases/0.4.65/Happiest-Android-arm64.apk`（SHA-256 `c10ebeda…3334`）。个人签名副本位于 `~/Library/Application Support/Happiest Local Builds/0.4.65/Happiest.app`。

## 0.4.64 — 2026-12-29

- 侧栏左下角的 Todos 改为独立的圆角卡片，与侧栏左右各留 6 px，和 Tied 组卡片属于同一套视觉。展开时卡片原位向上长大，浮起并带阴影，覆盖在会话列表之上，不推挤列表。展开和收起用高度加淡入淡出过渡，开启减少动态效果时直接切换。点卡片外部或按 Esc 收起，每次打开都从「今天」开始。网页预览与卡片重叠时网页暂时让位，卡片始终在最上层。
- Mac 菜单栏常显内容由文字改为模板图标加数字，零值隐藏，宽度从约 128–161 pt 缩到 78 pt（T-11，Dev）。
- [检查记录](dist-mobile/reviews/todos-card-t10/index.md)、[菜单栏记录](dist-mobile/reviews/menu-bar-t11/index.md)：
  - 抽屉回归通过：覆盖 4 种布局 × 中英 × 深浅；断言卡片距侧栏 6 px 且圆角取自变量、展开后会话列表不动、卡片在最上层可点击、真实 Esc 与外部点击都能收起；另外覆盖停靠网页预览时的点击和让位。
  - 完整工作台回归 24 段、菜单栏跳转、主副窗口 Todos、规则检查、布局巡检（快速 100 次、HD 52 次）、前端构建均通过。
  - 打包验证通过：Mac 临时签名、ZIP 解压副本和个人签名副本；Android ARM64 包名、versionCode 4064、原证书 v2 签名；构建前后源码摘要一致。
- Artifacts 包括 `src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.64/Happiest-macOS.zip` 和 `dist-mobile/releases/0.4.64/Happiest-Android-arm64.apk`。

## 0.4.63 — 2026-12-29

- 汇总本房间「优化 Todos」：移除「设置 → Skills」及其 Mac / SSH 实现和全局搜索入口，机器上已有的 Skills 保持不动；Mac 菜单栏（0.4.61–0.4.62）；Todos 从顶部浮岛移到侧栏底部抽屉，位于会话活动上方，与会话活动一次只展开一个。窄栏、隐藏侧栏、HD 和手机各有对应入口，⌘T 与菜单栏 Todos 项都会打开它。
- 窄侧栏（不足 200 px）里抽屉的时间线每项一行，只显示开始时间，标题省略，行高与宽栏一致；完整时段保留在悬停提示和读屏中。
- 修复拖动侧栏宽度后拖拽手柄一直亮着蓝色焦点条的问题；键盘调整宽度时仍显示焦点。
- [检查记录](dist-mobile/reviews/todos-narrow-t7/index.md) 抽屉回归（4 种布局 × 中英 × 深浅，含单行几何和手柄焦点）、完整工作台回归 24 段（Room 手机弹层断言改为当前结构）、菜单栏跳转、主副窗口 Todos、规则检查、快速布局巡检 100 次与 HD 52 次、前端构建通过。Mac 临时签名、ZIP 解压副本和个人签名副本，Android ARM64 包名、versionCode 4063、原证书 v2 签名通过，构建前后源码摘要一致。
- Artifacts 包括 `src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.63/Happiest-macOS.zip` 和 `dist-mobile/releases/0.4.63/Happiest-Android-arm64.apk`。

## 0.4.62 — 2026-12-29

- Mac 菜单栏直接显示运行、待处理和离线数量。关闭「显示数字」可恢复紧凑图标。展开后使用三格摘要、更清晰的分区和会话名称，以及带百分比的余量条。
- 包含当前工作区的 Todos 侧栏抽屉。修复从工作概览点击菜单栏 Todos 时侧栏尚未挂载、无法展开时间线的问题。
- [检查记录](dist-mobile/reviews/menu-bar-t5-v2/index.md) 规则、前端构建、7 项前端单测、100 个布局检查点、抽屉和菜单跳转通过。11 个空闲场景均无菜单更新。Rust 142 通过、36 忽略。中英文深浅色菜单已离屏检查。Mac 临时签名、ZIP 解压与个人签名复验通过，Android ARM64 版本码 4062、包名和签名通过。两端源码摘要一致。
- Artifacts 包括 `src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.62/Happiest-macOS.zip` 和 `dist-mobile/releases/0.4.62/Happiest-Android-arm64.apk`。个人签名副本位于 `~/Library/Application Support/Happiest Local Builds/0.4.62/Happiest.app`。

## 0.4.61 — 2026-12-29

- Mac 新增菜单栏图标。静态圆点表示有任务运行，数字表示等你处理的事项。点击可查看跨空间会话、Room 决策和告警、Tied 审批、Todos 与余量，也可搜索或新建会话。点击审批只定位。图标和数字可在「设置 → 通用 → 菜单栏」分别关闭。
- 同步包含设置和全局搜索移除 Skills 管理的改动，保留机器上已有的 Skills。
- [检查记录](dist-mobile/reviews/menu-bar-t5/index.md) 规则、96 个布局检查点、前端构建、菜单快照与多窗口交接、隔离工作台跳转、中英文深浅色离屏预览、空闲预算和站点测试通过。Rust 142 通过，36 忽略。Mac 临时签名、归档解压复验及独立个人签名通过，Android ARM64 包名、版本码 4061 和 v2 签名通过。源码摘要一致。
- Artifacts 包括 `src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.61/Happiest-macOS.zip` 和 `dist-mobile/releases/0.4.61/Happiest-Android-arm64.apk`。个人签名副本位于 `~/Library/Application Support/Happiest Local Builds/0.4.61/Happiest.app`，未放入归档。

## 0.4.60 — 2026-12-29

- 侧栏激活 Tied 组卡片内留出 4px 边距：成员的选中与悬停高亮（包括最后一行带简介时）不再顶到边框，右上角 Room 胶囊也不再贴着上边和右边。窄栏下 Room 收成图标时，计数徽标同样留出边距。连线、行高、字号和颜色不变。规范补入 `docs/ui-design/unified-spec.md` §13.5。
- [复核记录](dist-mobile/reviews/ui-t16/index.md) 新增 `--tied-inset` 几何回归，覆盖桌面、窄栏、HD、手机 × 中英 × 深浅和悬停；去掉修复后失败。Tied 密度、自适应简介、完整工作台、规则检查、快速布局巡检 100 次和前端构建通过。Mac 临时签名、ZIP 解压副本及个人签名副本，Android ARM64 包名、原证书 v2 签名及 versionCode 4060，构建前后源码摘要一致。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.60/Happiest-macOS.zip`、`dist-mobile/releases/0.4.60/Happiest-Android-arm64.apk`。个人签名版位于 `~/Library/Application Support/Happiest Local Builds/0.4.60/Happiest.app`。

## 0.4.59 — 2026-12-29

- 修复总览组织图的跨组连线。同列的组沿侧边直连，不再绕到顶部折回。同一空间相邻列之间的连线改走列间空隙，多条连线错开显示。
- [复核记录](dist-mobile/reviews/org-chart-t13/index.md) 组织图单测 12 项、Rooms 无头界面回归、规则检查、快速布局巡检 100 次和前端构建通过。Mac 临时签名、ZIP 解压副本及个人签名副本，Android ARM64 包名、原证书 v2 签名及 versionCode 4059，构建前后源码与安装包摘要均已核验。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.59/Happiest-macOS.zip`、`dist-mobile/releases/0.4.59/Happiest-Android-arm64.apk`。个人签名版位于 `~/Library/Application Support/Happiest Local Builds/0.4.59/Happiest.app`。

## 0.4.58 — 2026-12-29

- Room 的任务、留言和白板支持选择文件、桌面拖放和粘贴截图，每条最多 4 个、合计 4 MiB。发送失败保留草稿，重试核对消息回执。任务线程、动态和白板可看图或打开文件。
- 附件保存在组所在机器，随轮次归档。手机经已授权的配对 Mac 传输，支持本机和 SSH 机器。唤醒包及 task show 提供附件路径。
- [回归记录](dist-mobile/reviews/room-files-t11/index.md) 覆盖 Python 39 项、Rust 141 通过和 37 忽略、另跑隔离配对上传与回读、规则检查和前端构建。中英深浅色无头界面、长内容及 388 次布局巡检通过。未在 Android 真机或实际远程机器上验证。
- Mac 临时签名、归档解压副本和独立个人签名副本通过校验。Android ARM64 包名、原证书 v2 签名、versionCode 4058、源码及归档摘要通过核验。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.58/Happiest-macOS.zip`、`dist-mobile/releases/0.4.58/Happiest-Android-arm64.apk`。个人签名版位于 `~/Library/Application Support/Happiest Local Builds/0.4.58/Happiest.app`。

## 0.4.57 — 2026-12-29

- 激活的 Tied 组仅为选中、运行中、待确认的成员显示状态简介。其余成员收成单行。主行恢复 0.4.55 的水平间距，简介跟随标题对齐。状态变化时保留可见行位置，连线随行高对齐。
- [本地状态切换验证](dist-mobile/reviews/ui-t6/index.md) 在旧版先失败。新版双语深浅 60 次状态检查、普通手机返回、精简栏、滚动位置、工作台、11 项空闲性能、规则和前端构建通过。Rust 140 通过、37 忽略。移动端界面使用无头模拟数据。
- Mac 临时签名、解压副本、个人签名版、Android ARM64 包名与原证书 v2 签名、versionCode 4057、源码和归档摘要通过核验。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.57/Happiest-macOS.zip`、`dist-mobile/releases/0.4.57/Happiest-Android-arm64.apk`。个人签名版另存于 `~/Library/Application Support/Happiest Local Builds/0.4.57/Happiest.app`。

## 0.4.56 — 2026-12-29

- 设置的机器列表、会话产出和文件列表按可用高度显示，长列表可滚到末行。收紧总览、Rooms 和 Tied 设置的留白。
- 激活的 Tied 组按成员内容分配高度，桌面简介改为 11px 字号、17px 高，选中底色覆盖两行。HD 保留触控范围。
- 新旧版各 384 个场景对照，更新后的巡检共 388 个场景无异常。列表、侧栏、完整工作台、Rooms、11 项空闲性能、规则和前端构建通过。Rust 140 通过、37 忽略。使用无头模拟数据。[本地验证](dist-mobile/reviews/ui-t5/index.md)
- 已核验 Mac 临时签名、解压副本、个人签名版，Android ARM64 包名、versionCode 4056、原证书 v2 签名，以及源码和归档摘要。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.56/Happiest-macOS.zip`、`dist-mobile/releases/0.4.56/Happiest-Android-arm64.apk`。个人签名版另存于 `~/Library/Application Support/Happiest Local Builds/0.4.56/Happiest.app`。

## 0.4.55 — 2026-12-29

- 撤销 Mac 原生会话列表试用，恢复网页版侧栏、会话菜单、标题栏工具和分隔条。旧版开启过试用也会自动恢复，无需手动调整。保留密度、终端配色、宽窄栏位置恢复和原有系统窗口功能。[撤销范围和验证](docs/mac-native/withdrawal-0455.md)
- 旧偏好回归先失败后通过。完整工作台、空间快捷键、活动条与轮询 4 项、空闲性能 11 个场景、规则检查、前端构建通过。cargo test --lib 140 通过、37 忽略。界面验证使用隔离无头环境。
- Mac 临时签名、解压副本、个人签名版及 Android ARM64 的包名 dev.happiest.prototype、versionCode 4055、原证书 v2 签名均已验证。源码摘要一致，两份归档 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.55/Happiest-macOS.zip`、`dist-mobile/releases/0.4.55/Happiest-Android-arm64.apk`。个人签名版另存于 `~/Library/Application Support/Happiest Local Builds/0.4.55/Happiest.app`。

## 0.4.54 — 2026-12-29

- Mac「原生会话列表（试用）」的左侧分隔条支持 AppKit 拖动和双击复位。保留窄栏切换、键盘调整和原有视觉。右侧栏、Android 和关闭试用时沿用原有交互。[验证记录](docs/mac-native/pilot-0454.md)
- 双窗口 100% 与 125% 缩放联合测试 32 步通过，丢弃中间位移的反例按预期失败。回退开关各 19 步、独立 AppKit、标题栏回归、规则检查和前端构建通过。cargo test --lib 141 通过、37 忽略。未实测硬件捕获和 VoiceOver。
- Mac 临时签名、解压归档和个人签名副本验证通过。Android ARM64 验证 dev.happiest.prototype、versionCode 4054、原证书 v2 签名。构建前后原始源码摘要不同，已核对为 Cargo.toml 空格及未接入的搜索探针新增文件。两份归档 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.54/Happiest-macOS.zip`、`dist-mobile/releases/0.4.54/Happiest-Android-arm64.apk`。个人签名版另存于 `~/Library/Application Support/Happiest Local Builds/0.4.54/Happiest.app`。

## 0.4.53 — 2026-12-29

- Mac「原生会话列表（试用）」根据每个工作台的三色窗口按钮位置调整标题栏、窄栏和折叠后的活动入口。全屏、无效读数和关闭试用时沿用原布局。[验证记录](docs/mac-native/pilot-0453.md)
- 启用与关闭试用各 45 个离屏状态、双窗原生 21 项和 5 个缩放用例通过。规则检查和前端构建通过。cargo test --lib 141 通过、37 忽略。工作台 Android 镜像检查曾超时，测试夹具补记实际 terminal_resize 请求后，原断言与完整套件通过。未测真实全屏动画、Liquid Glass 及跨显示器切换。
- Mac 临时签名、解压副本和个人签名验证通过。Android ARM64 验证 dev.happiest.prototype、versionCode 4053、原证书 v2 签名。源码摘要一致，两份归档 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.53/Happiest-macOS.zip`、`dist-mobile/releases/0.4.53/Happiest-Android-arm64.apk`。个人签名版另存于 `~/Library/Application Support/Happiest Local Builds/0.4.53/Happiest.app`。

## 0.4.52 — 2026-12-29

- Mac 会话列表滚动、横滑与松手后统一使用常规字体，选中会话保留底色。去掉 AppKit 对选中标题和其他标签的额外加粗。[字体回归记录](docs/mac-native/pilot-0452.md)
- 0.4.51 复现 Medium、Demi 字体切换。修复后两窗滚动恢复各 136 个原生文字控件均为常规字体，网页采样 400。规则检查、前端构建、完整工作台、原生试用开关对照通过。cargo test --lib 140 通过、37 忽略。未测前台逐帧合成。标题栏安全区只做离屏实验。
- Mac 临时签名、解压副本和个人签名验证通过。Android ARM64 验证 dev.happiest.prototype、versionCode 4052、原证书 v2 签名。源码摘要一致，两份归档 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.52/Happiest-macOS.zip`、`dist-mobile/releases/0.4.52/Happiest-Android-arm64.apk`。个人签名版另存于 `~/Library/Application Support/Happiest Local Builds/0.4.52/Happiest.app`。

## 0.4.51 — 2026-12-29

- Mac 侧栏拉宽或缩窄时尽量保留首个可见会话。统一选中标题字重，减少相同内容重绘，修复刷新时原生与网页文字短暂重叠的问题。[验证记录](docs/mac-native/pilot-0451.md)
- 0.4.50 复现跳顶、重复重挂和延迟撤下时的文字重叠。双窗试用开关对照、27 次窗口隔离、深浅主题悬浮栏、拖放、完整工作台、规则检查和前端构建通过。cargo test --lib 140 通过、37 忽略。离屏检查未覆盖真实屏幕逐帧显示。
- Mac 临时签名、解压副本及个人签名验证通过。Android ARM64 通过 dev.happiest.prototype、versionCode 4051、原证书 v2 校验。源码摘要一致，两份归档 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.51/Happiest-macOS.zip`、`dist-mobile/releases/0.4.51/Happiest-Android-arm64.apk`。个人签名版另存于 `~/Library/Application Support/Happiest Local Builds/0.4.51/Happiest.app`。

## 0.4.50 — 2026-12-29

- Mac「原生会话列表（试用）」支持上下双窗格宽侧栏精确纵向滚动。会话点击、右键、拖放及空间横滑沿用原交互，拖动时尺寸变化不会提前恢复滚动。[验证记录](docs/mac-native/pilot-0450.md)
- 0.4.49 缺少登记的测试修复后通过。离屏验证三次切换、空间往返、拖放和关闭试用。规则检查、前端构建、完整工作台通过。cargo test --lib 140 通过、37 忽略。未测实体触控板惯性。
- Mac 临时签名、解压副本和个人签名验证通过。Android ARM64 已校验 dev.happiest.prototype、versionCode 4050 和原证书 v2 签名。构建前后应用源码摘要一致，两份归档 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.50/Happiest-macOS.zip`、`dist-mobile/releases/0.4.50/Happiest-Android-arm64.apk`。个人签名版另存于 `~/Library/Application Support/Happiest Local Builds/0.4.50/Happiest.app`。

## 0.4.49 — 2026-12-29

- 修复 Mac 原生会话列表试用中切换上下双窗格后无法拖动会话的问题。切回单窗格时恢复符合条件的原生滚动，保持列表位置。[验证记录](docs/mac-native/pilot-0449.md)
- 0.4.48 离屏复现，修复后普通、窄栏、悬浮侧栏通过拖放测试。连续三次切换保留位置和模拟草稿。规则检查、前端构建和完整工作台通过。cargo test --lib 140 通过、37 忽略。未测实体拖放或真实 SSH 重连。
- Mac 临时签名、解压验证和独立个人签名通过。Android ARM64 通过包名 dev.happiest.prototype、versionCode 4049、原证书 v2 校验。构建前后源码摘要一致，两份归档 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.49/Happiest-macOS.zip`、`dist-mobile/releases/0.4.49/Happiest-Android-arm64.apk`。个人签名版另存于 `~/Library/Application Support/Happiest Local Builds/0.4.49/Happiest.app`。

## 0.4.48 — 2026-12-28

- Mac「原生会话列表（试用）」支持悬浮侧栏的精确纵向滚动。列表完全滑出后才接管，保留原有阴影和点击区域。Esc、重新固定及 Option+Tab 预览时释放滚动区域。[验证记录](docs/mac-native/pilot-0448.md)
- 规则检查、前端构建、完整工作台、归档和双主题悬浮侧栏回归通过。覆盖中途取消、暂停再恢复、无动画、关闭试用及旧回调。双窗口 52 项通过，强制放行捕获 38 个异常。cargo test --lib 140 通过、37 忽略。未测实体触控板。
- Mac 使用经典控件，临时签名、解压副本和个人签名验证通过。Android 有 libLLVM 加载警告，ARM64 APK 已验证 dev.happiest.prototype、versionCode 4048 和原证书 v2 签名。构建前后应用源码摘要一致，归档 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.48/Happiest-macOS.zip`、`dist-mobile/releases/0.4.48/Happiest-Android-arm64.apk`。个人签名版另存于 `~/Library/Application Support/Happiest Local Builds/0.4.48/Happiest.app`。

## 0.4.47 — 2026-12-28

- Mac「原生会话列表（试用）」为归档长列表启用精确纵向滚动，详情区保持原有滚动。横滑返回后重新进入归档，保留选中项、详情和位置。恢复仍需明确选择空间并点击恢复。[验证记录](docs/mac-native/pilot-0447.md)
- 0.4.46 复现缺少归档通道。新版通过系统 WebKit 双主题 55 条归档、短列表、关闭试用、宽度限制、恢复选择器与跨空间旧回调测试。规则检查、前端构建和完整工作台回归通过。cargo test --lib 140 通过、37 忽略。实体触控板未测。
- Mac 使用经典控件，临时签名、解压副本和个人签名验证通过。Android 有 libLLVM 加载警告，ARM64 APK 已验证 dev.happiest.prototype、versionCode 4047 和原证书 v2 签名。构建前后应用源码摘要一致，归档 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.47/Happiest-macOS.zip`、`dist-mobile/releases/0.4.47/Happiest-Android-arm64.apk`。个人签名版另存于 `~/Library/Application Support/Happiest Local Builds/0.4.47/Happiest.app`。

## 0.4.46 — 2026-12-28

- Mac「原生会话列表（试用）」支持窄侧栏的精确纵向滚动与惯性。横滑、点击、拖拽和悬浮卡片沿用原交互。切换空间或更改布局时，旧滚动回调不能改变新列表。[验证记录](docs/mac-native/pilot-0446.md)
- 规则检查、前端构建、系统 WebKit 双主题窄栏回归通过。产品分流在两个隐藏窗口通过 52 个合成事件检查，故意放行时捕获 38 个错误。cargo test --lib 140 通过、37 忽略。完整工作台首次在 Android 镜像尺寸检查超时，打包后单独重跑全套通过，尚未确认首次超时原因。未测实体触控板。
- Mac SDK 使用经典控件，临时签名、解压副本和个人签名验证通过。Android 有 libLLVM 加载警告，ARM64 APK 已验证 dev.happiest.prototype、versionCode 4046 和原证书 v2 签名。构建前后应用源码摘要一致，归档 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.46/Happiest-macOS.zip`、`dist-mobile/releases/0.4.46/Happiest-Android-arm64.apk`。个人签名版另存于 `~/Library/Application Support/Happiest Local Builds/0.4.46/Happiest.app`。

## 0.4.45 — 2026-12-28

- Mac 原生会话列表试用在切换空间时复用当前工作台的行和文本控件。两个各有 60 个会话的空间交替切换时，离屏挂起与重新挂载的合计中位耗时从 26.25 ms 降至 19.21 ms。[验证报告](docs/mac-native/pilot-0445.md)
- 前端构建及规则检查、AppKit 双窗口隔离与回收、WebKit 联合切换、滚动专项及 192 次对照通过。cargo test --lib 140 通过、37 忽略。完整工作台首次在 Android 镜像尺寸断言超时，单独重跑全套通过，未确定首次超时原因。前台帧率和实体触控板未测。
- Mac SDK 使用经典控件，临时签名、解压副本与个人签名验证通过。Android 有 libLLVM 加载警告，ARM64 APK 已验证 dev.happiest.prototype、versionCode 4045 和原证书 v2 签名。构建前后源码摘要一致，归档 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.45/Happiest-macOS.zip`、`dist-mobile/releases/0.4.45/Happiest-Android-arm64.apk`。个人签名版另存于 `~/Library/Application Support/Happiest Local Builds/0.4.45/Happiest.app`。

## 0.4.44 — 2026-12-28

- Mac 原生会话列表试用在横滑切换空间、动画正常结束后提前恢复滚动。取消横滑仍按原节奏处理。修复展开 Tied 组后列表位置偏移。[验证报告](docs/mac-native/pilot-0444.md)
- 系统 WKWebView 离屏六次位置检查通过。模拟桥接恢复中位 229.6 → 148.8 ms。前端构建、规则检查、滚动专项与完整工作台回归通过，cargo test --lib 140 通过、37 忽略。前台合成与实体触控板待验证。
- Mac SDK 使用经典控件，临时签名、解压副本与个人签名验证通过。Android 有 libLLVM 加载警告，ARM64 APK 已验证 dev.happiest.prototype、versionCode 4044 和原证书 v2 签名。最终构建前后源码摘要一致，归档 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.44/Happiest-macOS.zip`、`dist-mobile/releases/0.4.44/Happiest-Android-arm64.apk`。个人签名版另存于 `~/Library/Application Support/Happiest Local Builds/0.4.44/Happiest.app`。

## 0.4.43 — 2026-12-28

- Mac「原生会话列表（试用）」消除空间切换时屏幕外行高测量带来的重复挂载，保留真实尺寸变化后的刷新。[验证报告](docs/mac-native/pilot-0443.md)
- 混合列表 12 次切换完整挂载从 24 降至 12，连续换向 12 次从 2 降至 1。前端构建、规则检查、侧栏、滚动专项、完整工作台、AppKit 离屏回放通过。cargo test --lib 140 通过、37 忽略。实窗合成和实体触控板待验证。
- Mac 临时签名、解压副本及个人签名版验证通过。Android 构建出现 libLLVM 加载警告，ARM64 APK 成功生成，dev.happiest.prototype，versionCode 4043，v2 签名与原证书一致。源码摘要一致，归档 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.43/Happiest-macOS.zip`、`dist-mobile/releases/0.4.43/Happiest-Android-arm64.apk`。个人签名版另存于 `~/Library/Application Support/Happiest Local Builds/0.4.43/Happiest.app`。

## 0.4.42 — 2026-12-28

- Mac「原生会话列表（试用）」在布局稳定时原地刷新 Tied 主线、成员活动栏、时长、计数与 Monitor 时间提示，保留滚动位置、悬停及按压状态。隐藏的活动栏计时不再单独触发更新。[试用与验证](docs/mac-native/pilot-0442.md)
- 前端构建、规则检查、快捷键、侧栏、工作台专项及完整回归通过。AppKit 离屏回放检查控件复用、混合更新及无效批次拒绝。cargo test --lib 140 通过、37 忽略。实体触控板、实窗帧率和 VoiceOver 待验证。
- Mac 临时签名、解压副本和个人签名版验证通过。Android 有 libLLVM 加载警告，ARM64 通用 APK 构建成功，dev.happiest.prototype，versionCode 4042，v2 签名与原证书一致。构建前后源码摘要一致，两份归档 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.42/Happiest-macOS.zip`、`dist-mobile/releases/0.4.42/Happiest-Android-arm64.apk`。个人签名版另存于 `~/Library/Application Support/Happiest Local Builds/0.4.42/Happiest.app`。

## 0.4.41 — 2026-12-28

- Mac「原生会话列表（试用）」补齐待你决定、待检查和远程主机标记。悬停可读问题和逐台主机状态，查看成员后清除待检查标记。[试用与验证](docs/mac-native/pilot-0441.md)
- 前端构建、规则检查、快捷键、侧栏、工作台专项与完整回归通过。AppKit 离屏回放核对英文浅色、中文深色的展开、激活与折叠状态。cargo test --lib 140 通过、37 忽略。实体触控板和 VoiceOver 待体验。
- Mac 临时签名、解压副本和个人签名版验证通过。Android 有 libLLVM 加载警告，ARM64 通用 APK 构建成功，dev.happiest.prototype，versionCode 4041，v2 签名与原证书一致。构建前后源码摘要一致，两份归档 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.41/Happiest-macOS.zip`、`dist-mobile/releases/0.4.41/Happiest-Android-arm64.apk`。个人签名版另存于 `~/Library/Application Support/Happiest Local Builds/0.4.41/Happiest.app`。

## 0.4.40 — 2026-12-28

- Mac「原生会话列表（试用）」支持激活的展开 Tied 组。布局稳定后，主线、成员、状态与活动栏一起滚动。主线打开看板，活动栏打开成员详情，保留浮窗返回焦点和原滚动位置。特殊状态点等未覆盖场景沿用原列表。[试用与验证](docs/mac-native/pilot-0440.md)
- 前端构建、规则检查、快捷键、侧栏、工作台专项与完整回归通过。AppKit 离屏回放双人组深浅主题各 10 个命中点，三人组 13 个，重叠与缺失活动栏拒绝挂载。cargo test --lib 140 通过、37 忽略。实窗触控板和 VoiceOver 待体验。
- Mac 临时签名、解压副本及个人签名版验证通过。Android 有 libLLVM 加载警告，ARM64 通用 APK 构建成功，dev.happiest.prototype，versionCode 4040，v2 签名与原证书一致。构建前后源码摘要一致，两份归档 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.40/Happiest-macOS.zip`、`dist-mobile/releases/0.4.40/Happiest-Android-arm64.apk`。个人签名版另存于 `~/Library/Application Support/Happiest Local Builds/0.4.40/Happiest.app`。

## 0.4.39 — 2026-12-28

- Mac「原生会话列表（试用）」支持未激活的展开 Tied 组。Room、看板、组设置和成员菜单分别响应。点击成员后保留滚动位置，激活组继续使用原列表显示主线与活动。[试用与验证](docs/mac-native/pilot-0439.md)
- 前端构建、规则检查、快捷键、侧栏、双主题工作台专项与双人/三人 AppKit 离屏回放通过。首次完整回归停滞，独立目录重跑通过。cargo test --lib 140 通过、37 忽略。实窗触控板与 VoiceOver 待体验。
- Mac 使用经典控件，临时签名应用、解压副本和个人签名版验证通过。Android 有 libLLVM 加载警告，ARM64 通用 APK 构建成功，dev.happiest.prototype，versionCode 4039，v2 签名与原证书一致。构建前后源码摘要一致，两份归档 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.39/Happiest-macOS.zip`、`dist-mobile/releases/0.4.39/Happiest-Android-arm64.apk`。个人签名版另存于 `~/Library/Application Support/Happiest Local Builds/0.4.39/Happiest.app`。

## 0.4.38 — 2026-12-28

- Mac「原生会话列表（试用）」支持折叠的 Tied 组。点链接打开设置，点行主体展开，点右端打开看板。展开和重新折叠保留滚动位置。[范围与验证](docs/mac-native/pilot-0438.md)
- 前端构建、规则检查、空间快捷键、侧栏、工作台专项与完整回归通过。深浅色 AppKit 离屏回放验证命中、绘制及滚动位置。cargo test --lib 140 通过、37 忽略。实窗触控板和 VoiceOver 待体验。
- Mac 临时签名应用、解压副本和个人签名版均验证通过。Android 构建有 libLLVM 加载警告，ARM64 通用 APK 构建成功，dev.happiest.prototype，versionCode 4038，v2 签名与原证书一致。构建前后源码摘要一致，两份归档 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.38/Happiest-macOS.zip`、`dist-mobile/releases/0.4.38/Happiest-Android-arm64.apk`。个人签名版另存于 `~/Library/Application Support/Happiest Local Builds/0.4.38/Happiest.app`。

## 0.4.37 — 2026-12-28

- Mac「原生会话列表（试用）」支持按标签分组和行内标签。同一会话出现在多个组时，所有位置同步显示选中和运行状态，置顶后只显示一次。[试用与验证](docs/mac-native/pilot-0437.md)
- 补记已有改动：总览 Rooms 栏变窄时，协调组卡片按钮移到文字下方，不再遮挡说明（T-28，0.4.36 构建源码已含）。Very Happy 打开终端优先于后台轮询，文件和端口转发下行使用滑动窗口（T-11，已载于 0.4.28）。
- 前端构建、规则检查、空间快捷键、侧栏、工作台专项与完整回归通过。深浅主题核对多标签选中、状态、置顶、筛选和原生图层。cargo test --lib 140 通过、37 忽略。实窗触控板和 VoiceOver 待体验。
- Mac 临时签名应用、解压副本和个人签名版均验证通过。Android 有 rust-objcopy 加载 libLLVM 警告，ARM64 通用 APK 构建成功，dev.happiest.prototype，versionCode 4037，v2 签名与原证书一致。源码摘要及两份归档 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.37/Happiest-macOS.zip`、`dist-mobile/releases/0.4.37/Happiest-Android-arm64.apk`。个人签名版另存于 `~/Library/Application Support/Happiest Local Builds/0.4.37/Happiest.app`。

## 0.4.36 — 2026-12-28

- Mac「原生会话列表（试用）」支持按目录分组的普通会话。沿用路径中间缩略、完整路径提示、折叠和悬停图钉。标题与图钉之间留白不触发点击。[试用与验证](docs/mac-native/pilot-0436.md)
- 前端构建、规则检查、空间快捷键、侧栏、工作台专项与完整回归通过。深浅主题 6 组 60 条会话核对组置顶、取消、折叠及选中；无窗口 AppKit 验证悬停与命中。cargo test --lib 140 通过、37 忽略。实窗触控板和 VoiceOver 待体验。
- Mac 临时签名应用、解压副本和个人签名版均验证通过。Android 有 rust-objcopy 加载 libLLVM 警告，ARM64 通用 APK 构建成功，dev.happiest.prototype，versionCode 4036，v2 签名与原证书一致。源码摘要及两份归档 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.36/Happiest-macOS.zip`、`dist-mobile/releases/0.4.36/Happiest-Android-arm64.apk`。个人签名版另存于 `~/Library/Application Support/Happiest Local Builds/0.4.36/Happiest.app`。

## 0.4.35 — 2026-12-28

- Mac「原生会话列表（试用）」支持带置顶分隔线的普通列表。「已置顶」标题可折叠，置顶和取消置顶保留选中会话，分隔线与上下空白不响应点击。[试用与验证](docs/mac-native/pilot-0435.md)
- 前端构建、规则检查、空间快捷键、侧栏、工作台专项与完整回归通过。无窗口 AppKit 验证 3,465 个留白坐标、折叠后首条会话、1 点分隔线及 13,230 个既有命中点。cargo test --lib 140 通过、37 忽略。实窗触控板与 VoiceOver 待体验。
- Mac 临时签名应用、解压副本和个人签名版均验证通过。Android 构建有 rust-objcopy 加载 libLLVM 警告，ARM64 通用 APK 构建成功，dev.happiest.prototype，versionCode 4035，v2 签名与原证书一致。源码摘要及两份归档 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.35/Happiest-macOS.zip`、`dist-mobile/releases/0.4.35/Happiest-Android-arm64.apk`。个人签名版另存于 `~/Library/Application Support/Happiest Local Builds/0.4.35/Happiest.app`。

## 0.4.34 — 2026-12-28

- Mac「原生会话列表（试用）」在普通会话仅改变状态时原地更新图标和提示，保留滚动位置、悬停和鼠标按下目标。列表结构变化或更新被拒时重新核对整列。[试用与验证](docs/mac-native/pilot-0434.md)
- 前端构建与规则检查、空间快捷键、侧栏、工作台专项与完整回归通过。AppKit 离屏验证滚动视图复用、批量拒绝、按下目标和 13,230 个命中点。cargo test --lib 140 通过、37 忽略。实窗触控板惯性和 VoiceOver 待体验。
- Mac 临时签名应用、解压副本和独立个人签名版均验证通过。Android ARM64 通用 APK 为 dev.happiest.prototype，versionCode 4034，v2 签名与原证书一致。源码摘要和两个归档 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.34/Happiest-macOS.zip`、`dist-mobile/releases/0.4.34/Happiest-Android-arm64.apk`。个人签名版另存于 `~/Library/Application Support/Happiest Local Builds/0.4.34/Happiest.app`。

## 0.4.33 — 2026-12-28

- Mac「原生会话列表（试用）」支持运行中、后台和待确认。保留选中行短脉冲、后台空心环和等待批准、回答、登录等图标。状态更新后恢复滚动位置。[试用与验证](docs/mac-native/pilot-0433.md)
- 前端构建与规则检查、空间快捷键、侧栏、工作台专项与完整回归通过。AppKit 离屏验证四种等待图形、运行点、后台环、有限脉冲和 13,230 个命中点。cargo test --lib 140 通过、37 忽略。实窗连续惯性和 VoiceOver 待体验。
- Mac 临时签名应用、解压副本和独立个人签名版均验证通过。Android ARM64 通用 APK 为 dev.happiest.prototype，versionCode 4033，v2 签名与原证书一致。源码摘要和两个归档 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.33/Happiest-macOS.zip`、`dist-mobile/releases/0.4.33/Happiest-Android-arm64.apk`。个人签名版另存于 `~/Library/Application Support/Happiest Local Builds/0.4.33/Happiest.app`。

## 0.4.32 — 2026-12-28

- Mac「原生会话列表（试用）」开始用 AppKit 滚动普通会话列表。支持最多 96 行、无分组且仅含静态标记的列表。横滑预览、键盘聚焦或出现动态状态时保留网页交互与滚动位置。[试用与验证](docs/mac-native/pilot-0432.md)
- 前端构建、规则检查、空间快捷键、侧栏、工作台专项与完整回归通过。无窗口 AppKit 回放 13,230 个命中点一致。cargo test --lib 140 通过、37 忽略。物理触控板惯性、实窗横滑交接、跨屏与 VoiceOver 待核对。
- Mac 临时签名应用、解压副本和独立个人签名版均通过校验。Android ARM64 通用 APK 为 dev.happiest.prototype，versionCode 4032，v2 签名与原证书一致。源码摘要和两个归档 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.32/Happiest-macOS.zip`、`dist-mobile/releases/0.4.32/Happiest-Android-arm64.apk`。个人签名版另存于 `~/Library/Application Support/Happiest Local Builds/0.4.32/Happiest.app`。

## 0.4.31 — 2026-12-28

- Mac「原生会话列表（试用）」支持展开的 Tied 成员右键菜单。「打开 Room 面板」置于首项，整组归档和结束单个会话分隔显示。菜单打开后成员变化会使旧选择失效。[试用与验证](docs/mac-native/pilot-0431.md)
- 前端构建、规则检查、无窗口 AppKit 菜单和侧栏、空间快捷键、工作台菜单专项与完整回归通过，cargo test --lib 140 通过、37 忽略。实际桌面菜单定位和 VoiceOver 待核对。
- Mac 临时签名应用、解压副本和独立个人签名版均通过校验。Android ARM64 通用 APK 为 dev.happiest.prototype，versionCode 4031，v2 签名与原证书一致。源码摘要和两个归档 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.31/Happiest-macOS.zip`、`dist-mobile/releases/0.4.31/Happiest-Android-arm64.apk`。个人签名版另存于 `~/Library/Application Support/Happiest Local Builds/0.4.31/Happiest.app`。

## 0.4.30 — 2026-12-28

- Mac 开启「原生会话列表（试用）」后，普通会话行和省略号的右键菜单使用 Rust + AppKit，分组展示操作，保留灰色禁用项。取消时不执行动作，目标变化时丢弃旧选择。左键入口、Tied 和归档保留原有行为。修复菜单关闭状态下复制的备用路径。[试用与验证](docs/mac-native/pilot-0430.md)
- 前端构建、规则检查、无窗口 AppKit 菜单和侧栏、工作台菜单专项、空间快捷键、完整工作台回归通过。cargo test --lib 140 通过、37 忽略。实窗菜单位置和 VoiceOver 待核对。
- Mac 临时签名应用、解压副本及个人签名版验证通过。Android 通用 ARM64 APK 包名 dev.happiest.prototype，versionCode 4030，v2 签名与原证书一致。源码摘要和两个归档 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.30/Happiest-macOS.zip`、`dist-mobile/releases/0.4.30/Happiest-Android-arm64.apk`。个人签名版另存于 `~/Library/Application Support/Happiest Local Builds/0.4.30/Happiest.app`。

## 0.4.29 — 2026-12-28

- Mac「原生会话列表（试用）」滚动和切换空间时暂时隐藏并复用列表控件。关闭试用后释放。18 行长列表的离屏恢复中位耗时在浅色下降约 24%，深色下降约 28%。保留现有手势与终端行为。[试用与验证](docs/mac-native/pilot-0429.md)
- 前端构建、规则检查、侧栏投影与延迟回执、活动条、空间快捷键、完整工作台、WKWebView 和 AppKit 检查通过。12 组重建与复用的离屏图一致。cargo test --lib 140 通过、37 忽略。未测实窗帧率。
- Mac 临时签名应用、解压副本及独立个人签名版验证通过。Android 通用 ARM64 APK 包名 dev.happiest.prototype，versionCode 4029，v2 签名与原证书一致。源码摘要及两份归档校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.29/Happiest-macOS.zip`、`dist-mobile/releases/0.4.29/Happiest-Android-arm64.apk`。个人签名版独立保存在 `~/Library/Application Support/Happiest Local Builds/0.4.29/Happiest.app`。

## 0.4.28 — 2026-12-28

- Very Happy 打开终端不再排在后台轮询之后，文件和端口转发的下行传输改用滑动窗口。
- Mac「原生会话列表（试用）」支持自适应窄侧栏。新增会话图标、短名称、分组标题、计数、图钉、箭头、折叠 Tied 链接和选中边线。当前窗格保留主题色竖条。底色和动态状态留在网页层，悬停及右键卡片沿用现有入口。[试用和截图](docs/mac-native/pilot-0428.md)
- npm run build、规则检查、TypeScript、cargo test --lib（140 通过，37 忽略）、18 项前端单测、空间快捷键、侧栏投影和完整工作台回归通过。追加双窗格横滑与离屏 AppKit 像素检查通过。实窗合成和 VoiceOver 待核对。
- 临时签名 Mac 应用、解压副本及独立个人签名版均验证通过。Android ARM64 通用 APK 为 dev.happiest.prototype，versionCode 4028，v2 签名与现有证书一致。源码摘要和两个归档的 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.28/Happiest-macOS.zip`、`dist-mobile/releases/0.4.28/Happiest-Android-arm64.apk`。个人签名版单独保存在 `~/Library/Application Support/Happiest Local Builds/0.4.28/Happiest.app`。

## 0.4.27 — 2026-12-28

- Mac「原生会话列表（试用）」支持归档标题、本地时间、归档盒与 Tied 链接图标和选中背景。归档详情、横滑与指定目标空间恢复沿用原流程。[试用和截图](docs/mac-native/pilot-0427.md)
- 共享工作区同时包含 Dev2 的 Very Happy 请求调度和传输改动。第一批构建期间源码有更新，已隔离首批产物并重新构建。最终两端构建前后源码摘要一致。
- npm run build、规则检查、TypeScript、cargo test --lib（140 通过，37 忽略）、18 项前端单测、Very Happy 与轮询测试（19 项，含重复覆盖）、空间快捷键和完整工作台回归通过。离屏 AppKit 核对明暗主题选中、文字和图标。实窗合成和 VoiceOver 待核对。
- 临时签名 Mac 应用、解压副本及独立个人签名版均验证通过。Android ARM64 通用 APK 为 dev.happiest.prototype，versionCode 4027，v2 签名与现有证书一致。两个归档的 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.27/Happiest-macOS.zip`、`dist-mobile/releases/0.4.27/Happiest-Android-arm64.apk`。个人签名版单独保存在 `~/Library/Application Support/Happiest Local Builds/0.4.27/Happiest.app`。

## 0.4.26 — 2026-12-28

- Mac「原生会话列表（试用）」支持普通分组标题、目录缩略、会话数和折叠箭头。收起所有组仍显示分组头，置顶、横滑和键盘交互沿用原按钮。[试用和截图](docs/mac-native/pilot-0426.md)
- npm run build、规则检查、TypeScript、cargo test --lib（137 通过，36 忽略）、18 项前端单测、侧栏投影、空间快捷键和完整工作台回归通过。离屏 AppKit 核对明暗主题的标题、路径、计数和两种箭头方向。实窗合成和 VoiceOver 待核对。
- 临时签名 Mac 应用、解压副本及独立个人签名版均验证通过。Android ARM64 通用 APK 为 dev.happiest.prototype，versionCode 4026，v2 签名与现有证书一致。源码摘要和两个归档的 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.26/Happiest-macOS.zip`、`dist-mobile/releases/0.4.26/Happiest-Android-arm64.apk`。个人签名版单独保存在 `~/Library/Application Support/Happiest Local Builds/0.4.26/Happiest.app`。

## 0.4.25 — 2026-12-28

- Mac「原生会话列表（试用）」现覆盖折叠 Tied 组。第一行保留成员图标、额外人数和主线，第二行保留机器、标签与右对齐角色。过窄字段沿用网页截断。点击展开、横滑与终端焦点维持原有行为。[试用和截图](docs/mac-native/pilot-0425.md)
- npm run build、规则检查、TypeScript、cargo test --lib（137 通过，36 忽略）、18 项前端单测、五成员投影、空间快捷键及完整工作台回归通过。AppKit 离屏测过明暗主题、短列、对齐复用与越界拒绝。实窗合成、VoiceOver 和跨屏缩放待核对。
- 临时签名 Mac 应用、解压副本及独立个人签名版均验证通过。Android ARM64 通用 APK 为 dev.happiest.prototype，versionCode 4025，v2 签名与现有证书一致。源码摘要和两个归档的 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.25/Happiest-macOS.zip`、`dist-mobile/releases/0.4.25/Happiest-Android-arm64.apk`。个人签名版单独保存在 `~/Library/Application Support/Happiest Local Builds/0.4.25/Happiest.app`。

## 0.4.24 — 2026-12-28

- Mac「原生会话列表（试用）」支持普通和展开 Tied 成员的 Claude、Codex、Antigravity 矢量图标及静态状态点。保留动画、手势、菜单和焦点行为。修正 macOS 解析 Codex 矢量图时轮廓缺失的问题。[试用及验证](docs/mac-native/pilot-0424.md)
- npm run build、规则检查、TypeScript、cargo test --lib（137 通过，36 忽略）、18 项前端单测、侧栏与空间快捷键、完整工作台回归通过。离屏 AppKit 检查图标覆盖率与状态点，旧 Codex 资源可复现失败，修正后通过。浏览器 48px RGBA 保持一致。实窗合成和 VoiceOver 待核对。
- 临时签名 Mac 调试包、解压副本与独立个人签名版均校验通过。Android ARM64 通用 APK 为 dev.happiest.prototype，versionCode 4024，v2 签名与现有证书一致。构建前后源码摘要一致，两个归档的 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.24/Happiest-macOS.zip`、`dist-mobile/releases/0.4.24/Happiest-Android-arm64.apk`。个人签名版单独保存在 `~/Library/Application Support/Happiest Local Builds/0.4.24/Happiest.app`。

## 0.4.23 — 2026-12-28

- Mac 的「原生会话列表（试用）」新增 Rust/AppKit 行内排版和选中底色。双窗格中当前会话更醒目，另一窗格的会话保留浅底色。Tied 成员高亮仅覆盖第一行。沿用上一版开关，首次使用默认关闭。[试用和测量记录](docs/mac-native/pilot-0423.md)
- npm run build（含规则检查与 TypeScript）、cargo test --lib（137 通过、36 忽略）、18 项前端单测、侧栏投影、空间快捷键及完整 test-space-workspaces.mjs 均通过。离屏 AppKit 明暗主题、双窗格采样与 WKWebView 挂载、更新和移除通过。实窗合成、VoiceOver 和跨屏缩放待核对。
- Mac 调试包、解压副本及独立个人签名版均已验证。Android ARM64 通用 APK 的包名为 dev.happiest.prototype，versionCode 4023，v2 签名与现有证书一致。构建前后源码摘要相同，两个归档的 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.23/Happiest-macOS.zip`、`dist-mobile/releases/0.4.23/Happiest-Android-arm64.apk`。个人签名版单独保存在 `~/Library/Application Support/Happiest Local Builds/0.4.23/Happiest.app`。

## 0.4.22 — 2026-12-28

- Mac 设置 → 通用 → 外观新增「原生会话列表文字（试用）」，默认关闭。通过 Rust 和 AppKit 显示侧栏会话名称、Tied 角色与机器等单行文字。保留原有选中、菜单、滚动、空间手势、终端和安卓交互。试点范围与回退见 [验证说明](docs/mac-native/pilot-0422.md)。
- 检查：npm run build（含 check:rules 和 TypeScript）、cargo test --lib（137 通过、36 忽略）、18 项前端单测、空间快捷键、侧栏投影与回退、完整 test-space-workspaces.mjs（含深浅色工作台试点场景）、离屏 AppKit 绘制及 WKWebView 挂载/更新/移除通过。未在用户桌面验证实窗合成。当前 SDK 采用经典 Mac 窗口控件。
- 验证：Mac 调试包、解压副本及独立个人签名版校验通过。通用 APK 为 dev.happiest.prototype，ARM64，versionCode 4022，v2 签名与现有证书一致。两端源码摘要一致，归档 SHA256 校验通过。
- Artifacts：`src-tauri/target/debug/bundle/macos/Happiest.app`、`dist-mobile/Happiest-Android-arm64.apk`、`dist-mobile/releases/0.4.22/Happiest-macOS.zip`、`dist-mobile/releases/0.4.22/Happiest-Android-arm64.apk`。个人签名版位于 `~/Library/Application Support/Happiest Local Builds/0.4.22/Happiest.app`，未纳入归档。

## 0.4.21 — 2026-12-28

- The lead meeting opens inside the overview (T-13). In Rooms, "Start/Go to lead meeting" in the top bar, on the coordinator card and in the phone's bottom bar opens the coordinator's Room panel beside the overview, as a sheet on phones. It no longer switches space or jumps to the coordinator's terminal. Comments, decision cards, task receipts and the meeting form all work there. Clicking group and member nodes in the org chart still jumps as before.
- Running state (T-13). The coordinator card, the coordinator node in the org chart and the phone outline now follow the members' live session activity:
  - Running while a member works.
  - Needs input when one is stopped at a CLI prompt.
  - Online only when every member is idle.
  - Offline otherwise.
- The meeting's host node had its avatar fixed to idle. It now follows the host session and shows its state. A lead's state still comes from the coordinator's snapshot, but a lead whose session is running now shows Running, and returns to Online when the turn ends. Recovering, offline and unrecoverable are left as they are. The target chip on action cards shows the same state.
- Android Room decision cards (T-14, Dev).
  - Cards no longer show `[object Object]`. When a paired or SSH request was refused, the structured error was turned into a string as is; cards now show its message (including host-key and unknown errors) and keep what you typed, so you can check and try again.
  - Choice cards accept a typed reply without picking an option.
  - A shortened card in a large room is not answered until its full text has loaded for the same round, ID, kind and state.
  - Approving a coordinator action card sends the exact text it displayed, and on Android the approval goes through the paired Mac that runs the action. Without a paired Mac, the approval is blocked and says so. Rejecting it needs a reason.
- Checks on the merged sources:
  - `npm run build`, which includes `check:rules` and TypeScript, passed.
  - `node --test scripts/*.test.mjs`: 118/118, including the new `meeting-state.test.mjs`.
  - All 17 `scripts/test-*.py` suites passed, plus `test_happiest_todos.py` and `test_tied_exchange.py`.
  - `cargo test --lib`: 137 passed, 0 failed, 36 ignored.
  - Ignored tests run with an isolated `TMUX_TMPDIR`: `room_` (4 cases), `agent_stages_to_the_pane_without_a_terminal_client` and `coordinator_resumes_without_attaching_or_writing`.
  - `paired_room_preview_checks_registration_and_origin` passed with HOME and TMUX_TMPDIR set to the same new `/tmp/happiest-room-files.*` directory. Dev extended it in T-14 with card reads, answers, stale-round refusal and duplicate answers.
  - All 14 headless suites passed: `test-android-room-cards` (touch submit on phone and tablet), `council-ui`, `design-capture`, `idle-performance` (10 idle scenes, no infinite animations), `meeting-room-ui`, `multi-window-sync`, `overleaf-search`, `overview-rooms`, `preview-design-ui`, `space-shortcuts`, `space-workspaces` (meeting opened in place on desktop and phone), `terminal-fit`, `tied-room-ui` and `todos-windows`.
  - The new T-13 checks failed before the fix.
  - `src/main.tsx` is 4531 lines (limit 4542).
  - Logs and screenshots are in `dist-mobile/reviews/release-0421/`, `dist-mobile/reviews/meeting-in-place-t13/` and `dist-mobile/reviews/room-android/`.
- Not verified:
  - These checks ran in headless Chromium, so the cards have not been tested on a physical Android phone or tablet. On Android, the original refusal behind `[object Object]` could not be traced, because the user's device was not read.
  - The Mac app has not been checked in a real WKWebView window.
  - No real meeting across machines has been run, so live state changes are unchecked.
  - Approving coordinator actions from a real paired phone through the Mac has not been tried.
- Packaged both platforms from the final sources.
  - Source hash `41174b09…dc47776`, the same before the Mac build and after the Android build. Computed as for 0.4.20.
  - Mac debug app 0.4.21, identifier `dev.happiest.prototype`. It is ad-hoc signed; `codesign --verify --deep --strict` passed on the app and on the copy extracted from the ZIP.
  - The copy signed with the personal identity by `npm run mac:local` also verified. It is not in the archive.
  - Universal ARM64 APK: `dev.happiest.prototype`, versionName 0.4.21, versionCode 4021. It verifies with v2 and the retained signer, SHA-256 `4954f0d0c6ac38e815c89f7a60ad7d85038604fdacb6cbdf593d128e5092474b`.
  - Nothing was committed or pushed.
- Artifacts:
  - `src-tauri/target/debug/bundle/macos/Happiest.app`
  - `dist-mobile/releases/0.4.21/Happiest-macOS.zip` (SHA-256 `eab87a47…f86bcf1`)
  - `dist-mobile/releases/0.4.21/Happiest-Android-arm64.apk` (SHA-256 `a69d2976…b03baa9`), identical to `dist-mobile/Happiest-Android-arm64.apk`
  - `SHA256SUMS` and `SOURCE-SHA256`, next to the archives
  - Personal copy: `~/Library/Application Support/Happiest Local Builds/0.4.21/Happiest.app`

## 0.4.20 — 2026-12-27

- The lead meeting is now the global coordinator's own Room. The leads do not have to be present: the coordinator reads the groups in its scope, talks to you and proposes work, and you confirm each action. Rooms (top bar, coordinator card, phone dock) shows "Start lead meeting", or "Go to lead meeting" once a round is open; it opens the coordinator's Room panel, where an unopened round asks only for a topic and a host. The panel is marked "Lead meeting" and its org chart shows you, the host and one card per group lead.
- Coordinator reads (Dev T-5, helper 25). `coord groups` and `coord show --group ID` return a read-only activity snapshot of each group in scope (rooms, tasks, Monitor, Todos), at most 128 KiB per group. `coord tail --group ID [--member ID] [--lines N]` reads recent terminal output: the Mac re-checks the group, member and grant, the target machine masks likely secrets as `[redacted]`, and reads are limited to once a minute per member and 1–500 lines. Every read leaves a whiteboard note (time, reader, source, line count, never the text). Revoking the grant takes effect at once, with a 30-second lease when the Mac is unreachable. No liaison, public name or project Room is needed. Secret masking matches known patterns and cannot catch every format.
- Bringing leads online. Opening the meeting refreshes the connected machines and inboxes and quietly resumes recoverable leads one at a time, on this Mac and on connected remote machines, without typing anything into them. Running sessions are left alone. A Codex session without a saved conversation ID is not resumed automatically, so it never opens a picker. Each lead shows one of six states: online, running, resuming, resumed, offline (with cache time) or cannot resume (with the reason in the UI language). A lead waiting at a CLI confirmation is marked "Needs confirmation". A lead that needs you has one button: Handle, Reconnect or Open session.
- Action cards. `coord assign`, `coord open-room`, `coord propose-end` and `coord propose-group` each create a separate decision card in the coordinator's Room, and nothing crosses groups until you confirm that card. Dissolving a group has a red card and creating one a dashed card; both list their risks and the number of sessions affected, and need a tick before Confirm. Assigning work to a group without a Room opens one. Offline leads get the work queued and delivered once on reconnect, with actions deduplicated by ID. Receipts appear under the meeting task: Delivered (opens the task in the target Room), Queued (copy the instruction) or Failed (retry that one action with `coord_retry`, or copy the instruction).
- Dissolving keeps a read-only archive (Dev T-7, helper 26). Before a confirmed dissolve, the Mac saves a masked, owner-only snapshot of the group's rooms under `~/.local/share/happiest/room-archives` and only then removes the group. A save failure or a record over 24 MiB stops the dissolve. From the dissolve task, "View read-only archive" pages through tasks, threads, decisions, whiteboard and activity, even when the original machine is offline. A new group created through a card uses the coordinator's first session's machine, space and folder, with 2–8 `agent:role` members.
- Reports. Source references such as `[source: FusionA · terminal · 21:42]` in the coordinator's messages become chips that open the original session or that group's Room, and `[redacted]` shows as "Masked". Messages with sources carry a read bar ("Read-only · read 5/6 groups · Paper from cache · 1 likely secret masked · 6 read records"); the summary strip adds "Read records N".
- The old invitation flow is gone (T-8). Removed: invitations and their preview, representative confirmation, input rounds, the liaison requirement for meetings ("Set a liaison to join", "Check liaisons"), the meeting dialog and five-step bar, Rooms multi-selection and "Invite selected", the meeting nodes, lines and rep marks in the org chart, and meetings in Needs me. "To decide" now counts room decision cards only ("4 to decide"), the lead meeting's action cards included. Meetings held with the old flow stay readable from "Past meetings (N)" on the coordinator card: the accepted decision card, receipts with a single retry and copy, the Todos draft and the link back from a Todos item. Meetings that had not finished are marked "Unfinished · stopped". The liaison remains the member that receives ordinary cross-group tasks.
- Visual review fixes (T-10, from the UI Design review). M-01: on a 390 px phone, Rooms rows no longer cut off "Synced 1m ago" and "Open room" at the right edge. After the T-8 checkbox column was removed, the phone grid still reserved two columns. The sync time and buttons now wrap under the row's text in a single column. A new check in `test-overview-rooms` failed on the old CSS (five rows clipped) and passes now. P-01: lead cards show reasons and cache times on up to three lines, with the full text as a tooltip, and the fix button wraps under a long reason. Cache times use 24-hour `HH:MM`. P-02: "1 session affected" and "1 likely secret masked" are now singular. P-03: on a phone, a card's note takes its own line and Reject and Confirm share the next one. P-04: the phone avatar strip fades out over 30 px before the expand button. P-05: a new-group card shows "Starts in <machine · space · folder>" and its footer reads "Will be created on <machine · space>". Both are taken from the coordinator's first session, so you can see where the group will be created before confirming.
- Checks:
  - `npm run build` (includes `check:rules` and TypeScript) ran on the final sources.
  - `node --test scripts/*.test.mjs`: 115/115.
  - All 17 `scripts/test-*.py` suites, plus `test_happiest_todos.py` and `test_tied_exchange.py`, exited 0.
  - `cargo test --lib`: 137 passed, 0 failed, 36 ignored.
  - Isolated `TMUX_TMPDIR` runs with `--ignored`:
    - `room_`: four cases plus `paired_room_preview_checks_registration_and_origin`. The preview case needs HOME and TMUX_TMPDIR in one new `/tmp/happiest-room-files.*` directory, as DEVELOPMENT.md says. It failed once without that setup and passed with it.
    - `agent_stages_to_the_pane_without_a_terminal_client` passed.
    - `coordinator_resumes_without_attaching_or_writing` passed.
  - All 13 headless suites passed: `test-council-ui`, `design-capture`, `idle-performance` (10 idle scenes with no infinite animations), `meeting-room-ui`, `multi-window-sync`, `overleaf-search`, `overview-rooms`, `preview-design-ui`, `space-shortcuts`, `space-workspaces`, `terminal-fit`, `tied-room-ui` and `todos-windows`.
  - `src/main.tsx` is 4531 lines, under its 4542 limit.
  - Logs and screenshots are in `dist-mobile/reviews/coordinator-room-0420/` (`logs/`, `rooms/`, `cleanup/`); earlier evidence folders are untouched.
- Known limits and unverified items:
  - A group created from a card always starts on the coordinator's machine, space and folder. The card names that place, but you cannot pick another one yet.
  - Secret masking matches known patterns and cannot catch every format.
  - Every check above ran headless in Chromium. Not checked: the Mac WKWebView by eye, the APK on a physical phone or tablet, a real multi-machine meeting with remote leads, and a real dissolve or group creation on your machines.
- Packaged both platforms from the final sources.
  - Source hash: `22a56348…cea165`. It was the same before the Mac build and after the Android build. It is the SHA-256 of the sorted per-file hashes of tracked and untracked, non-ignored files, excluding RELEASES.md.
  - Mac debug app 0.4.20, identifier `dev.happiest.prototype`. It is ad-hoc signed, and `codesign --verify --deep --strict` passed on the app and on the copy extracted from the ZIP.
  - `npm run mac:local` made a separate copy signed with the personal identity, which also verified. It is not in the archive.
  - Universal ARM64 APK: `dev.happiest.prototype`, versionName 0.4.20, versionCode 4020. Verified with v2 and the retained signer SHA-256 `4954f0d0c6ac38e815c89f7a60ad7d85038604fdacb6cbdf593d128e5092474b`.
  - Nothing was committed or pushed.
- Artifacts:
  - `src-tauri/target/debug/bundle/macos/Happiest.app`
  - `dist-mobile/releases/0.4.20/Happiest-macOS.zip` (SHA-256 `91e81e7c…fc8170`)
  - `dist-mobile/releases/0.4.20/Happiest-Android-arm64.apk` (SHA-256 `2f484922…996597`), identical to `dist-mobile/Happiest-Android-arm64.apk`
  - `SHA256SUMS` and `SOURCE-SHA256`, next to the archives
  - Personal copy: `~/Library/Application Support/Happiest Local Builds/0.4.20/Happiest.app`
  - Screenshots and logs: `dist-mobile/reviews/coordinator-room-0420/`

## 0.4.19 — 2026-12-27

- Lead meetings only accept liaisons (T-3). A group can join a lead meeting only after a member is named as its external liaison; the lead or first member is no longer used as a fallback, and the coordinator also needs a liaison to host. Groups without one stay visible in Rooms, the org chart, the launcher and on phones with "Set a liaison to join" and a one-step link to the liaison picker. Earlier invitations that went to a fallback contact are marked as needing a liaison and cannot submit input or receive actions; delivered actions are kept. Groups without a public name, idle groups and groups whose last round closed can still join.
- Lead meeting launcher and progress (T-5). Rooms and the org chart always show "New council meeting"; phones use a bar pinned to the bottom. Each group that cannot be selected says why, in the same place on every surface, with a one-step fix (pick the liaison inside the dialog without losing the draft, add the group to the coordinator's scope). Meetings show a static five-step progress bar (invite, input, decision card, action receipts, Todos); receipts name the actual destination ("Open FusionA room T-1", "Open KBL inbox"), and a failed action can be retried on its own or its instruction copied. Tied settings → External lists groups by space · machine and liaison instead of IDs, and both places offer "Check liaisons".
- Room entry points and first screen (T-4). Every expanded Tied group has a "Room" capsule in the sidebar and the terminal header (a dot while running, "Room · N" while decisions wait, the door icon with a badge in narrow terminals), the group menu starts with "Open room panel", and the sidebar menu and the command bar open "Rooms and org chart" directly. The Room panel opens with "To decide N · Alerts N · Running N" (decide and alerts jump to their cards), keeps the budget secondary and on phones starts with the avatar strip so the first decision card is on the first screen.
- Review fixes (T-7). R-01: the Todos island over the terminal header never covers the title, the Room entry or the header buttons; where the gap is too narrow it shrinks to its status dot or hides, and returns when the terminal widens. R-02: "to decide" is counted one way everywhere (`src/room-decisions.ts`): each pending room decision card (held-back ones included) and each lead meeting waiting for the user is one item. The "you" node reads "4 items (3 room cards · 1 meeting)", and the Needs-me chip, Needs me in the overview sidebar (its heading adds "· 4 to decide" when alerts and requests are listed too), each Room capsule and each list row use the same number; waiting meetings in the list show "1 to decide". S-01: the sidebar group name keeps a minimum width and Monitor is an icon with its time in the tooltip. S-02: rounds and meeting ids in the council views use the short "#21aa" tag, and the launcher shows a round only to tell apart groups with the same name. S-03: "group action" is now "group inbox decision". S-04: the phone avatar strip fades out before the expand button. S-05: the liaison picker in "Check liaisons" looks like a field and the dialog has a standard footer with a Close button. S-06: idle group cards no longer repeat the liaison line.
- Checks: `npm run build` (with `check:rules`), `npx tsc --noEmit`, `node --test scripts/*.test.mjs` 110/110 (new R-02 test: one room with several cards gives equal counts for the you node, the chip, Needs me, each row and each capsule; the previous chip formula gives 4 instead of 6 there), all 15 `scripts/test-*.py` suites, `cargo test --lib` 136 passed with 35 ignored, and under an isolated `TMUX_TMPDIR` `ssh::tests::room_` 4 passed and `agent_stages_to_the_pane_without_a_terminal_client` 1 passed. Headless: `scripts/test-tied-room-ui.mjs`, `scripts/test-space-workspaces.mjs` (24 groups, now checking the island in wide and narrow terminals against the visible header and the group-name width), `scripts/test-overview-rooms.mjs` (items on the you node, the chip and each row), `scripts/test-council-ui.mjs` (short tags, no "group action", footer and picker styles, no repeated liaison), `scripts/test-todos-windows.mjs` and `scripts/test-idle-performance.mjs` (10 scenes, 0 animations). `src/main.tsx` is 4524 of 4542 lines. Not verified: Mac WKWebView, Android devices and a real multi-machine meeting; the ignored paired preview test was not run.
- Packaged both platforms from the final sources. Mac debug app 0.4.19, identifier dev.happiest.prototype: ad-hoc signed, `codesign --verify --deep --strict` passed on the app and on the copy extracted from the ZIP; the personally signed copy from `npm run mac:local` verified (an earlier 0.4.19 local copy built before the S-05 fix was moved out of the builds folder). Universal ARM64 APK: versionName 0.4.19 / versionCode 4019, package dev.happiest.prototype, arm64-v8a, v2 signature verified with the retained signer SHA-256 4954f0d0c6ac38e815c89f7a60ad7d85038604fdacb6cbdf593d128e5092474b. The existing rust-objcopy warning leaves libhappiest_lib.so unstripped. Source hash 4cf622ef16db02c30256b0ac6070c98ac3cc04c4e744c9da9d12211a5eebace2 (SHA-256 over the sorted per-file SHA-256 lines of tracked and untracked sources under src, src-tauri/src and src-tauri/android plus the version and build configs) was the same before the Mac build and after the Android build.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/releases/0.4.19/Happiest-macOS.zip`, `dist-mobile/releases/0.4.19/Happiest-Android-arm64.apk`, `dist-mobile/Happiest-Android-arm64.apk`, with `SHA256SUMS` and `SOURCE-SHA256` beside the archives. Screenshots: `dist-mobile/reviews/room-interaction-0419/` (T-7 fixes), `room-interaction-t4/`, `council-launcher-t5/`, `council-liaison-t3/`. Personal copy: `~/Library/Application Support/Happiest Local Builds/0.4.19/Happiest.app`, excluded from archives. No Git write performed by the development session.

## 0.4.18 — 2026-12-27

- Lead meetings now reach all Tied groups by default when coordination is enabled. Existing narrower scopes stay in place. You can limit invitations to trusted groups, spaces or individual groups, or turn coordination off. Ordinary cross-group tasks still require the original allowed destination and approval.
- In Rooms or the org chart, select an idle group or one whose last round has closed. No public profile or active task is required. An appointed liaison, the current lead or the first member receives the invitation, in that order. Duplicate display names require group IDs. The preview identifies group actions before you send.
- Accepted actions go to the group's meeting record without starting a round or creating tasks. Receipts and Todos keep their original meeting references when work starts later. Active rounds still require the matching round. The Mac stops relaying revoked grants immediately and clears them on reconnect. Missing snapshots stay offline and never count as consent.
- Checks: reproduced the previous restrictions in Node, Python, Rust and headless UI tests before the fix. `npm run check:rules`, `npm run build` including TypeScript, 107 Node tests, all 15 Python script suites and both SSH helper suites passed. `cargo test --lib` passed 136 with 35 ignored by default. Seven of the ignored tests passed separately in isolation, covering four Room cases, pane staging, paired phone control and file preview. The old-helper fixture in the paired preview test now sets the legacy version independently of the installed revision. The installed helper 23 passed a real PTY test with two same-name groups. A separate Mac relay test covered cold start and offline revocation with temporary homes.
- Headless checks passed for Council, Rooms, Tied settings, the workbench, multi-window Todos and all 10 idle scenes with zero infinite animations. See `dist-mobile/reviews/council-reach-0418/` for screenshots 16–20, phone layouts, timing data and logs. No physical Android, native Mac WebView or real multi-machine meeting was exercised.
- Verified both Mac signatures and the extracted ad-hoc archive. The ARM64 APK has package `dev.happiest.prototype`, version 0.4.18 (4018) and the retained v2 signer. Android packaged libhappiest_lib.so unstripped. Mac used classic controls with this SDK. Both builds used the same application sources. Only tests and documentation changed after packaging.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/releases/0.4.18/Happiest-macOS.zip`, `dist-mobile/releases/0.4.18/Happiest-Android-arm64.apk`, `dist-mobile/Happiest-Android-arm64.apk`. The release directory includes `SHA256SUMS` and `SOURCE-SHA256`. The personal copy at `~/Library/Application Support/Happiest Local Builds/0.4.18/Happiest.app` stays outside the archives.

## 0.4.17 — 2026-12-27

- Council Room · Rooms view (T-11). Overview has a Rooms view with a "List | Org chart" switch over every Tied group in this Mac's workspace, including the remote machines and paired phones it reaches. Both views share the state chips (Current, Open, Blocked, Needs me, Paused, Closed, All), the space, project and lead filters, search and a multi-selection that survives switching; the selection bar marks groups outside the filter and drops rounds that changed. Rows and cards show space · machine (highlighted when two groups share a name), round, room state, blockers, decisions waiting, goal, lead, liaison, task progress, the next deliverable with its date and the sync time. An offline or unreadable machine keeps its last good read ("Cached at 09:00"), its members read as unknown and its room state turns a neutral "Open · cached". Groups without a room, with stale Monitor data or with a closed round are listed and read-only. Clicking a group opens its current round, a member opens its terminal, the gear opens its Tied settings; everything routes by machine, group and round ids, never by name.
- The org chart is a read-only global picture: you on top with the decisions waiting, the global coordinator and each live lead meeting below, the project groups in one framed column per space (wrapped into sub-columns so the chart fits the canvas) and the members of expanded groups under their card. Groups with blockers or decisions for you open by default; collapsed groups render no members. In-group routes reuse the Room chart's layout. Cross-group sends are dashed arrows between liaisons, entering from the side no sibling blocks, or between group cards; coordination grants are dotted lines; meetings are dashed lines to each invited group, matched by group and round. Lines run on lanes and rails 7 px and 5 px apart and never cut through another card. Hovering or focusing a card or line explains it; the legend uses the canvas's own line styles. Phones and narrow windows get the same hierarchy as an indented list. Pan and zoom moved out of the Room panel into a shared hook (`src/pan-zoom.ts`) that only changes the outer transform.
- Council Room · data and coordination (T-12). `src/rooms-data.ts` builds the Rooms model as a pure function with no requests or timers, and the view computes nothing while hidden. Room helper 6 and Tied helper 21 bind answers, state changes and deliverable edits to the room round, read history read-only and keep the last good read on failure. Tied settings → External can name a global coordinator, its default liaison and its scope (trusted groups, chosen spaces or chosen groups). `team --json` carries only the public directory the grant allows; revoking it removes the entry on the next sync, with a 30-second lease when offline.
- Council Room · lead meetings (T-14, T-15, T-17). Helper 22 with a separate `council.py`: a preview from the selected groups and rounds, invitations sent only after the user has reviewed names, rounds, liaisons, suggested representatives, materials and risk warnings, two rounds of input within a contact budget, a versioned decision card with allocation limits and below-minimum trade-offs, per-group actions with receipts and a retry limited to one failed action, and Todos drafts that preview the diff, save against the base revision and merge three ways. Opening a source re-reads the meeting and checks version, group, machine, round and task first. The interface covers the invite preview, the meeting view with participant states, the decision card, receipts and the plan, with the visual fixes from the T-16 review.
- Council Room · integration (T-18). The org chart and list now show live meetings from the council data: one node per meeting with its phase and reply counts, warm outlines and "Meeting · Represented / Submitted / Declined / Absent / Offline" on invited group cards, a "Rep" capsule only for a representative the group confirmed, and "N not on this chart" when an invitation names an earlier round. Clicking a meeting opens it; "Start lead meeting" hands the selected group and round ids to the preview. Visual fixes from the review: member role names and their lead/liaison capsule each get their own line and are never clipped, the sync time has its own row on group cards and is always complete, offline rooms lead with "Offline" instead of a green state, and on phones lines break only between items and the coordinator's buttons share a row.
- Performance budget (T-13). An idle window no longer burns GPU on finite effects. Room pulses, flows, the status dot, the terminal cursor and spinners now stop after a few cycles; a focused terminal went from 120 style recalculations per second to 0, the Room panel's GPU process from 422% to 1.3% CPU and the Tied canvas from 553% to 0.1%. The Android session list no longer runs five animations and the Android terminals hold one WebGL context instead of six. `scripts/test-idle-performance.mjs` checks ten scenes (now including the Rooms org chart) against the budget in DEVELOPMENT.md.
- Checks: `npm run build` (with `check:rules`), `npx tsc --noEmit`, `node --test scripts/*.test.mjs` 104/104 (the org layout has 8 tests; the lane-spacing and meeting-lane tests failed before their fixes), all 15 `scripts/test-*.py` suites plus `src-tauri/src/ssh/test_tied_exchange.py` and `test_happiest_todos.py`, `cargo test --lib` 136 passed with 35 ignored, and under an isolated TMUX_TMPDIR `ssh::tests::room_` 4 passed and `agent_stages_to_the_pane_without_a_terminal_client` 1 passed. Headless: `scripts/test-overview-rooms.mjs` (S0 and 50-group seeds, meetings, offline, same-name, zh/en, dark/light, phone; 50 groups and 300 members open in 28.8 ms, zoom changes 0 DOM nodes with frames at p95 9.4 ms, expanding all takes 57.8 ms), `scripts/test-tied-room-ui.mjs`, `scripts/test-space-workspaces.mjs` (22 groups), `scripts/test-todos-windows.mjs` (with `HAPPIEST_TEST_CHROME` pointing at the local headless shell), `scripts/test-council-ui.mjs` and `scripts/test-idle-performance.mjs` (10 scenes, 0 infinite animations). The ignored `lan::host::room_preview_tests::paired_room_preview_checks_registration_and_origin` needs HOME under /tmp and was not run. Not verified: Mac WKWebView and Android devices, the Android Back key, real cross-machine meetings.
- Packaged both platforms. Mac debug app version 0.4.17, identifier dev.happiest.prototype: ad-hoc signed, `codesign --verify --deep --strict` passed on the app and on the copy extracted from the ZIP; the separate personally signed copy from `npm run mac:local` verified. Universal ARM64 APK: versionName 0.4.17 / versionCode 4017, package dev.happiest.prototype, arm64-v8a, v2 signature verified with the retained signer SHA-256 4954f0d0c6ac38e815c89f7a60ad7d85038604fdacb6cbdf593d128e5092474b. The existing note that libhappiest_lib.so could not be stripped remains; the build and signature checks succeeded. Application source hash 3071c67859af36651b06bd0f5c861000299c7c44d1fc031096345e416ff89424 (SHA-256 over the per-file SHA-256 of tracked and untracked sources under src, src-tauri/src, src-tauri/android and the version and build configs) was unchanged from before the Mac build to after the Android build. Build cache pruning kept the latest five release directories, removing 0.4.11.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/releases/0.4.17/Happiest-macOS.zip`, `dist-mobile/releases/0.4.17/Happiest-Android-arm64.apk`, `dist-mobile/Happiest-Android-arm64.apk`, with `SHA256SUMS` and `SOURCE-SHA256` beside the archives. Screenshots of the Rooms view are in `dist-mobile/reviews/council-room-t11/`. Personal copy: `~/Library/Application Support/Happiest Local Builds/0.4.17/Happiest.app`, excluded from archives. No Git write performed by the development session.

## 0.4.16 — 2026-12-27

- A parent task in Room now only says why a task exists; it no longer holds up completion. Finishing a task checks only its blockers (`--blocked-by`, and subtasks created with `--blocks`), so an unrelated fix that was filed under the room goal by default no longer stops the goal from being accepted. When a finished task still has open subtasks, the command result lists them, and so does the user's acceptance card for the room goal or a gated workflow step. `task new --parent none` creates a standalone task, and `task set T-n --parent T-n|none` moves a task later: only its creator or assignee can move it, never under itself or its own subtasks, and only under T-1, the member's own task or a task of a member it assigns to along its routes. A status change and a move in one call are applied together or not at all. The collaboration notes and `--help` state that the default parent is T-1 and explain both options. The watchdog still treats a parent with open subtasks as waiting.
- Includes the unpackaged 0.4.15 Room fixes (Monitor no longer raises empty or statement cards or stops tasks with them, Monitor cards can be ignored, and the no-progress nudge waits for a real end of turn). The Room helper moves to revision 5 so groups that picked up the intermediate revision 4 also upgrade.
- Checks: `scripts/test-tied-room.py` 35/35. The two new tests (open subtasks do not block completion while a `--blocks` subtask still does and the cards list open subtasks; `--parent none`, moving with permissions, cycle prevention and all-or-nothing status plus move) failed before the fix, and removing each of eight guards on its own makes its test fail. The old test asserting that open children block the goal was rewritten to the new rule. All 12 `scripts/test-*.py` suites, `src-tauri/src/ssh/test_tied_exchange.py`, 86 Node tests, `npx tsc --noEmit`, `npm run build` (with `check:rules`), `cargo test --lib` 133 passed, isolated tmux `ssh::tests::room_` 4 passed and `agent_stages_to_the_pane` 1 passed, and `scripts/test-tied-room-ui.mjs` (zh dark, en light, phone sheet, per-group opening, Monitor card Ignore) passed.
- Packaged both platforms. Mac debug app version 0.4.16, identifier dev.happiest.prototype: ad-hoc signed, `codesign --verify --deep --strict` passed on the app and on the copy extracted from the ZIP; the separate personally signed copy from `npm run mac:local` verified. Universal ARM64 APK: versionName 0.4.16 / versionCode 4016, package dev.happiest.prototype, arm64-v8a, v2 signature verified with the retained signer SHA-256 4954f0d0c6ac38e815c89f7a60ad7d85038604fdacb6cbdf593d128e5092474b. The existing rust-objcopy/libLLVM warning leaves the Android library unstripped; the build and signature checks succeeded. Application source hash e0a83ee6195f7e00620cec8d226aeb231447ef17a2fabcf4c8e312e60181fa90 was unchanged from before the Mac build to after the Android build. The build cache pruning kept the latest five release directories, removing 0.4.10.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/releases/0.4.16/Happiest-macOS.zip`, `dist-mobile/releases/0.4.16/Happiest-Android-arm64.apk`, `dist-mobile/Happiest-Android-arm64.apk`, with `SHA256SUMS` and `SOURCE-SHA256` beside the archives. Personal copy: `~/Library/Application Support/Happiest Local Builds/0.4.16/Happiest.app`, excluded from archives. No Git write performed by the development session.

## 0.4.15 — 2026-12-27

- Room no longer stops a member because Monitor guessed a question. Monitor now turns a line from a member's reply into a card only when it is a real question with content: it must end in a question mark (or 吗/呢), have balanced quotes and brackets and not be cut off. Empty or very short lines, lead-ins ending in a colon such as "请确认一下你的意图：", statements, list items, truncated lines and CLI prompts or option menus such as "Do you want to proceed?", "(y/n)" or "❯ 1. Yes" get no card, only a note to the member that does not wake them. A reply in which the member already raised a card with ask gets no extra card, even when that card was created well before the reply ended. A Monitor card no longer moves the task into review or shows the member as waiting on the user; its note tells the member to keep working until the answer arrives. Monitor cards in "Your decisions" and Needs me have an Ignore button. Ignoring records the card as ignored; a task that an earlier Monitor card had put in review returns to in progress and its member is woken, otherwise the member only gets a note. Members' own cards still need an answer.
- Room no longer sends "no progress, continuing" while a member is still working. A woken turn now ends on a Stop (the completion token changed) followed by at least two idle observations over 10 seconds, or, without a Stop, on three idle observations over 30 seconds after the member was seen working; a single idle sample between tool calls or while thinking no longer counts. Before the nudge is sent the room waits 15 seconds and checks for progress again, and a queued nudge is withdrawn without counting once the member makes progress after it. Members with nothing they can move on their own (all tasks finished, or only blocked on unfinished tasks, in review with a pending card or an open review task) are not nudged. The limit stays at two nudges before the member is flagged.
- The Room helper moves to revision 4; existing groups pick up both fixes on their next read.
- Checks: `scripts/test-tied-room.py` 33/33 (new or rewritten: content check for questions including statements, list items and truncation; no card for empty questions; no card for a turn that already used ask; a Monitor card keeps the task in progress; Ignore; short idle between tool calls does not nudge; real no-progress nudges twice then flags; progress recheck before the nudge and withdrawal of a queued nudge; finished and waiting members are left alone). The new tests failed before the fix (6 failures), and each guard removed on its own makes its test fail. All 12 `scripts/test-*.py` suites, 86 Node tests, `npx tsc --noEmit`, `npm run build` (with `check:rules`), `cargo test --lib` 133 passed, isolated tmux `ssh::tests::room_` 4 passed and `agent_stages_to_the_pane` 1 passed, `scripts/test-tied-room-ui.mjs` (zh dark, en light, phone sheet, per-group opening, Monitor card hint and Ignore) and `scripts/test-space-workspaces.mjs` passed. The ignored paired preview test `lan::host::room_preview_tests::paired_room_preview_checks_registration_and_origin` needs HOME under /tmp and was not run.
- Not packaged and not committed, as the Room tasks asked. Version bumped to 0.4.15 in package.json, package-lock.json, src-tauri/Cargo.toml, src-tauri/Cargo.lock and src-tauri/tauri.conf.json.

## 0.4.14 — 2026-12-27

- Room deliverables now reuse the same FilePreviewPanel as file browsing, with the shared title, refresh, download, external-open and close controls. Address copy and source details remain available. Existing file editing stays in the shared component and follows its existing permissions.
- Download and external-open actions revalidate the registered Room/task/path on the correct machine. Phone/Mac relay uses the same origin checks and streams bounded chunks, so downloads can exceed the 24 MiB preview limit. Saving reuses the native chooser and atomic filesystem writer; cancel does not report success. Incomplete or incorrectly sized streams fail before replacing an existing filesystem destination.
- Android supports chooser content URIs, stages the incoming data before writing the selected document, and shares only the cached external file through FileProvider read permission. Export actions use a single-flight guard, suppress stale replies, and hold a busy preview open when Android disables its focused Back button.
- Passed rules/TypeScript/frontend build, 72 real-App checks, 16 layout cases and original Room retention flows, 22 full workspace groups with 106 screenshots, 86 Node tests and 133 default Rust tests. An isolated paired native test verifies registration/origin rejection and a download larger than the preview cap. In an isolated source copy, removing frame-size validation makes the real save-entry test fail; the production stream tests pass. Native picker/application and real Android provider interaction remain device-validation boundaries.
- Rebuilt both platforms after correcting the first Android compilation's error-conversion mismatch. Verified ad-hoc Mac app and extracted ZIP, separate personally signed copy, and ARM64 APK versionName 0.4.14 / versionCode 4014, package dev.happiest.prototype, original v2 signer SHA-256 4954f0d0c6ac38e815c89f7a60ad7d85038604fdacb6cbdf593d128e5092474b. Final source hash 8307692035a85bec772dce07877c8a937170bf8b631bcbc84e78523a83bc6f6b is unchanged across the final builds. The existing Android rust-objcopy/libLLVM warning leaves the library unstripped; packaging and signature checks succeeded.
- Artifacts: `dist-mobile/releases/0.4.14/Happiest.app`, `dist-mobile/releases/0.4.14/Happiest-macOS.zip`, `dist-mobile/releases/0.4.14/Happiest-Android-arm64.apk`, `dist-mobile/Happiest-Android-arm64.apk`, `SHA256SUMS` and `SOURCE-SHA256`. Personal copy: `~/Library/Application Support/Happiest Local Builds/0.4.14/Happiest.app`, excluded from archives. Local packages are verified; Room card A-14 authorises Git Sync to add this batch to PR #34, update its description and keep it open for review and merge. No Git write performed by the development session.

## 0.4.13 — 2026-12-27

- Room tasks and whiteboard notes now show registered deliverables as file-name rows with their source address, copy action and read-only preview. PDF, Markdown, images and text use the existing renderers; HTML is displayed as source. HTTP(S) links open only after an explicit click. Invalid or unavailable addresses keep their original text with failure/retry feedback. Closed Rooms and groups reached only through the Mac relay remain readable without connecting or writing to a CLI.
- Complete task headers and details, plus cursor-based whiteboard pages, keep deliverables reachable when the 96 KiB summary drops finished tasks or shortens artifact lists. Room helper revision 3 validates the Room round and registered address again before reading. More than 20 distinct task artifacts is refused explicitly rather than removing older entries. Existing Room files are retained during the revision 2→3 upgrade.
- Preview reads bind to the group's own machine. The Mac checks the synchronized group anchor and machine for phone/relay requests before validating the registered file on that same machine. Unknown protocols, control characters, unregistered paths and out-of-root symlinks are refused. Preview contents cannot execute scripts or load unregistered Markdown assets. Group, Space, session and Room-round changes cannot reuse the previous reader's response.
- Fixed long artifact, acceptance and status text expanding Room's implicit grid columns. The old real-component fixture measured a 4993 px thread with 4592 px of horizontal overflow; after the fix, 16 viewport/language/theme combinations fit. Original per-group opening intent, draft DOM, tabs, widths, overlap and new-round tests pass.
- Passed rules/TypeScript/frontend builds, 86 Node tests, 26 Room Python tests, 131 default Rust tests, isolated paired Room preview and paired-phone integrations, and 44 real-App checks (including a late same-id task reply after a new Room round), with independent re-runs. The complete workspace suite passed 22 groups with 106 screenshots on unchanged source. Root's native red/green proof disables only the origin guard in an isolated source copy: a forged anchor is then wrongly read and the real-entry test fails; the production guard passes. Physical remote/Android and accessibility boundaries are recorded in the reports.
- Rebuilt and verified the ad-hoc Mac app and extracted ZIP, plus the separate personally signed local copy. Universal ARM64 APK: versionName 0.4.13 / versionCode 4013, package dev.happiest.prototype, retained v2 signer SHA-256 4954f0d0c6ac38e815c89f7a60ad7d85038604fdacb6cbdf593d128e5092474b. Application source hash b8d20275468069a74d20a736fa9eeccec069ef27fd3d77c20952c752a64d6927 stayed unchanged through both builds. The existing Android rust-objcopy/libLLVM warning leaves the library unstripped; build and signature verification succeeded.
- Artifacts: `dist-mobile/releases/0.4.13/Happiest.app`, `dist-mobile/releases/0.4.13/Happiest-macOS.zip`, `dist-mobile/releases/0.4.13/Happiest-Android-arm64.apk`, `dist-mobile/Happiest-Android-arm64.apk`, with `SHA256SUMS` and `SOURCE-SHA256`. Personal copy: `~/Library/Application Support/Happiest Local Builds/0.4.13/Happiest.app`, excluded from archives. Local packages are verified; Room card A-13 authorises Git Sync to add this batch to PR #34, keeping it open for review and merge. No Git write performed by the development session.

## 0.4.12 — 2026-12-27

- Restored neutral dark/light backgrounds for the terminal, workspace header, split titles, docked details, Room and Overleaf file tree. Space colours remain on the sidebar, frame and accents. An independently selected terminal theme keeps its own palette. The product diff from 0.4.11 contains four CSS files; terminal connection, input, scrolling and fitting code are unchanged. The unified UI specification now records this surface rule in §12.
- Passed rules, TypeScript and frontend builds. The original surface checks failed 40 cases before the fix and passed all 50 after it; the expanded real-frontend audit passed 74/74 across 12 Space colours, both app themes, same/opposite terminal themes, docked panels, focus/fullscreen, phone and HD. Forty-eight full-PNG sample groups passed. An independent reviewer sampled screenshots and reran all 74 checks against the same frozen source. Device/native-compositor boundaries are recorded in the implementation and review reports.
- The full workspace rerun passed all 22 groups with 106 screenshots. Its first run timed out at the read-only mirror-size predicate; a complete rerun on unchanged source passed. Both logs are retained in the 0.4.12 surface report.
- Rebuilt the Mac debug app, verified its ad-hoc signature and the extracted ZIP, and verified the separate personally signed local copy. Built the universal Android ARM64 APK and verified versionName 0.4.12 / versionCode 4012, package dev.happiest.prototype and retained v2 signer (SHA-256 4954f0d0c6ac38e815c89f7a60ad7d85038604fdacb6cbdf593d128e5092474b). The existing rust-objcopy/libLLVM warning leaves the Android library unstripped; the APK build and verification succeeded. Application source hash 07eb696fc36c2b6724b53aec0982fcc9731cc154d556e31bee43b66a760abd71 stayed unchanged through both builds.
- Artifacts: `dist-mobile/releases/0.4.12/Happiest.app`, `dist-mobile/releases/0.4.12/Happiest-macOS.zip`, `dist-mobile/releases/0.4.12/Happiest-Android-arm64.apk`, `dist-mobile/Happiest-Android-arm64.apk`, with `SHA256SUMS` and `SOURCE-SHA256` beside the archives. Personal copy: `~/Library/Application Support/Happiest Local Builds/0.4.12/Happiest.app`, excluded from archives. Room decision A-10 authorised Git Sync to add this batch to PR #34, which still awaits the user's review and merge; see `docs/ui-design/pr-result-0.4.12.md` for the commit and remote result. No Git write performed by the development session.

## 0.4.11 — 2026-12-27

- Fixed Tied member approval losing the initial task after a member was created. The request now reserves creation, records the approved text and unique member under the group lock, and stays visible until a positive terminal acknowledgement. Refusals retry only the original member; unknown replies retain a receipt and offer checking/copying without automatic resend. Synchronous clicks and concurrent windows cannot create a second member from the same request.
- Saved confirmed worktree paths for retries and prevented takeover of unknown worktree creation. Failed launches keep a recovery card; an explicit replacement checks the old tmux terminal is absent before creating another member. A lost creation reply is resolved through the bound request rather than assuming nothing happened. Payload length includes the sender header, preserves Chinese paths verbatim, and is checked before creation. Copy feedback remains separate from Filled; Enter stays with the user.
- Bumped Tied helpers to 20 and Room helper revision to 2 so existing groups install the Room lease-recovery implementation. The Room JSON schema is unchanged; the upgrade regression preserves task/decision bytes, queued events and Room id.
- Passed frontend/rules/TypeScript build, 86 Node tests, 131 default Rust tests, 65 real-frontend interaction checks (including 24 spawn/recovery cases), the original full workspace suite (22 groups, 106 screenshots), 18 spawn/join/bridge Python tests and 24 Room Python tests. Isolated native tmux checks passed for manual guarded paste and replacement refusal while the old terminal still exists. Removing that native preflight in an isolated source copy made the real-entry replacement test fail; the working tree and packages kept the guard.
- Verified ad-hoc Mac app and extracted ZIP, separate personally signed local copy, and universal ARM64 APK: version 0.4.11 (4011), package dev.happiest.prototype, v2 signer unchanged (SHA-256 4954f0d0c6ac38e815c89f7a60ad7d85038604fdacb6cbdf593d128e5092474b). Final application source hash e01ca28a… stayed unchanged through both builds. SHA256SUMS and SOURCE-SHA256 are in the release directory. Native physical-device/IME/WebView boundaries remain in the implementation and independent review reports.
- Artifacts: `dist-mobile/releases/0.4.11/Happiest.app`, `dist-mobile/releases/0.4.11/Happiest-macOS.zip`, `dist-mobile/releases/0.4.11/Happiest-Android-arm64.apk` and `dist-mobile/Happiest-Android-arm64.apk`. Personal copy: `~/Library/Application Support/Happiest Local Builds/0.4.11/Happiest.app` (excluded from archives). 0.4.10 is PR #34; this 0.4.11 batch has not been committed or pushed by the development session.


## 0.4.10 — 2026-12-27

- Implemented the unified UI specification accepted in A-6, using the existing React/CSS theme. Public controls now protect IME Enter and target identity, keep popover menus anchored during scroll, use a stable settings frame and navigation, and return from same-layer machine details to their source. Tied admission controls, Overleaf account loading/error states and bilingual system labels follow the common language. Twelve Space colours in both themes meet the measured ordinary-text contrast threshold (minimum 4.55).
- Room panels retain per-group opening intent, width, tabs, draft DOM and chart preference. Explicit hide stays hidden; unrelated sessions only hide the panel temporarily. New Room rounds reset only their own content. Short phone sheets share the dialog header height and fold chart/composer so the task body remains usable. Radio segments support arrows/Home/End and ignore IME composition.
- Wakes distinguish queued from staged, expose busy inputs, time out ambiguous delivery and preserve uncertain events without automatic replay. AGY 1.6.4's verified passive Gemini Helium announcement can receive one guarded Escape per pane/notice fingerprint, with a separate later composer validation before delivery. Unknown notices, confirmation prompts, drafts and recent user input are left alone.
- Fixed an Android terminal fitting feedback loop found during final integration: repeated fits now use FitAddon's renderer cell metrics instead of dividing an old painted grid width by a newly changed column count. Dedicated real-xterm red/green tests cover synchronous bursts, phone/HD sizes and fonts, read-only scaling and original-size restoration.
- Checks: rules/TypeScript/frontend build, 85 Node tests, 131 default Rust tests, 23 Room Python tests, four isolated Room PTY integrations, headless Room bilingual/theme/phone/retained-state tests, Space shortcuts and docked/standalone design delivery. Red/green proofs cover layout return, IME/scroll controls, expired leases, exact announcement dismissal and a persistent announcement. Independent evidence and remaining physical-device/real-IME boundaries are in `docs/ui-design/implementation-*.md`.
- Fixed the confirmed session-rotation focus race: after positive handoff acknowledgement, the dialog close is committed before restoring focus. The original pane and attachment are captured; later input, a changed target/connection, another modal or popover and background focus cancel the automatic focus handoff. Failure drafts, one-time creation and leaving Enter to the user are preserved. Deterministic real-workbench red/green tests cover early-frame ordering and four interruption cases.
- Final full `test-space-workspaces.mjs` rerun after T-16 exited 0, including desktop/phone/HD, Android grid fitting and mirror modes, Space retention, Overleaf drafts/undo/search, PDF notes, proposal delivery and Very Happy. The first post-fit run timed out waiting for the Paper terminal focus at line 961; tracing confirmed the separate close/focus race, fixed in T-16. Dedicated real-xterm fitting tests pass 14/14 and independently recheck the deterministic sizing fix.
- Verified the final Mac app and extracted ZIP with an ad-hoc signature, and the separate personally signed local copy. The universal ARM64 APK verifies with v2, versionName 0.4.10 / versionCode 4010, package dev.happiest.prototype, signer SHA-256 4954f0d0c6ac38e815c89f7a60ad7d85038604fdacb6cbdf593d128e5092474b. Checksums are in the release directory. Source stayed unchanged during the final two builds. Android's existing rust-objcopy/libLLVM warning leaves the library unstripped; the build and APK signature checks succeeded.
- Artifacts: `dist-mobile/releases/0.4.10/Happiest.app`, `dist-mobile/releases/0.4.10/Happiest-macOS.zip`, `dist-mobile/releases/0.4.10/Happiest-Android-arm64.apk`, and `dist-mobile/Happiest-Android-arm64.apk`. The personally signed local copy is separate under `~/Library/Application Support/Happiest Local Builds/0.4.10/Happiest.app`. No commit, tag, push or GitHub release performed by this session.


Newest first. Dev agents add an entry for each packaged version; Git Sync publishes them to GitHub.

## 0.4.9 — 2026-12-26

- Directed collaboration in Tied settings has an "Ask Monitor to organize" button. Monitor drafts one-way routes from the members' duties, the goal, mainline progress, the current routes and recent task traffic. After about a minute a suggestion card lists each new route with its reason, strikes through routes it would remove, and suggests roles for members without one. The canvas previews the draft with new routes as green dashes and pauses route editing; the preview can be switched off. "Apply to canvas" writes the routes into the draft and fills empty roles only, and Save makes them take effect; "Dismiss" clears the draft. Drafts are validated on the group machine (known members, no self routes, deduplicated, no cycles, at most 64). The button needs Monitor enabled and saved, and the settings refresh every two seconds while Monitor works. Helpers move to board revision 20; existing groups upgrade on their next read.
- Redesigned the Room UI. Native dropdowns are replaced by member pickers with avatars, status dots, the member's current task and search for larger groups. The open form uses template cards, one row per role mapping, a task preview with avatars, collapsible charter and budget sections with steppers, a switch for workflow import and a sticky Open button. The composer has Task / Comment / Note segments, defaults to the lead, shows acceptance criteria on demand and sends with ⌘/Ctrl+Enter. Tasks show status icons and indent guides; threads are chat bubbles with centred system events and their own reply box, and the bottom composer hides while a thread is open. Activity is an avatar timeline, notes are cards, settings are grouped, and decision cards have type badges, a separate reason block and full-row options. The org chart can collapse to an avatar strip, remembered on the device.
- Horizontal swipes on the full Overview page no longer switch spaces. Space swipes start only from the session sidebar and Archive.
- Passed rules, TypeScript and the frontend build, 83 Node tests, 130 default Rust tests, 9 isolated tmux tests (Room wakes, agent staging, Codex attachment and scrolling) and 12 Python suites. A new bridge test drives the route draft with a stub model: it is refused while Monitor is off and while a draft is pending, it deduplicates routes and keeps reasons, it keeps roles only for members without one, it leaves routes.json unchanged, it never persists the draft into coordination.json, and it rejects cycles, self routes, unknown members and empty lists. The test failed when the cycle check was removed or the draft was persisted. The workspace suite now runs the whole flow in Tied settings (request, wait, preview, preview off, apply, save with existing roles kept) and failed without front-end deduplication. It also checks that native and wheel swipes on the full Overview page keep the space; that check failed before the fix. The Room panel suite (Chinese dark, English light, phone sheet) covers the avatar pickers, ⌘/Ctrl+Enter sending, acceptance criteria, template cards, the absence of native dropdowns, the collapsible avatar strip and the single composer in threads. Preview and shortcut flows passed. No live remote group, real Monitor model, physical Android device or real Claude/Codex CLI was used.
- Verified the ad-hoc Mac debug app and extracted ZIP, the personally signed local copy outside the repository, and the ARM64 APK: version 0.4.9 (4009), package dev.happiest.prototype, POST_NOTIFICATIONS, v2 signer unchanged.
- Artifacts are `dist-mobile/releases/0.4.9/Happiest.app`, `dist-mobile/releases/0.4.9/Happiest-macOS.zip`, `dist-mobile/releases/0.4.9/Happiest-Android-arm64.apk` and `dist-mobile/Happiest-Android-arm64.apk`. Not committed.

## 0.4.8 — 2026-12-26

- Room now lives in its Tied group. The active group's sidebar row and the terminal header each have a Room button with the number of decisions waiting. It opens a panel to the right of the terminal that follows the terminal: it hides for sessions outside the group and returns for members. Overview no longer has a separate Room page; its Room entries open the workspace with the lead's terminal and the panel.
- The panel is built around an org chart modelled on Paperclip's (MIT; mechanism only, no code copied). You sit on top as the board, with the pending count. Members hang under their senders, lead first, and four or more peers fold into two columns around a spine. Cards show the agent, role, status dot, current task and queued wakes. Running members pulse, routes that carried a task or message in the last two minutes flow toward the receiver, and routes outside the tree are light curves. Drag or scroll to pan; pinch or use the buttons to zoom; double-click to fit. Clicking a member switches the middle terminal to its session. Below the chart are alerts, your decisions, tasks, activity, whiteboard and settings, with a compact composer at the bottom. On a phone the panel opens as a full-screen sheet.
- In Room mode you no longer press Enter. Wake packets, including the answers to your decision cards, are submitted automatically, even into the terminal you are watching. Each answer or new task schedules a wake immediately. Happiest still skips a terminal with a draft, a busy CLI or a read-only takeover. With a client attached, it waits until you have not pressed a key for a full second, and if you press one between paste and Enter, the text stays filled for you. Other Tied deliveries, design notes and approvals still only fill.
- Passed rules, TypeScript and the frontend build, 83 Node tests (including org chart layout, spine packing, loop safety, fitting and card status order), 130 default Rust tests, 9 isolated tmux tests, and 12 Python suites. A new tmux test attaches a real client: a quiet terminal gets the wake submitted, a key just pressed blocks the paste, and a key during the paste leaves it unsent. Removing either guard made it fail. On tmux 3.8, a key or an attach updates `session_activity`, but pane output does not, and only whole seconds are recorded. The headless Room panel suite (Chinese dark, English light, phone sheet), the full workspace suite (Needs me to the panel, node switching the terminal, the sidebar and header buttons, hiding outside the group, the scheduler running right after an answer), preview and shortcut flows all passed. No live remote group, physical Android device or real Claude/Codex CLI received a wake.
- Verified the ad-hoc Mac debug app and extracted ZIP, the personally signed local copy outside the repository, and the ARM64 APK: version 0.4.8 (4008), package dev.happiest.prototype, POST_NOTIFICATIONS, v2 signer unchanged.
- Artifacts are `dist-mobile/releases/0.4.8/Happiest.app`, `dist-mobile/releases/0.4.8/Happiest-macOS.zip`, `dist-mobile/releases/0.4.8/Happiest-Android-arm64.apk` and `dist-mobile/Happiest-Android-arm64.apk`. Not committed.

## 0.4.7 — 2026-12-26

- Added Tied Room. A Tied group can open a Room where members coordinate through tasks along the existing directed routes, without approving each message. Tasks have a parent, one assignee and a checkout. Events for each member are merged into one wake packet. Members raise key decisions as one of six structured cards (confirm, choose, questions, checklist, verdicts, compare), and only the user resolves them. Wait guards, at most two automatic continuations, a back-and-forth limit of 6 and a budget keep the Room bounded. When the Room goes quiet, the watchdog checks it once per state; the Monitor model may only return ok, wait, reopen or ask. Mechanisms are borrowed from Paperclip (MIT), with credit in the helper and DESIGN.md; no code was copied.
- Scheduling runs only in Happiest on the Mac, and nothing resident is installed on the remote machine. One window holds the scheduler lease and writes to one terminal at a time. Wake packets are submitted only into an idle, empty, unwatched and writable composer. Attached terminals are only filled, read-only ones are refused, refusals back off, and a lost tmux reply is marked for checking. This is a deliberate exception to "leave Enter to the user", taken from the confirmed spec. Other Tied deliveries still only fill.
- Overview has a Room tab with a route map, task board and tree, feed, task threads, composer, decision cards, budget, charter, watchdog and whiteboard. Needs me shows cards inline. The open dialog offers paper-studio and software-team templates, role mapping, workflow import and a budget. Phones can view, answer and post through the Mac relay. Android posts a notification for each new card and asks once for notification permission on Android 13 and later. Large Rooms keep their summary under 96 KiB and fetch full card text when it is opened.
- Helpers move to version 19 with Room revision 1. Existing groups upgrade on their next read.
- Passed rules, TypeScript and the frontend build, 79 Node tests (including 8 for Room scheduling, templates and task trees), 130 default Rust tests, 8 isolated tmux tests (including a Room wake into an idle composer and a three-member Room run with fake agents), and 12 Python suites (22 Room tests covering routes, checkout, wake merging, wait guards, continuation limits, watchdog dedup and permissions, budget, back-and-forth limits, the card state machine and large summaries). Every guard named in the task was removed once, and its test failed. Headless desktop, phone, HD, Room, preview and shortcut flows passed; the workspace suite timed out twice in its Android grid-sizing check over 7 runs, a check that also failed once in 3 runs on unchanged 0.4.6. Tests used isolated HOME and TMUX_TMPDIR and delivered nothing to user sessions. No live remote group, physical Android or real Monitor model was used.
- Verified the ad-hoc Mac debug app and extracted ZIP, the personally signed local copy outside the repository, and the ARM64 APK: version 0.4.7 (4007), package dev.happiest.prototype, POST_NOTIFICATIONS, v2 signer matching 0.4.6.
- Artifacts are `dist-mobile/releases/0.4.7/Happiest.app`, `dist-mobile/releases/0.4.7/Happiest-macOS.zip`, `dist-mobile/releases/0.4.7/Happiest-Android-arm64.apk` and `dist-mobile/Happiest-Android-arm64.apk`. Not committed; no pull request.

## 0.4.6 — 2026-12-26 (synced)

- Built from 0.4.5 with its original CLI input. Removed sidebar blur and Hindsight, matched workbench surfaces, centered the dock divider and reserved file-link activation for Happiest preview. Existing memory data stays on disk.
- Tied approvals can relay selected project files to another machine through Happiest. Dia 1.7.1 supports local HTML with file access enabled. Both design views use compact comparison controls.
- Android fits the writable grid and scales read-only mirrors with an actual-size option. Automatic corners follow the bottom edge in portrait and the right edge in landscape.
- Passed rules, TypeScript, 71 Node tests, 128 default Rust tests, two isolated tmux integrations, Python Tied and Dia tests, and headless desktop, phone, HD, local HTML and preview flows. One mixed-version tmux test was skipped because it requires two tmux installations. No physical Android or live cross-machine acceptance test.
- Verified ad-hoc Mac app and extracted ZIP, ARM64 APK version 0.4.6 (4006), package dev.happiest.prototype and v2 signer matching 0.4.5. This build replaces the same-version input experiment and may require manual installation.
- Artifacts are `dist-mobile/releases/0.4.6/Happiest.app`, `dist-mobile/releases/0.4.6/Happiest-macOS.zip`, `dist-mobile/releases/0.4.6/Happiest-Android-arm64.apk` and `dist-mobile/Happiest-Android-arm64.apk`.
- Git Sync rebuilt on this Mac 2026-12-26. Frontend build and rules, 71 JavaScript tests, the Python Tied bridge, exchange and tmux client tests and 128 Rust library tests passed. Released `dist-mobile/releases/0.4.6/Happiest.app` (ad-hoc and personal signatures verified) and `dist-mobile/releases/0.4.6/Happiest-Android-arm64.apk` (versionCode 4006, ARM64, retained upgrade signer).

## 0.4.5 — 2026-12-26 (synced)

- Fixed standalone browser design delivery when a workbench contains child WebViews. Merge session choices across workbenches and route to the selected CLI owner. Keep annotation drafts when moving between windows and show native errors on failure.
- Tied approvals and manual sends to attached terminals share a bounded retry policy. Retry only explicit refusals. Stop on an attachment change, read-only state or uncertain acknowledgement. Preserve drafts and leave Enter to the user.
- Passed project rules, TypeScript, 78 Node tests, 130 default Rust tests and an additional isolated tmux PTY test. Checked capture privacy and headless preview workflows. Two hidden native windows exercised copy and send with a simulated workbench reply. No user CLI received test input. The full headless desktop, phone and HD suite passed on rerun after one timeout checking terminal focus following agent rotation.
- Verified the ad-hoc Mac debug app and its extracted ZIP with SDK 27.3. Verified the ARM64 APK, package dev.happiest.prototype, code 4005 and v2 signer matching 0.4.4.
- Local artifacts are `dist-mobile/releases/0.4.5/Happiest.app`, `dist-mobile/releases/0.4.5/Happiest-macOS.zip`, `dist-mobile/releases/0.4.5/Happiest-Android-arm64.apk` and `dist-mobile/Happiest-Android-arm64.apk`.
- Git Sync rebuilt on this Mac 2026-12-26. Frontend build and rules, 78 JavaScript tests, the Python Tied bridge, exchange and tmux client tests and 130 Rust library tests passed. Released `dist-mobile/releases/0.4.5/Happiest.app` (ad-hoc and personal signatures verified) and `dist-mobile/releases/0.4.5/Happiest-Android-arm64.apk` (versionCode 4005, ARM64, retained upgrade signer).

## 0.4.4 — 2026-12-25 (synced)

- Added a cross-project memory review in Overview. The sidebar count and the pending list use the same records. Confirm, edit or reject a suggestion on the dashboard and see the next one in place. Filter by space, project, source or text.
- Added batch review for selected memories, with an option to exclude conflicts and expired items. Check versions before writing and compare old and new rules before replacement. Updated the library controls, settings and phone layout.
- Passed project rules, TypeScript, 76 Node tests, 129 Rust tests (29 ignored), 13 Python tests, shortcuts and headless desktop, Android phone and HD workspace flows. Used local fixtures and a loopback HTTP test. No external Hindsight instance or physical phone was used.
- Verified the ad-hoc Mac debug app and extracted ZIP. Verified Android ARM64 package dev.happiest.prototype, code 4004, archive integrity and v2 signer matching 0.4.3.
- Files in `dist-mobile/releases/0.4.4/` include `Happiest.app`, `Happiest-macOS.zip`, `Happiest-Android-arm64.apk` and `preview.html`. The matching APK is also at `dist-mobile/Happiest-Android-arm64.apk`.
- Git Sync rebuilt on this Mac 2026-12-25. Frontend build and rules, 76 JavaScript tests, the Python Tied bridge, exchange and tmux client tests and 129 Rust library tests passed. Released `dist-mobile/releases/0.4.4/Happiest.app` (ad-hoc and personal signatures verified) and `dist-mobile/releases/0.4.4/Happiest-Android-arm64.apk` (versionCode 4004, ARM64, retained upgrade signer).

## 0.4.3 — 2026-12-25 (synced)

- Fixed manual Tied approvals in the inbox and Overview. On Mac, fill the verified tmux prompt before opening the recipient Space when possible. Keep the attached path for phone, read-only takeover and history browsing. Pause automatic fills for the message being reviewed in this window.
- Retry explicit paste refusals briefly under one approval, rechecking the live recipient and session creation time. Keep uncertain receipts for inspection and never replay an ambiguous write. CLI submission remains manual.
- Passed project checks, TypeScript, 74 Node tests, 129 Rust tests (29 ignored by default), 13 Python tests, shortcuts and headless Mac, Android phone and HD flows. Also passed the isolated tmux PTY test with simulated agent prompts. No live agent session or physical phone was used.
- Verified the ad-hoc signed Mac debug app and extracted ZIP. Verified Android ARM64 package dev.happiest.prototype, code 4003, archive integrity and v2 signer matching the previous local 0.4.1 APK.
- Artifacts include `dist-mobile/releases/0.4.3/Happiest.app`, `dist-mobile/releases/0.4.3/Happiest-macOS.zip`, `dist-mobile/releases/0.4.3/Happiest-Android-arm64.apk` and `dist-mobile/Happiest-Android-arm64.apk`.

## 0.4.2 — 2026-12-25 (synced)

- Very Happy now distinguishes a network access restriction from an account sign-in error. Verify access under Settings → Plugins → Very Happy on an authorized network, or enter a pass issued for this device. The plugin keeps the network grant with local credentials and uses it for pairing, sign-in, machine and session lists, and terminal reconnects.
- Copy the public approval link to use another signed-in browser profile. Happiest does not read browser cookie stores.
- Passed rules, frontend build, 72 Node tests and 129 Rust tests (29 ignored by default). Also passed the isolated paired-phone integration and the read-only network diagnostic. The live service returned the network restriction. Successful access, credential rotation, revocation, redirects and WebSocket reconnects were tested with fixtures, without signing in to a real account.
- Passed the headless Mac, phone and HD workbench suite. The HD return-to-terminal assertion reads visible xterm buffer rows so it also works with WebGL.
- Verified the ad-hoc Mac app, extracted ZIP and separate personal build. Verified the universal Android ARM64 APK, package dev.happiest.prototype, version code 4002, archive integrity and matching v2 signer from 0.4.1.
- Artifacts include `dist-mobile/releases/0.4.2/Happiest.app`, `dist-mobile/releases/0.4.2/Happiest-macOS.zip` and `dist-mobile/releases/0.4.2/Happiest-Android-arm64.apk`. The APK also lives at `dist-mobile/Happiest-Android-arm64.apk`.

## 0.4.1 — 2026-12-25 (synced)

- Added optional local memory and Hindsight v1 sync on Mac and Android. Personal preferences, project decisions, Tied group rules and Agent experience have separate scopes. Link projects and directories explicitly to share across machines.
- Added recent decisions, memory search, source and usage history, review, pinning, expiry, conflict replacement, cross-project recommendations and member transfers. Monitor evidence, design verdicts and Autopilot findings can be reviewed before use.
- Added selectable reference material for new sessions, rotations, Monitor proposals, workflow steps and script authoring. Local results are available while remote retrieval runs. Pending writes survive disconnection.
- Passed rules, TypeScript, 70 Node tests, 125 Rust tests (28 ignored), 13 Python integration tests, shortcuts and headless desktop, phone and HD flows. Checked HTTP on loopback, simulated two clients and used fixture model output. No live Hindsight service, external model or physical phone was used.
- Verified ad-hoc signatures for the Mac debug app and extracted ZIP. Verified Android ARM64 package dev.happiest.prototype, version code 4001, archive integrity and matching v2 signer from 0.4.0.
- Files are `dist-mobile/releases/0.4.1/Happiest.app`, `dist-mobile/releases/0.4.1/Happiest-macOS.zip`, `dist-mobile/releases/0.4.1/preview.html` and `dist-mobile/Happiest-Android-arm64.apk`.
- Git Sync rebuilt on this Mac 2026-12-25. Frontend build and rules, 70 JavaScript tests, the Python Tied bridge, exchange and tmux client tests and 125 Rust library tests passed. Released `dist-mobile/releases/0.4.1/Happiest.app` (ad-hoc and personal signatures verified) and `dist-mobile/releases/0.4.1/Happiest-Android-arm64.apk` (versionCode 4001, ARM64, retained upgrade signer).

## 0.4.0 — 2026-12-25 (synced)

- Added a Tied group board and list, decision actions, reminders and shared project notes. Request an editable workflow from Monitor, choose a lead or sequence, then advance, verify or return a step. Guided groups limit automatic fills to the current assignee and pause at review gates.
- Added quota and load suggestions, a local delivery log and an idle queue with guarded terminal input. Added item-level design review for web, Dia and Overleaf with selective rework.
- Added Mac Autopilot with user-reviewed Python snapshots, manual or conditional scheduled checks, result history and automatic pause after repeated failures. Scripts run as the local user and require explicit approval.
- Passed rules, TypeScript, 62 Node tests, 123 Rust tests (28 ignored), 12 Python integration tests, shortcut and headless Mac, Android phone and HD workspace flows. Used simulated model output and browser fixtures. No live model or physical phone was used.
- Verified the macOS debug app and extracted ZIP with ad-hoc signatures. Verified the ARM64 APK (dev.happiest.prototype, code 4000), archive integrity and matching v2 signer from 0.3.21.
- Files are `dist-mobile/releases/0.4.0/Happiest.app`, `dist-mobile/releases/0.4.0/Happiest-macOS.zip`, `dist-mobile/releases/0.4.0/preview.html` and `dist-mobile/Happiest-Android-arm64.apk`.

## 0.3.21 — 2026-12-25 (synced)

- Android now offers automatic terminal corners and a custom 0–36 dp slider with live preview. Manual corners also apply to HD file overlays and retain their physical size across HD zoom levels.
- Added Android session density settings. Comfortable Tied member rows use 44 px. Compact mode reduces inactive groups to 36 px per member, preserves status summaries for the active group and places machine information alongside ordinary session titles.
- Passed repository rules, TypeScript, 55 Node tests, shortcut tests and headless phone and HD regression checks. Verified the slider, compact selection and cold restart persistence on an Android 15 ARM64 emulator. Session layouts were checked with fixture data. No physical device was used.
- Verified the SDK 27.3 macOS debug app and extracted ZIP with ad-hoc signatures. No personal signing identity was configured. Verified the ARM64 APK (dev.happiest.prototype, code 3021), ZIP integrity and the same v2 signer as 0.3.20.
- Files are `dist-mobile/releases/0.3.21/Happiest.app`, `dist-mobile/releases/0.3.21/Happiest-macOS.zip`, `dist-mobile/releases/0.3.21/preview.html` and `dist-mobile/Happiest-Android-arm64.apk`.

## 0.3.20 — 2026-12-24 (synced)

- Adjusted Android terminal and HD overlay corners for native insets, panel margins and zoom. Mobile Todos now opens in Overview. The desktop island remains available.
- Added background workspace and shared Todos sync for paired Android devices. The resident process checks on backgrounding and network recovery. A persisted network job can run after process reclamation. Disable it in LAN Sync settings. Android may defer execution.
- Passed repository rules, TypeScript, 55 Node tests, 122 Rust tests (28 ignored), headless workspace, shortcut and desktop Todos checks. Tested the paired protocol with a local Rust host and used a TLS fixture on an Android 15 ARM64 emulator for Home, network recovery, a forced scheduler run with the app process gone, offline restore, disabling and unpairing. No physical device was used.
- Verified the ad-hoc signed SDK 27.3 macOS debug app and its extracted ZIP. No personal signing identity was configured. Verified the ARM64 APK (dev.happiest.prototype, code 3020), ZIP integrity, JNI export and matching v2 signing certificate with 0.3.19.
- Files are `dist-mobile/releases/0.3.20/Happiest.app`, `dist-mobile/releases/0.3.20/Happiest-macOS.zip`, `dist-mobile/releases/0.3.20/preview.html` and `dist-mobile/Happiest-Android-arm64.apk`.
- Git Sync rebuilt on this Mac 2026-12-25. Frontend build and rules, 55 JavaScript tests, the Python Tied bridge, exchange and tmux client tests and 122 Rust library tests passed. The headless workspace check times out on this Mac for both 0.3.19 and 0.3.20 (environmental). Released `dist-mobile/releases/0.3.20/Happiest.app` (ad-hoc and personal signatures verified) and `dist-mobile/releases/0.3.20/Happiest-Android-arm64.apk` (versionCode 3020, ARM64, retained upgrade signer).

## 0.3.19 — 2026-12-24 (synced)

- Adapted the Android terminal and HD file overlay to device corner radii. The status bar follows the workspace background and Space tint, with contrasting system icons.
- Android now uses Gemini for Antigravity's five-hour and weekly summaries. Missing or expired Gemini readings remain unknown. Other groups are available in details.
- Passed repository rules, TypeScript, 55 Node tests and headless workspace, shortcut and Overleaf search checks. Tested quotas with fixture data. Installed the APK on an Android 15 ARM64 emulator, checked rounded and fallback layouts, and verified matching status bar and workspace pixels in light and dark themes. No physical device was used.
- Verified the ad-hoc signed macOS debug app built with SDK 27.3 and its extracted ZIP. No personal signing identity was configured. Verified the ARM64 debug APK (dev.happiest.prototype, code 3019), ZIP integrity and the same v2 signing certificate as 0.3.18.
- Files are `dist-mobile/releases/0.3.19/Happiest.app`, `dist-mobile/releases/0.3.19/Happiest-macOS.zip`, `dist-mobile/releases/0.3.19/preview.html` and `dist-mobile/Happiest-Android-arm64.apk`.
- Git Sync rebuilt on this Mac 2026-12-24. Frontend build and rules, 55 JavaScript tests, the Python Tied bridge, exchange and tmux client tests and 122 Rust library tests passed. Released `dist-mobile/releases/0.3.19/Happiest.app` (ad-hoc and personal signatures verified) and `dist-mobile/releases/0.3.19/Happiest-Android-arm64.apk` (versionCode 3019, ARM64, retained upgrade signer).

## 0.3.18 — 2026-12-22 (synced)

- Fixed the Android HD inspector so files and previews cover the terminal while preserving sidebar width, terminal geometry and the active connection. The layout follows viewport width through rotations and split-screen changes.
- The header arrow and Android Back now return directly from a session file preview to the terminal on HD. A folder button returns to the list. Hidden inspectors in other Spaces no longer consume Back. Phone navigation remains layered.
- Passed repository rules, TypeScript, 55 Node tests and headless workspace, shortcut and Overleaf search flows. Checked the HD overlay at 1160, 820, 640 and 510 px, live output during preview, both return controls, retained Spaces and phone navigation with simulated devices and data. No physical tablet was used.
- Verified the ad-hoc signed macOS debug app built with SDK 27.3 and its extracted ZIP. No personal signing identity was configured. Verified the ARM64 debug APK (dev.happiest.prototype, code 3018), ZIP integrity and the same v2 signing certificate as 0.3.17.
- Files are `dist-mobile/releases/0.3.18/Happiest.app`, `dist-mobile/releases/0.3.18/Happiest-macOS.zip`, `dist-mobile/releases/0.3.18/preview.html` and `dist-mobile/Happiest-Android-arm64.apk`.

## 0.3.17 — 2026-12-22 (synced)

- Added per-task ignore controls to project cards and Open tasks. Dismissals persist on this device, update dashboard and brief counts, and can be undone for five seconds or restored later under Ignored. The original monitor records, approvals and Todos plans stay intact.
- Added global Agent limits and connected machines above the day plan. Each quota window shows the lowest known online reading, with machine details and reset times on expansion. The phone layout includes a resource shortcut and returns to the list when switching tabs.
- Passed TypeScript, repository rules, 55 Node tests, headless workspace, shortcut and Overleaf search checks. Tested multi-machine limits, offline handling, task persistence, undo and restore on seeded desktop and phone layouts. No live devices were used. This update changed no Rust behavior.
- Verified the ad-hoc signed macOS debug app built with SDK 27.3 and its extracted archive. No personal signing identity was configured. Verified the ARM64 debug APK (dev.happiest.prototype, code 3017), ZIP integrity and the same v2 signing certificate as 0.3.16.
- Files are `dist-mobile/releases/0.3.17/Happiest.app`, `dist-mobile/releases/0.3.17/Happiest-macOS.zip`, `dist-mobile/releases/0.3.17/preview.html` and `dist-mobile/Happiest-Android-arm64.apk`.
- Git Sync rebuilt on this Mac 2026-12-22. Frontend build and rules, 55 JavaScript tests, the Python Tied bridge, exchange and tmux client tests and 122 Rust library tests passed. Released `dist-mobile/releases/0.3.17/Happiest.app` (ad-hoc and personal signatures verified) and `dist-mobile/releases/0.3.17/Happiest-Android-arm64.apk` (versionCode 3017, ARM64, retained upgrade signer).

## 0.3.16 — 2026-12-21 (synced)

- Replaced the Overview split-window glyph with a custom three-bar and sparkle icon. Added dashboard focus mode, four interactive counters, project time distribution, hourly completions, an open-task queue and responsive project cards.
- Kept the live Tied feeds and added manual refresh for connected sessions and monitor snapshots. Desktop users can opt into a scoped Sol or Haiku brief with a suggested next step, on demand or automatically on changed inputs at five-minute intervals. Suggestions go into editable Todos drafts.
- Passed TypeScript, repository rules, 54 Node tests, 122 Rust tests (28 ignored), headless workspace, shortcut and Overleaf search flows. Verified UI with sample projects on desktop and phone. In an isolated PTY, GPT-6.2 Sol returned structured JSON on synthetic data. Claude's OAuth session expired, so Haiku inference was not verified. Checked fallback with simulated failures.
- Verified the SDK 27.3 macOS debug app and extracted ZIP with ad-hoc signing. No personal signing identity was configured. Verified the ARM64 debug APK (dev.happiest.prototype, code 3016), ZIP integrity and the same v2 signing certificate as 0.3.15.
- Files are `dist-mobile/releases/0.3.16/Happiest.app`, `dist-mobile/releases/0.3.16/Happiest-macOS.zip`, `dist-mobile/releases/0.3.16/preview.html` and `dist-mobile/Happiest-Android-arm64.apk`.

## 0.3.15 — 2026-12-21 (synced)

- Added a window-local Overview at the left edge of the Space strip. The sidebar switches between cross-space views, filters and Tied project shortcuts. The dashboard brings together requests, monitor summaries, member activity and completions from the last 24 hours. Existing numbered shortcuts and retained terminal connections continue to work.
- Added a day timeline and Todos Agent composer with editable drafts, explicit sending, error recovery and shared plan updates on paired phones. Narrow layouts use a calendar shortcut to reach the agenda. The dashboard reuses existing feeds and does not start new monitor or model jobs.
- Passed TypeScript, repository rules, 51 Node tests and headless workspace, shortcut and Overleaf search tests. Checked light and dark layouts, Space swipe boundaries, cross-space terminal reuse, mobile layouts, writer failure and retry, shared plan updates and exact agenda links with seeded data. No live Agent or device pairing was used.
- Verified the ad-hoc signed macOS debug app built with SDK 27.3 and its extracted archive. No personal signing identity was configured. Verified the ARM64 debug APK (dev.happiest.prototype, code 3015), ZIP integrity and the same v2 signing certificate as 0.3.14. Gradle logged local connection handshake warnings and completed successfully.
- Files are `dist-mobile/releases/0.3.15/Happiest.app`, `dist-mobile/releases/0.3.15/Happiest-macOS.zip`, `dist-mobile/releases/0.3.15/preview.html` and `dist-mobile/Happiest-Android-arm64.apk`.

## 0.3.14 — 2026-12-21 (synced)

- Added Design mode to the compiled Overleaf PDF in local Mac sessions. Select text or mark a layout region, optionally include the cropped area, and save or send notes together. The Agent receives page references, quotes and available SyncTeX hints. Staging leaves Enter and approval to the user.
- Kept drafts per session and project in memory. Recompilation keeps old notes in the list without placing them on the new PDF. Long or illustrated requests use the local design folder.
- Decoupled pending Agent proposals from remote file tree refreshes. The local queue remains available during network failures and defers approval dialogs until the window regains focus and the draft closes.
- Passed TypeScript, repository rules, 48 Node tests, 120 Rust tests (28 ignored) and a separate isolated tmux Agent CLI test. Headless workspace, shortcut and Overleaf search flows passed. Checked PDF selection, zoom, attachments, retry, recompile and approval with simulated data in light, dark and narrow views. No live Overleaf account was used.
- Verified the SDK 27.3 macOS debug app and extracted archive with ad-hoc signing. No personal signing identity was configured. Verified the ARM64 debug APK (dev.happiest.prototype, code 3014), ZIP integrity and the same v2 signing certificate as 0.3.13. Gradle logged local connection handshake warnings and completed the build.
- Files are `dist-mobile/releases/0.3.14/Happiest.app`, `dist-mobile/releases/0.3.14/Happiest-macOS.zip`, `dist-mobile/releases/0.3.14/preview.html` and `dist-mobile/Happiest-Android-arm64.apk`.

## 0.3.13 — 2026-12-20 (synced)

- Returned Android phones to the React workbench in the Tauri WebView. Phones and tablets share the Mac Space switcher, quota bars, search, and session rows with larger touch targets. First launch offers Very Happy, direct SSH and QR pairing.
- Adjusted the WebView for system bars, cutouts and the keyboard. Terminal details, settings and exit are grouped in the terminal menu. The keyboard row and current input remain visible while typing.
- Checked Android 15 ARM64 in a headless emulator with simulated sessions and terminal data. Verified startup, theme changes and the Very Happy form with the distribution APK. Passed phone and HD account flows with fixtures, workspace and shortcut tests, TypeScript, rules, 45 Node tests and 120 Rust tests (28 ignored).
- Verified the ARM64 debug APK (dev.happiest.prototype, code 3013), ZIP integrity and the same v2 signing certificate as 0.3.12. Verified the SDK 27.3 macOS debug app with ad-hoc signing and checked the unpacked archive. No personal signing identity was configured.
- Files are `dist-mobile/Happiest-Android-arm64.apk`, `dist-mobile/releases/0.3.13/Happiest.app`, `dist-mobile/releases/0.3.13/Happiest-macOS.zip` and `dist-mobile/releases/0.3.13/preview.html`.

## 0.3.12 — 2026-12-20 (synced)

- Made running Space and session indicators brighter on desktop. Shortened the quota bars and kept available weekly readings visible. Hover opens cached agent details without shifting the bars. Click to pin, then press Escape to dismiss.
- Reduced ordinary two-line session spacing from about 54 to 41 pt, retaining machine names and tags. A thin divider appears below the toolbar only while the list is scrolled.
- Checked desktop interactions in headless Chromium and reviewed offscreen light, dark, narrow and scrolled AppKit/WebKit screenshots with simulated sessions and quotas. Verified the local preview, keyboard shortcuts, workspace flows, TypeScript, rules, 45 Node tests and 120 Rust tests (28 ignored).
- Verified the ad-hoc macOS debug app built with SDK 27.3, ZIP integrity and extracted app. No personal signing identity was configured. Verified Android ARM64 debug APK integrity, package `dev.happiest.prototype`, version code 3012 and the same v2 signer as 0.3.11.
- Files are `dist-mobile/releases/0.3.12/Happiest.app`, `dist-mobile/releases/0.3.12/Happiest-macOS.zip`, `dist-mobile/releases/0.3.12/preview.html` and `dist-mobile/Happiest-Android-arm64.apk`.

## 0.3.11 — 2026-12-20 (synced)

- Limited the right dock to one third through two thirds of the combined terminal and dock width. The left session list stays outside this calculation. The bounds apply to details, files, review, web previews and Overleaf PDF. Existing PDF percentages now refer to the split area. Very narrow desktop terminals put actions below the title.
- Verified both drag limits with real pointer input in headless Chromium using simulated sessions. Checked 680, 840 and 1280 px windows, hidden navigation, 120% zoom, keyboard steps, reset, PDF and switching from details to web preview. Passed workspace and shortcut flows, rules, TypeScript, 45 Node tests and 120 Rust tests (28 ignored).
- Built the debug apps. Verified Android ARM64 package `dev.happiest.prototype` (3011), APK integrity and the same v2 signer as 0.3.10. Verified the macOS SDK 27.3 app, ad-hoc signature, ZIP integrity and extracted app. No personal signing identity was configured.
- Files are `dist-mobile/releases/0.3.11/Happiest.app`, `dist-mobile/releases/0.3.11/Happiest-macOS.zip`, `dist-mobile/releases/0.3.11/preview.html` and `dist-mobile/Happiest-Android-arm64.apk`.

## 0.3.10 — 2026-12-20 (synced)

- Added a Jetpack Compose workbench for Android phones with Space gestures, quota bars, grouped sessions, search, menus, machines, preferences and terminal controls. Reused the Mac agent icons and selection animation. Very Happy opens directly from the empty state.
- Kept xterm, account and connection forms, detailed editors and HD in the WebView. The main window sends display data to Compose and rejects stale actions. The terminal adapts to measured toolbar and keyboard positions.
- Passed TypeScript, rules, 45 Node tests, 120 Rust tests (28 ignored), shortcuts and workspace flows. On an Android 15 ARM64 emulator, exercised the native interface with simulated sessions and checked the final APK's cold start, Very Happy form, Back and add-machine flow. No physical phone, live credentials or remote machines were used.
- Verified the Android ARM64 debug APK, package `dev.happiest.prototype`, version code 3010, target SDK 36 and v2 signature. This Mac generated a new debug key. In-place upgrades require the same signer. Verified the macOS SDK 27.3 debug app, ad-hoc signature, ZIP and extracted app. No personal signing identity was configured.
- Files are `dist-mobile/Happiest-Android-arm64.apk`, `dist-mobile/releases/0.3.10/Happiest.app`, `dist-mobile/releases/0.3.10/Happiest-macOS.zip` and `dist-mobile/releases/0.3.10/preview.html`.

## 0.3.9 — 2026-12-20 (synced)

- Simplified the desktop Space strip. Neutral dots extend into a short selection mark inside fixed targets. The selected Space follows swipe previews. App inactivity and reduced motion disable transitions.
- Replaced desktop rings with one five-hour bar per agent. Hover or focus reveals weekly limits across agents. Credit stays in the tooltip and details. The 76 pt fullscreen rail stacks the controls. Mobile quota controls are unchanged.
- Passed rules, TypeScript, 45 Node tests, 120 Rust tests (28 ignored), Space shortcuts and workspace flows. Checked hover, focus, reduced motion, 16 Spaces, three agents, rail widths and 12 rapid reversals in headless Chromium. Reviewed light and dark offscreen AppKit/WebKit snapshots with simulated readings. Verified the interactive preview.
- Built the macOS debug app with SDK 27.3. Verified the ad-hoc signature, ZIP integrity and extracted app. No personal signing identity was configured. Android initialization failed because the SDK command line tools were missing. No APK was generated.
- Files are `dist-mobile/releases/0.3.9/Happiest.app`, `dist-mobile/releases/0.3.9/Happiest-macOS.zip` and `dist-mobile/releases/0.3.9/preview.html`.

## 0.3.8 — 2026-12-20 (synced)

- Added target search, copy, retain and Send all to floating design controls in Mac previews and Dia Browser 1.7.0. Return collapses the note. Command-Return sends the page batch and leaves terminal submission to the user. The overview stays closed until requested.
- The Mac toolbar shares the trusted local editor WebView. Webpage scripts never receive delivery actions, session names or notes. Added an unfinished note shortcut, duplicate submission protection and inline feedback with retry or manual copy.
- Verified the toolbar and note editor at 320 and 520 px, blank notes, pending screenshots, double click, clipboard fallback, retry, retention and clearing. Used headless Chromium with a simulated extension runtime and offscreen WebKit with simulated delivery. Live Dia and terminal delivery were not exercised.
- Passed rules, TypeScript, 45 Node tests, 120 Rust tests (28 ignored), six Python mailbox tests and the design UI and capture suites. Verified the macOS debug app built with SDK 27.3, its ad-hoc signature, ZIP integrity and extracted executable. No personal signing identity was configured. Android initialization stopped because Android SDK command line tools were missing. No APK was generated.
- Files are `dist-mobile/releases/0.3.8/Happiest.app`, `dist-mobile/releases/0.3.8/Happiest-macOS.zip` and `dist-mobile/releases/0.3.8/preview.html`. The Mac application bundles Dia Browser 1.7.0.

## 0.3.7 — 2026-12-20 (synced)

- Added clickable Space dots and color-coded quota rings below the desktop title. The rings use orange for Claude, blue for Codex and green for Antigravity. A click opens the usage breakdown. Narrow sidebars scroll just the dots. At 232 pt the title and controls still share a single row.
- Swipe previews use cached readings. After a 250 ms pause the visible foreground sidebar batches requests by machine and reuses the five-minute cache. Removed the duplicate limits entry from the actions menu.
- Checked light and dark UI in offscreen AppKit and WebKit with simulated usage. In headless Chromium, checked 14 expanded widths and the 108 pt rail, 16 Spaces, three Agents, direct selection, keyboard navigation, preview sizing, quota requests and retained terminals. Passed rules, TypeScript, 45 Node tests, 119 Rust tests (28 ignored), Space shortcuts and workbench regressions.
- Built the macOS debug bundle with SDK 27.3. Verified ad-hoc signing, ZIP integrity and the extracted executable. No personal signing identity was available. Android initialization failed because the Android SDK command line tools were missing. No APK was generated.
- Files are `dist-mobile/releases/0.3.7/Happiest.app`, `dist-mobile/releases/0.3.7/Happiest-macOS.zip` and `dist-mobile/releases/0.3.7/preview.html`.

## 0.3.6 — 2026-12-20 (synced)

- Consolidated the desktop sidebar into one row at the default width. Smaller sidebars use two rows. The Space name opens a list with status, archive and settings. Right-click the title to edit directly. The action menu includes search, limits, terminal, fleet, refresh and settings. The 108 pt rail shares these actions. Quota polling stops when the menu closes.
- Verified both themes in offscreen AppKit and WebKit. Checked 11 expanded widths plus the rail, pointer and keyboard selection, quota details, warm terminal switching and swipe previews in headless Chromium. The native controls were measured in an inactive window. Live fullscreen and foreground interaction were not exercised.
- Passed project rules, TypeScript, 45 Node tests, 119 Rust tests (28 ignored), Space shortcuts and workbench regressions. Verified macOS SDK 27.3, ad-hoc signing, ZIP integrity and the unpacked executable. No personal signing identity was configured. Android initialization stopped because SDK command line tools were missing. No APK was generated.
- Files are `dist-mobile/releases/0.3.6/Happiest.app`, `dist-mobile/releases/0.3.6/Happiest-macOS.zip` and `dist-mobile/releases/0.3.6/preview.html`.

## 0.3.5 — 2026-12-20 (synced)

- Restricted the Mac background blur to the visible foreground sidebar. Removed it for solid, hidden, focus, single-column and reduced-transparency layouts. Kept native controls, Space previews and warm terminal connections.
- Replaced continuous Mac session animations with short cues. Empty workspaces default to a gradient with an optional cloud animation in General. Terminal streams use the system Base64 decoder when available.
- With six running sessions, headless Chromium recorded 385 versus 0 idle frames and 384 versus 7 frames with cursor blink in separate 3.2-second traces. Offscreen WebKit confirmed nine fewer infinite animations. These tests do not measure live Mac GPU utilization.
- Passed project rules, TypeScript, 45 Node tests, 119 Rust tests (28 ignored), workbench regressions and offscreen AppKit material checks with both SDKs. Verified SDK 27.3, ad-hoc signing, ZIP integrity and the unpacked executable. No personal signing identity was configured. Android initialization stopped because SDK command line tools were missing. No APK was generated.
- Files are `dist-mobile/releases/0.3.5/Happiest.app` and `dist-mobile/releases/0.3.5/Happiest-macOS.zip`.

## 0.3.4 — 2026-12-20 (synced)

- Moved the native Mac buttons 6 pt right and 5 pt down. The first circle now has 24 pt of clearance on both sides of the corner. Aligned the Space title, sidebar toggle and terminal toolbar to the 31 pt center line. Reserved 108 pt for the non-fullscreen rail and adjusted the terminal clearance in hidden and focus modes.
- Measured both Glass and classic button frames in offscreen AppKit windows. Verified WebKit title alignment in both themes, the minimum sidebar width and the hidden layout. The active-window appearance and live fullscreen transition were not exercised.
- Project rules, TypeScript, 45 Node tests, 119 Rust tests (28 ignored) and headless workbench tests passed. Verified macOS SDK 27.3, ad-hoc signature, ZIP integrity and the unpacked app. No personal signing identity was configured. Android setup stopped because the SDK command line tools were missing. No APK was generated.
- Files are `dist-mobile/releases/0.3.4/Happiest.app`, `dist-mobile/releases/0.3.4/Happiest-macOS.zip` and `dist-mobile/releases/0.3.4/preview.html`.

## 0.3.3 — 2026-12-20 (synced)

- Moved the desktop Space title beside the sidebar toggle. Clicking the title opens Space settings. The app settings button now sits beside search. Swipe previews update the title while preserving the live terminal until release.
- Moved AppKit's window controls 4 pt to the right and aligned the normal terminal toolbar with the 26 pt center line. The macOS rail reserves 96 pt outside fullscreen.
- Verified light, dark and narrow layouts using offscreen AppKit buttons and WebKit snapshots. Headless tests covered renaming, truncation, rail resizing, the fullscreen layout class, terminal switching, swipes, phone and tablet. Live fullscreen transitions and active-window hover were not exercised. Project rules, TypeScript, 45 Node tests and 119 Rust tests passed with 28 Rust tests ignored.
- Built with macOS SDK 27.3. Verified ad-hoc signing, ZIP integrity and the unpacked executable. No personal signing identity. Files are `dist-mobile/releases/0.3.3/Happiest.app`, `dist-mobile/releases/0.3.3/Happiest-macOS.zip` and `dist-mobile/releases/0.3.3/preview.html`. Android setup stopped due to missing SDK command line tools. No APK was generated.

## 0.3.2 — 2026-12-20 (synced)

- Built the Apple Silicon Mac app with Apple Command Line Tools 27.3. AppKit now draws the Liquid Glass traffic lights on macOS 26 and later. Centered the group in the 52 pt header across main, restored and newly opened workbenches. The narrow sidebar reserves 88 pt.
- Added system glass to the command bar, appearance panel and sheet buttons. Older SDKs and older systems retain the classic controls.
- Checked the new and classic Swift build paths, 119 Rust tests (28 ignored), project rules, TypeScript and headless workbench regression including normal, narrow and hidden sidebars. Compared inactive standard buttons in offscreen AppKit windows. Active-window hover, fullscreen transitions and live compositing remain untested.
- Verified SDK 27.3 and weak framework references in the executable, ad-hoc signature, ZIP integrity and unpacked executable. No personal signing identity. Files are `dist-mobile/releases/0.3.2/Happiest.app`, `dist-mobile/releases/0.3.2/Happiest-macOS.zip` and `dist-mobile/releases/0.3.2/preview.html`. Android initialization stopped because SDK command line tools were missing. No APK was generated.

## 0.3.1 — 2026-12-20 (synced)

- Framed the desktop terminal header, split panes and input together with a 12 px radius, a fine edge and a light shadow. Docked views use the same spacing. Moved the connection indicator to the agent icon and toned down sidebar selections, toolbars and split highlights.
- Reviewed desktop screenshots and fixed narrow file and web controls, clipped space names with multiple quotas, duplicate Files labels, the experiment search layout and focus indicators.
- Added macOS sheets for editing session names and tags, renaming machines and opening URLs. The appearance panel uses segmented controls. Existing workbench forms remain available when native panels are unavailable.
- Passed project rules, TypeScript and Mac packaging, 45 Node tests, 6 Python tests and 119 Rust tests with 28 ignored. Headless tests covered sheet replies and fallback, retained terminals, Space gestures, dock widths, the preview, Dia, Very Happy and phone/tablet layouts. Rendered SwiftUI views offscreen. Interactive native focus and system material were not tested.
- Verified ad-hoc signature, ZIP integrity and the unpacked app. Outputs are `dist-mobile/releases/0.3.1/Happiest.app`, `dist-mobile/releases/0.3.1/Happiest-macOS.zip` and `dist-mobile/releases/0.3.1/preview.html`. No personal signing identity. Android initialization stopped because the SDK command line tools are missing. No APK was produced.

## 0.3.0 — 2026-12-20 (synced)

- Redesigned the desktop sidebar, session header and inspectors. Added compact and comfortable layouts, translucent and solid sidebars, system appearance, independent terminal colors, focus mode and the command bar. macOS uses SwiftUI panels and AppKit menus with workbench fallbacks.
- Space gestures preview intermediate sidebars and commit the terminal on release. Twelve reversals with filled scrollback produced zero stale or delayed frames in the headless fixture and no extra attachment calls or fits.
- Built-in preview and Dia Browser 1.6.0 support dropped references, image zoom and optional retention for before/after checks. Update the Dia connector, reload the extension and refresh open pages. The offscreen Ghostty VT experiment remains separate from the shipped xterm.js renderer.
- Verified the rules, TypeScript, production assets, Mac debug bundle, ad-hoc signature and ZIP. Passed 45 Node tests, 6 Python tests and 119 Rust tests with 28 ignored. Headless workbench, mobile layouts, Very Happy, design capture and preview UI passed. Native panel focus and materials still need an interactive Mac check.
- Mac artifacts are `dist-mobile/releases/0.3.0/Happiest.app` and `dist-mobile/releases/0.3.0/Happiest-macOS.zip`. No personal signing identity was available. Android initialization stopped because the SDK command line tools were missing. No APK was produced.

## 0.2.162 — 2026-12-20 (synced)

- Recognize Codex shell wrappers, Claude Code version labels, color resets and dim suggestions when checking for an empty CLI prompt. Recheck the pane and composer immediately before pasting, exclude status updates outside the borders and keep submission manual. Failed design sends retain notes and expose a saved instruction for copying.
- Both preview and Dia Browser 1.5.0 support draggable compact controls, immediate note editing, Enter to save, Option-scroll for parent or child, region capture, global requests and up to three pasted references. The preview uses the originating session when available. Open in Dia remembers the most recent source per origin and path for 30 minutes. Reload the extension and refresh existing tabs after updating.
- Passed build rules, TypeScript, 119 Rust tests, an additional isolated tmux PTY staging test, 45 JavaScript tests, six Dia mailbox tests, isolated native messaging and headless capture, preview and Space workflows. No test input was sent to existing sessions. Live Dia, native WKWebView focus and actual remote CLI delivery remain unverified.
- Verified the ad-hoc signed macOS app at `dist-mobile/releases/0.2.162/Happiest.app` and archive at `dist-mobile/releases/0.2.162/Happiest-macOS.zip`. Android SDK initialization failed because command-line tools are missing. No APK was produced.

## 0.2.161 — 2026-12-20 (synced)

- Dia Browser 1.4.0 can copy a design instruction without filling the terminal. Keep or clear the copied notes after a successful copy. Unchanged notes sent to the same target reuse the saved files. The Mac workbench watches the Dia outbox for new requests and retains polling as a fallback. Reload the extension and refresh existing tabs after updating.
- In docked and standalone web previews, click the displayed URL to edit it. Clicking the surrounding toolbar space leaves it unchanged.
- Trackpad releases now commit the sidebar and destination together. Reusing a pane skips redundant measurements when its size, scale and font size are unchanged. Switching only the active Space skips serializing shared workspace data.
- Headless testing with filled scrollback and 12 direction reversals reduced terminal size calculations from 48 to zero. Each release showed its target in the DOM before the handler returned, with no reattachments or resize calls. Passed 119 Rust tests, 44 JS tests, six multi-window suites, five Dia mailbox tests, isolated native messaging and headless Dia, preview and workbench tests. Live Dia and long-running Mac frame timing were not tested.
- Verified the ad-hoc signed Mac app at `dist-mobile/releases/0.2.161/Happiest.app` and archive at `dist-mobile/releases/0.2.161/Happiest-macOS.zip`. Android packaging stopped at SDK initialization because command-line tools are missing.

## 0.2.160 — 2026-12-19 (synced)

- After a successful copy in preview design mode, keep the notes or clear just the copied items. Clipboard failures retain the notes and expose a selectable instruction.
- Send reuses saved files for unchanged notes and the same target. Docked previews pass batches directly to the workbench. The tmux input check now reads pane metadata and the composer together, then verifies both again before pasting. The user still presses Enter to submit.
- Edit a remote localhost link before forwarding, or edit an HTTP or HTTPS address in either preview toolbar. Enter opens the revised URL and Escape cancels.
- Verified the headless preview and workbench flows, including clipboard failure, both copy choices, saved request reuse, mismatched targets and URL corrections. Passed 118 Rust library tests, an isolated tmux staging test, 44 JavaScript tests and 11 Git helper tests. Live Very Happy latency was not measured.
- Verified the ad-hoc signed Mac app at `dist-mobile/releases/0.2.160/Happiest.app` and archive at `dist-mobile/releases/0.2.160/Happiest-macOS.zip`. Android packaging stopped at SDK initialization because the command-line tools are missing.

## 0.2.159 — 2026-12-19 (synced)

- Each Mac window can keep up to three recently used writable tmux clients in addition to its existing Space panes. Returning to the same pane reuses the terminal and replays buffered bytes in order. After five minutes in the background or over 128 KiB of queued output, Happiest releases that client and leaves the tmux session running.
- In the headless workbench, seven selections across two sessions went from seven state checks, seven attaches and six detaches to two checks, two attaches and zero detaches. After 60 more switches only two clients had been opened and input was delivered once. An isolated local tmux test verified replay and client eviction during a 30,000-line burst. Live remote latency and long-term memory use were not measured.
- Frontend build, 118 Rust library tests, 44 JavaScript tests, six multi-window sync suites and the headless workbench suite passed. Verified the ad-hoc signed app at `dist-mobile/releases/0.2.159/Happiest.app` and the archive at `dist-mobile/releases/0.2.159/Happiest-macOS.zip`. Android packaging stopped during SDK initialization because the command-line tools are missing.

## 0.2.158 — 2026-12-19 (synced)

- The Space credit bar shows the percentage remaining. A metered budget of 10,000 used out of 10,000 displays an empty bar, with used and total shown in the popover.
- Docked and standalone web previews can navigate back and forward through their native WebKit history. On macOS 14 and later, web pages share a persistent Happiest preview profile for site sign-ins. Local HTML previews use ephemeral storage. Open in Dia sends the current HTTP or HTTPS URL to Dia for sites that need the existing Dia session.
- The workbench regression suite verified partial and exhausted credit meters, history button state and routing the selected URL to Dia. An offscreen WKWebView test using a loopback site verified back, forward and sign-in persistence across views in a named store. No live Google account or Dia login was used.
- Frontend build, 117 Rust library tests and 44 JavaScript tests passed. Verified the ad-hoc signed Mac app at `dist-mobile/releases/0.2.158/Happiest.app` and archived it at `dist-mobile/releases/0.2.158/Happiest-macOS.zip`. Android packaging stopped at SDK initialization because command-line tools are missing.

## 0.2.157 — 2026-12-19 (synced)

- Agent rotation copies the source agent and native session ID. The draft points the next agent to the source history and supplies a read-only tmux command for the source pane. If the CLI has not reported a native ID, the source pane still identifies the running session.
- Rotation joins the source Tied group or creates a group for the pair. The editable default name uses the source member name plus “Next” (“接力” in Chinese). Subsequent rotations get numbered names. Directed groups add a route from the source to its successor.
- Space quota badges show remaining five-hour quota on the outside and remaining weekly quota on the inside. A separate bar shows monthly credit use when Codex or Claude reports a measurable budget. The popover lists readings per machine.
- Includes the Very Happy port-forwarding fix from the local 0.2.156 build. Verified with 117 Rust tests, 44 JavaScript tests, Tied join/spawn and credit parser fixtures, the headless workbench suite, and a read-only capture of an isolated tmux source pane. No live model turn was submitted.
- Packaged the macOS build at `dist-mobile/releases/0.2.157/Happiest.app` and `dist-mobile/releases/0.2.157/Happiest-macOS.zip`. Android packaging stopped at SDK initialization because command-line tools are missing.

## 0.2.156 — 2026-12-19 (synced)

- A Very Happy port forward now uses one long-lived terminal to carry independent TCP connections to its loopback target. Refused connections leave the relay available, and a disconnected relay backs off before restarting. Stopping the listener releases the helper.
- The listener regression ran 500 loopback connections with up to 24 in flight and large binary responses after TCP half-close. The shipped Python helper ran over pipes; instrumentation counted one terminal open and verified closure on stop. On 0.2.155 the same fixture needed three terminal opens for three connections. A second test covered target refusal and relay restart.
- All 44 JavaScript tests passed. After recovering the local PTY pool, 117 Rust tests passed (27 ignored). An interactive shell opened through the live Very Happy 0.2.280 relay and returned the expected command output. Six independent HTTP requests to loopback port 8000 returned HTTP 200 through one multiplexed terminal. Android packaging stopped at SDK initialization because command-line tools are missing.
- macOS debug artifacts: `dist-mobile/releases/0.2.156/Happiest.app` and `dist-mobile/releases/0.2.156/Happiest-macOS.zip`.

## 0.2.155 — 2026-12-19 (synced)

- Dia Browser 1.3.2 waits for the selected CLI to accept the design draft before clearing the annotations. The connector returns the workbench error if staging fails. Each workbench collects requests for its available targets, and a batch can only be collected once. Reload Dia Browser in Dia's extensions page after updating Happiest.
- The Dia mailbox tests, native messaging check, design capture and workspace flows in headless Chromium, and 44 JavaScript tests passed. Four unrelated Rust tests require a functioning local PTY and failed with openpty “Device not configured”. The four Dia Rust tests passed. Dia itself was unavailable for a live check.
- Packaged and verified the ad-hoc signed Mac app at `dist-mobile/releases/0.2.155/Happiest.app` and `dist-mobile/releases/0.2.155/Happiest-macOS.zip`. Android packaging stopped at SDK initialization because command-line tools are missing.

## 0.2.154 — 2026-12-19 (synced)

- Very Happy account RPCs honor the server's retry delay, space initial probes by 250 ms and share a cooldown within the client. Connected Very Happy machines refresh every 30 seconds. Rate limiting backs off for 60 seconds while retaining the last known connection state.
- Decrypted daemon errors such as `terminal-gone` now reach the user. Unexpected terminal protocol responses identify the returned mode and suggest updating the remote daemon.
- The frontend and macOS debug app built. All 44 JavaScript tests and the headless workbench suite passed. The workbench rate-limit regression failed against 0.2.151 and passed with this change. The macOS app passed ad-hoc signature verification.
- Artifacts at `dist-mobile/releases/0.2.154/Happiest.app` and `dist-mobile/releases/0.2.154/Happiest-macOS.zip`. Android packaging stopped at SDK initialization because the local SDK has no command-line tools.

## 0.2.152 — 2026-12-19 (synced)

- Choose Switch agent from an active session's menu to start another installed coding agent on the same machine, in the same directory and Space. Review the conversation excerpts, edit the handoff and press Enter in the new terminal to send it. The original session stays available. Retrying a failed paste reuses the new session.
- The headless workspace suite verified switching from Codex to Claude Code with an edited draft, retry after failure and terminal focus. Isolated tmux tests covered conversation extraction from fixture histories and guarded paste. Frontend build, 40 JavaScript tests and 115 Rust library tests passed. No live model requests were sent.
- Verified the ad-hoc signature of `dist-mobile/releases/0.2.152/Happiest.app` and archived it at `dist-mobile/releases/0.2.152/Happiest-macOS.zip`. Android packaging stopped at SDK initialization because command-line tools are missing.

## 0.2.151 — 2026-12-18 (synced)

- Sign in on the phone under Settings → Plugins → Very Happy to access the account's machines directly. The phone stores its own credentials and can restore the account while the paired Mac is offline.
- Headless Android phone and HD layout tests passed using a simulated account on an unpaired device, covering login, account restore, machine refresh, remote file access and sign-out. The frontend build, workspace suite and all 40 JavaScript tests passed.
- Packaged on Mac 2026-12-18. Frontend build and rules, 40 JavaScript tests, the Python Tied bridge, exchange and tmux client tests and 115 Rust library tests passed. The Android build compiled the mobile Very Happy sign-in; physical device verification is pending.
- Artifacts. `dist-mobile/releases/0.2.151/Happiest.app` and `dist-mobile/releases/0.2.151/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2151 and retained upgrade signer verified.

## 0.2.150 — 2026-12-18 (synced)

- Mac trackpad Space preview pills fit the title. The session list slides in 10 px over 120 ms as soon as the preview changes. Crossing another boundary replaces the slide, and releasing the trackpad switches the terminal immediately. Reduced Motion disables the slide.
- The headless workspace suite checks title widths, forward and reverse slides, boundary jitter, reduced motion and terminal selection on release. The regression failed on 0.2.149. The workspace suite, shortcut suite, 40 JavaScript tests and frontend build passed.
- Packaged on Mac 2026-12-18. Frontend build and rules, 40 JavaScript tests, the Python Tied bridge, exchange and tmux client tests and 115 Rust library tests passed.
- Artifacts. `dist-mobile/releases/0.2.150/Happiest.app` and `dist-mobile/releases/0.2.150/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2150 and retained upgrade signer verified.

## 0.2.149 — 2026-12-18 (synced)

- Mac trackpad swipes preview the sidebar at most once per frame and switch the terminal on release. A small margin around each boundary absorbs tiny reversals. Expanded preview labels keep a consistent width and the session list stays in place during the gesture.
- The workspace regression test exercised quick crossings, boundary jitter, visible session rows, cancellation, and release with a final movement packet. It failed on 0.2.148 and passed on this build. The shortcut suite, frontend checks and 40 JavaScript tests passed.
- Packaged on Mac 2026-12-18. Frontend build and rules, 40 JavaScript tests, the Python Tied bridge, exchange and tmux client tests and 115 Rust library tests passed.
- Artifacts. `dist-mobile/releases/0.2.149/Happiest.app` and `dist-mobile/releases/0.2.149/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2149 and retained upgrade signer verified.

## 0.2.146 — 2026-12-18 (synced)

- Mac trackpad swipes highlight each space in the switcher immediately. A 90 ms dwell previews its session list. Release selects the final space immediately, including when the last movement and release arrive together.
- In the headless Chromium workbench with nine spaces and 24 seeded sessions per space plus three fixture sessions, a sweep over eight targets produced zero intermediate sidebar heading changes, down from eight. Median script time during the sweep fell from 64 ms to 4 ms across five runs on each build.
- Frontend build and rules, 40 JavaScript tests, the workspace interaction suite and keyboard shortcut checks passed. The macOS ARM64 app passed ad-hoc signature verification.
- Packaged on Mac 2026-12-18. Frontend build and rules, 40 JavaScript tests, the Python Tied bridge, exchange and tmux client tests and 115 Rust library tests passed.
- Artifacts. `dist-mobile/releases/0.2.146/Happiest.app` and `dist-mobile/releases/0.2.146/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2146 and retained upgrade signer verified.

## 0.2.145 — 2026-12-18 (synced)

- Stage long binary service commands before opening them through a short PTY input line. File browsing shares one initialized SFTP session per machine connection and replaces it when the transport exits. Allow 30 seconds for the relay service and SFTP handshake on slow connections.
- On macOS ARM64 with Very Happy CLI 0.2.279 using its direct PTY, 0.2.144 timed out waiting for the file service. Through the live relay, 0.2.145 read a byte-exact 96 KiB file in 462 ms and received a byte-exact 96 KiB HTTP 200 response in 362 ms.
- Frontend build and rules passed. All 40 JavaScript tests passed. Rust library tests reported 115 passed and 27 ignored.
- Packaged on Mac 2026-12-18. Frontend build and rules, 40 JavaScript tests, the Python Tied bridge, exchange and tmux client tests and 115 Rust library tests passed.
- Artifacts. `dist-mobile/releases/0.2.145/Happiest.app` and `dist-mobile/releases/0.2.145/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2145 and retained upgrade signer verified.

## 0.2.144 — 2026-12-18 (synced)

- Start Very Happy file and forwarding services after encrypted terminal subscription. Drain queued output on terminal exit and acknowledge blocks of remote output as the consumer reads.
- Preserve TCP responses after the local writer shuts down. Retry saved forwards using the same lock order as machine reconnection.
- Frontend build and repository rules passed. All 39 JavaScript tests passed. Rust library tests reported 114 passed and 27 ignored. A real PTY and macOS SFTP server returned a byte-exact 1 MiB file preview. The installed Very Happy CLI 0.2.279 terminal manager on a private tmux socket delivered a byte-exact 512 KiB response after TCP half-close.
- Mac app at `dist-mobile/releases/0.2.144/Happiest.app`. No separate APK or GitHub release; the changes ship in 0.2.145.

## 0.2.143 — 2026-12-17 (synced)

- Open Files and Port forwarding from a Very Happy machine in plugin settings. Session details also expose forwarding. Saved forwards follow machine reconnections and stop on sign-out.
- Frame file and loopback traffic separately from terminal redraws, preserve the final response before exit, and report missing SFTP components.
- Frontend build, 38 JavaScript tests, full Chromium workbench checks, macOS ARM64 cargo check including test targets, and isolated file and HTTP forwarding checks passed.
- Packaged on Mac 2026-12-18. Frontend build and rules, 38 JavaScript tests, the Python Tied bridge, exchange and tmux client tests and 112 Rust library tests passed.
- Artifacts. `dist-mobile/releases/0.2.143/Happiest.app` and `dist-mobile/releases/0.2.143/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2143 and retained upgrade signer verified.

## 0.2.142 — 2026-12-17 (synced)

- Recover early Very Happy output and sequence gaps with encrypted, attach-only replay. Deduplicate overlapping live output. Use a new snapshot for interactive screens when history expires and fail closed for binary streams.
- Frontend build, 38 JavaScript tests, macOS ARM64 cargo check including test targets and isolated Linux tmux integration passed.
- Packaged on Mac 2026-12-18. Frontend build and rules, 38 JavaScript tests, the Python Tied bridge, exchange and tmux client tests and 110 Rust library tests passed.
- Artifacts. `dist-mobile/releases/0.2.142/Happiest.app` and `dist-mobile/releases/0.2.142/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2142 and retained upgrade signer verified.

## 0.2.141 — 2026-12-17 (synced)

- Start a Happiest Agent session from a Very Happy machine in plugin settings. The new session form retains the remote target during a connection failure, offers retry and selects an available CLI on recovery.
- Frontend build, 36 JavaScript tests, macOS ARM64 cargo check including tests, the Chromium remote creation flow and isolated launch fixtures passed.
- Packaged on Mac 2026-12-18. Frontend build and rules, 36 JavaScript tests, the Python Tied bridge, exchange and tmux client tests and 110 Rust library tests passed.
- Artifacts. `dist-mobile/releases/0.2.141/Happiest.app` and `dist-mobile/releases/0.2.141/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2141 and retained upgrade signer verified.

## 0.2.140 — 2026-12-17 (synced)

- Very Happy now lists the selected machine's Agent conversations alongside Web terminals and attachable tmux sessions. Conversations open in the browser. A new Web terminal can be created from the machine view and reattached after disconnecting.
- A failed tmux query displays an error and leaves other results accessible. Verified empty terminal lists and a failed tmux lookup with a simulated Mac in the settings UI. 36 JavaScript tests and macOS ARM64 cargo check including test targets passed.
- Packaged on Mac 2026-12-18. Frontend build and rules, 36 JavaScript tests, the Python Tied bridge, exchange and tmux client tests (the mixed-version test skipped: one tmux on this Mac) and 110 Rust library tests passed.
- Artifacts. `dist-mobile/releases/0.2.140/Happiest.app` and `dist-mobile/releases/0.2.140/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2140 and retained upgrade signer verified.

## 0.2.139 — 2026-12-17 (synced)

- Resolve a compatible tmux client for the existing Happiest socket when different tmux versions are installed. Very Happy uses its absolute path to attach. Session management, Tied and agent hooks use the same client selection.
- Verified the 3.8 client / 3.0a server regression, 3 tmux selection tests, 9 Python Tied checks, 34 JavaScript tests, local relay integration and ARM64 macOS cargo check including tests.
- Not packaged separately; included in the 0.2.140 artifacts.

## 0.2.138 — 2026-12-17 (synced)

- Added browser-based Google sign-in to the Mac Very Happy plugin with fingerprint verification and cancellation. Approved accounts use the existing Keychain and machine connection flow.
- Frontend build, 34 JavaScript tests, simulated password and browser sign-in flows and macOS ARM64 cargo check including tests passed. Live Google login and Keychain restore need verification on Mac.
- Packaged on Mac 2026-12-18. Frontend build and rules, 34 JavaScript tests, the Python Tied bridge and exchange tests and 110 Rust library tests passed.
- Artifacts. `dist-mobile/releases/0.2.138/Happiest.app` and `dist-mobile/releases/0.2.138/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2138 and retained upgrade signer verified.

## 0.2.137 — 2026-12-17 (synced)

- Added the Mac Very Happy plugin for account login, Keychain storage, Web terminal access and Happiest-managed sessions on existing daemons. Managed sessions share the workbench and Tied workflows.
- Frontend build and rules, 32 JavaScript tests, two Python bridge tests, macOS ARM64 cargo check including test targets, a simulated settings flow and local daemon terminal integration passed. See DEVELOPMENT.md for coverage.
- Packaged on Mac 2026-12-18. Frontend build and rules, 32 JavaScript tests, the Python Tied bridge and exchange tests and 110 Rust library tests passed.
- Artifacts. `dist-mobile/releases/0.2.137/Happiest.app` and `dist-mobile/releases/0.2.137/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2137 and retained upgrade signer verified.

## 0.2.136 — 2026-12-17 (synced)

- Tied Auto Mode defaults on per group. A visible Mac workbench can fill idle CLI drafts in the background. Press Enter to submit. Both groups must enable automatic bridge delivery. Flagged bridge text and member requests stay in manual review.
- Mac manual and automatic delivery check the tmux composer before pasting. An uncertain delivery keeps its receipt for manual recovery.
- Frontend build, rules, six Tied JavaScript tests, CLI contract and headless settings toggle passed. Isolated Codex 0.177.3 and tmux 3.8 reproduced the update picker issue and confirmed multiline paste in an empty prompt.
- Packaged on Mac 2026-12-18. Frontend build and rules, six Tied JavaScript tests and 110 Rust library tests passed.
- Artifacts. `dist-mobile/releases/0.2.136/Happiest.app` and `dist-mobile/releases/0.2.136/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2136 and retained upgrade signer verified.

## 0.2.135 — 2026-12-17 (synced)

- Each space restores its Tied groups' expanded or collapsed state, selected session and sidebar scroll position on return. Returning to a space shows the saved layout immediately. Clicking a search result or activity item still reveals its Tied member.
- Checks. Frontend build and rules, 109 Rust library tests, Tied queue tests, and headless workbench checks passed. The new space-switching regression reproduced the unwanted expansion before the fix and verified folded and expanded restoration, the retained terminal attachment, scroll position, and no replay animation.
- Artifacts. `dist-mobile/releases/0.2.135/Happiest.app` and `dist-mobile/releases/0.2.135/Happiest-Android-arm64.apk`. Both Mac signatures verified. Android versionCode 2135, package `dev.happiest.prototype`, ARM64 ABI and existing upgrade signer verified.

## 0.2.134 — 2026-12-17 (synced)

- Mac web preview design mode now offers Copy instruction in both the right panel and a separate window. It saves the notes on the selected session's machine and copies a one-line pointer to `request.md` for manual paste and Enter. If filling the terminal fails after saving, the draft stays open and Copy instruction reuses that file.
- A batch with oversized screenshots keeps its text annotations and reports the omitted screenshots.
- Checks. Frontend build and rules, 109 Rust library tests, and headless preview and workbench flows passed. The new fill-failure regression failed against the previous preview. Tests cover copy without terminal input, reuse of the saved request, and a selectable pointer if clipboard access fails.
- Artifacts. `dist-mobile/releases/0.2.134/Happiest.app` and `dist-mobile/releases/0.2.134/Happiest-Android-arm64.apk`. Both Mac signatures verified. Android versionCode 2134, package `dev.happiest.prototype`, ARM64 ABI and existing upgrade signer verified.

## 0.2.133 — 2026-12-17 (synced)

- The Tied inbox entry at the bottom of the sidebar (desktop and the Android/HD rail) now counts member requests to add or end a member alongside messages. A group with only member requests shows the entry, and clicking it opens that group. The approval order mixes both by creation time, and the list of other groups awaiting approval in Tied settings includes these groups. The phone already receives member requests through the Mac relay. Session Activity has no approval alerts, so no other reminder was missing them.
- Checks. Frontend build and rules passed. A new queue regression test covers a group with only spawn and retire requests showing the entry and receiving the click; it failed with member requests excluded. No real group requests were approved or changed, and nothing was delivered to sessions.
- Artifacts. `dist-mobile/releases/0.2.133/Happiest.app` and `dist-mobile/releases/0.2.133/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2133 and retained upgrade signer verified.

## 0.2.132 — 2026-12-17 (synced)

- Local and SSH HTML files on Mac use the same browser preview as web links. They support the right panel, separate windows, the open pages list, refresh, and design annotations that retain the original file path. When the right panel is showing an Overleaf PDF, HTML opens in a separate window.
- The preview loads relative styles, scripts and media from the file directory and its subdirectories. Refresh reads the current file.
- Checks. Frontend build and rules, 109 Rust library tests, headless workbench and web preview flows, and off-screen WebKit rendering with Chinese text, relative CSS and JavaScript passed. File tests cover path encoding, view isolation, refresh and resource scope.
- Artifacts. `dist-mobile/releases/0.2.132/Happiest.app` and `dist-mobile/releases/0.2.132/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2132 and retained upgrade signer verified.

## 0.2.131 — 2026-12-16 (synced)

- Design mode selects one element at a time in the Mac web preview and Dia Browser 1.3.1. Picking leaves annotations available for editing and sending. Use Pick element to select another.
- Checks. Frontend build and rules, 107 Rust library tests, preview and Dia browser tests, and off-screen WKWebView passed. Verified that the selection click cannot activate the webpage, the next click reaches the page, and a second annotation requires rearming.
- Artifacts. `dist-mobile/releases/0.2.131/Happiest.app` and `dist-mobile/releases/0.2.131/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2131 and retained upgrade signer verified.

## 0.2.130 — 2026-12-16 (synced)

- Mac sidebar swipes can switch Spaces when WebKit delivers horizontal motion without a usable AppKit gesture sample, including with a right-hand webpage open. Browser wheel hit testing provides a fallback, and native release and momentum information still separates successive gestures.
- Checks. Frontend build and rules, 107 Rust library tests, headless workbench and shortcut suites, and an off-screen macOS WebKit wheel fixture passed. The browser-only regression failed on the previous version. Covered left and right swipes, sidebar headings, vertical and webpage scrolling, momentum and rapid reversal.
- Artifacts. `dist-mobile/releases/0.2.130/Happiest.app` and `dist-mobile/releases/0.2.130/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2130 and retained upgrade signer verified.

## 0.2.129 — 2026-12-16 (synced)

- Mac Space shortcuts now work while the webpage or its floating annotation editor has keyboard focus. A standalone preview sends configured Space shortcuts to the most recently focused workbench. The workbench regains keyboard focus when its focused docked preview is hidden.
- Checks. Frontend build and rules, 107 Rust library tests, headless workbench and keyboard suites, and an off-screen AppKit focus probe passed. The workbench regression covers Space preview and release, numbered navigation, sidebar swiping with a docked webpage, and restoring that preview when returning to its Space.
- Artifacts. `dist-mobile/releases/0.2.129/Happiest.app` and `dist-mobile/releases/0.2.129/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2129 and retained upgrade signer verified.

## 0.2.128 — 2026-12-16 (synced)

- Web preview annotations now use rounded dashed outlines with a 25% tint. Numbered notes float beside the annotated elements and expand on click, giving the full preview width back to the page. The top overview still jumps to annotations, selects a session and sends notes.
- Dia Browser 1.3.0 adopts the same outlines, floating notes and top overview. The Happiest update refreshes the installed extension files.
- Checks. Frontend build and rules, 106 Rust library tests, headless Dia and web preview flows, and off-screen WKWebView selection, pin clicks, positioning, screenshots and cleanup passed.
- Artifacts. `dist-mobile/releases/0.2.128/Happiest.app` and `dist-mobile/releases/0.2.128/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2128 and retained upgrade signer verified.

## 0.2.127 — 2026-12-16 (synced)

- Fixed missed or delayed Space switches on quick Mac trackpad swipes. Horizontal movement and finger release now arrive in one native stream, so delayed webpage wheel events and post-release momentum cannot hold up the next swipe.
- Checks. Frontend build and rules, 106 Rust library tests, and the headless workbench and shortcut suites passed. The old gesture missed the quick-flick regression. The new flow handles immediate reversals, multi-Space swipes, axis locking, cancellation and boundaries.
- Artifacts. `dist-mobile/releases/0.2.127/Happiest.app` and `dist-mobile/releases/0.2.127/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2127 and retained upgrade signer verified.

## 0.2.126 — 2026-12-16 (synced)

- Web preview design mode gives each picked element a numbered, rounded dashed outline and an editable note beside the page. Picking the same element opens its existing note.
- The top overview shows screenshots and note summaries, jumps to annotated elements, and sends the current page’s notes to the selected session. Drafts are kept per page. Escape stops picking while keeping the annotations available for review.
- Checks. Frontend build and rules, 105 Rust library tests, design capture and component tests, and headless UI checks in both themes and languages passed. Verified the narrow preview, note restoration, jump and send flows, and captured an annotated element on the Physical AI report with off-screen WebKit.
- Artifacts. `dist-mobile/releases/0.2.126/Happiest.app` and `dist-mobile/releases/0.2.126/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2126 and retained upgrade signer verified.

## 0.2.125 — 2026-12-16 (synced)

- Fixed element screenshots and overlapping highlights in the docked and standalone web previews. Happiest now retains the WebKit content world between selection, screenshot and cancellation calls, so each click reaches the top list and leaving design mode immediately clears the outline.
- Checks. Frontend build and rules, 105 Rust library tests, design capture and component tests, and the headless preview suite passed. Off-screen WebKit reproduced the lost selection state and duplicate outline, then verified native clicks, screenshots and cancellation on both a fixture and the Physical AI report.
- Artifacts. `dist-mobile/releases/0.2.125/Happiest.app` and `dist-mobile/releases/0.2.125/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2125 and retained upgrade signer verified.

## 0.2.124 — 2026-12-16 (synced)

- The docked and standalone web previews pick elements on mouse press. Screenshots run in a separate queue so the next selection can appear while an earlier capture is pending. The picker keeps keyboard focus in the preview during selection.
- Escape stops selection from both the webpage and the Happiest controls. The outline clears when selection stops or the page loses focus.
- Checks. Frontend builds and rules, design capture and component tests, and the headless preview suite in both themes and languages passed. A trusted mouse event reproduced the old behavior in an off-screen WKWebView. The updated picker registered the mouse press and cleared the outline on the Physical AI report.
- Artifacts. `dist-mobile/releases/0.2.124/Happiest.app` and `dist-mobile/releases/0.2.124/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2124 and retained upgrade signer verified.

## 0.2.123 — 2026-12-16 (synced)

- Web preview design mode captures elements on pointer release and shows them while screenshots are prepared. Stopping selection clears the outline and prevents an earlier page read from restarting it.
- Dia and web preview design requests fill a one-line draft into an empty Antigravity composer on tmux versions that do not report bracketed paste. The draft stays in the input box for review and submission. A failed terminal delivery reports where the request file was saved.
- Checks. Frontend builds and rules, 105 Rust library tests, the isolated Antigravity paste test, headless design and workspace suites, and off-screen WKWebView snapshots passed. The picker regression reproduced on the previous script. An isolated tmux 3.4 pane on the affected machine received the draft with no Enter or newline bytes.
- Artifacts. `dist-mobile/releases/0.2.123/Happiest.app` and `dist-mobile/releases/0.2.123/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2123 and retained upgrade signer verified.

## 0.2.122 — 2026-12-16 (synced)

- Web preview design mode. The Mac web preview's arrow button (or ⌥⇧D in a window showing the preview, including while the page has focus; configurable in Settings → Shortcuts) now opens the same design mode as Dia: hover outlines with size, click to add elements to a list, one request per element, Esc stops picking. The list lives in Happiest between the toolbar and the page, never in the page DOM; only an isolated-world script outlines and reads the clicked element, with the same privacy rules as Dia. Element screenshots come from WKWebView `takeSnapshotWithConfiguration` on the element's view rect, scrolling it into view first. Unsent lists are kept per preview tab across session switches and reloads, the arrow shows the unsent count, and closing, popping out or opening externally warns once first. Sending writes `request.md` and screenshots to the session's machine and fills a pointer into its terminal through the same path as Dia; floating preview windows send through the focused workbench. The old single-element "insert into session" picker is replaced.
- Design-mode target picker (Dia and the preview) is organised like the sidebar: by Space, then group, with Tied members together and shown by role. Search matches session or role name, machine, Space and group. Dia connector version 3 passes the new fields through; extension 1.2.0 (reload it in `chrome://extensions`).
- Checks. `npm run build` (rules, tsc, vite), 104 Rust library tests including the new snapshot rect validation, Dia connector tests, `node --test scripts/preview-design.test.mjs` (rect conversion with pinch zoom, scroll and clipping; app and Dia target logic identical; per-tab persistence; batch assembly), `scripts/orca-features.test.mjs`, the headless Dia tray test (target search through the closed shadow root), the new headless preview panel test in Chinese and English, light and dark, and the headless workspace suite (sidebar-ordered targets, preview batch staged as request.md plus screenshot and only filled into the terminal). `scripts/test-preview-snapshot.swift` verified the real page script and snapshot settings in a never-shown off-screen WKWebView: exact element bounds, top-left orientation, scroll-into-view, clipping and 2× output.
- Artifacts. `dist-mobile/releases/0.2.122/Happiest.app` and `dist-mobile/releases/0.2.122/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2122 and retained upgrade signer verified.

## 0.2.121 — 2026-12-16 (synced)

- New-member requests in the Tied inbox display each Agent's name next to its logo and preview the group's collaboration mode. In a directed group, the preview shows the route from the requester to the new member.
- Checks. Frontend builds and rules, six Tied helper tests, and the headless workspace suite passed. Verified the Agent labels, the open collaboration preview and the directed route added on approval. The label check failed when the labels were removed.
- Artifacts. `dist-mobile/releases/0.2.121/Happiest.app` and `dist-mobile/releases/0.2.121/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2121 and retained upgrade signer verified.

## 0.2.120 — 2026-12-16 (synced)

- File previews highlight common code and configuration formats using the current theme. Files above 128 KiB use the plain-text preview.
- Tied request permission switches respond immediately and save changes for each member independently. A rejected save rolls back the switch and shows the error. Concurrent changes for different members are preserved.
- Checks. Frontend builds and rules, 103 Rust library tests, six Tied helper tests and the headless workspace suite in both themes passed. Verified Python preview highlighting, delayed and rejected saves, and concurrent permission changes. The new concurrent policy regression failed without the helper change.
- Artifacts. `dist-mobile/releases/0.2.120/Happiest.app` and `dist-mobile/releases/0.2.120/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2120 and retained upgrade signer verified.

## 0.2.119 — 2026-12-16 (synced)

- Overleaf compilation is controlled by the workbench. The Agent socket and CLI no longer accept compile requests.
- Download the PDF shown in the Overleaf preview, including the previous PDF retained after a failed compile. The Mac save dialog starts in the current session's terminal directory when available and lets the user choose another local location.
- Checks. Frontend builds and rules, 103 Rust library tests, the isolated Overleaf Agent CLI test, and the headless workspace suite passed. Verified the preview revision, byte-for-byte PDF contents and local file output. The export interaction regression failed before implementation and passed afterward.
- Artifacts. `dist-mobile/releases/0.2.119/Happiest.app` and `dist-mobile/releases/0.2.119/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2119 and retained upgrade signer verified.

## 0.2.118 — 2026-12-16 (synced)

- Parallel worktrees. In a git repository, the new session form can start the session in a new worktree beside the repository (`<repo>.worktrees/<name>`, branch `happiest/<name>`) from HEAD, a branch or a commit, copying ignored files listed in `.worktreeinclude`. The session shows its branch, details show ahead, behind and uncommitted counts, and ending the session removes the worktree only with confirmation; a second confirmation is required when changes or unmerged commits would be lost. No commit, push or merge is made automatically.
- Review AI changes. The terminal title bar counts changed files and lines against the worktree start or the HEAD when the session started. The review panel opens in session details (or over the workspace), shows a file tree and unified diff, and lets you comment on line ranges by dragging line numbers or pressing `c`. Comments follow their code when it moves and are sent together, with `file:line` and the code, to this session or another Tied member; messages over 4 KB are written to a file on the machine. Delivery only fills the terminal.
- Tied members can request a new member (`spawn`) or retire one they started (`retire`). Requests wait in the inbox, can be edited before approval, are off by default per member, and are limited to 8 members per group. Approval starts the session (optionally in a new worktree), joins it to the group with a route from the requester, and fills the first task once the CLI is idle. Tied helper version 15.
- ⌘T is now Jump anywhere: recent sessions that need you first, then grouped results for sessions, Spaces, Tied groups, machines, worktrees, plugins and settings pages, with Tab filters for machine and Space and a “New session: <name>” row that pre-fills the session name.
- Dia design mode (extension 1.1.0, connector version 2). Press ⌥⇧D or use the popup to pick page elements, write one request each and send them with element screenshots to a Happiest session. Only the clicked element is read; form values, scripts and event attributes are dropped and password fields are masked. Unsent requests survive reloads and warn before the tab closes. Happiest's web preview picker uses the same capture code.
- Checks. `npm run build` (rules, TypeScript, Vite), `cargo test --lib` (102 passed), Python tests for git tools, Tied spawn, Dia design mailbox, Tied bridge, join, experiments, archives and registered hosts, Node tests including the new `scripts/orca-features.test.mjs`, the design capture test in headless Chrome, and the headless workspace suite in dark and light themes with new review panel, worktree form and ⌘T checks. Other headless suites (space shortcuts, multi-window sync, Overleaf search, Todos windows) passed. Security and parser regressions were confirmed to fail with the fix removed. Git behaviour was measured in an isolated PTY (DEVELOPMENT.md).
- Artifacts. `dist-mobile/releases/0.2.118/Happiest.app` and `dist-mobile/releases/0.2.118/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2118 and retained upgrade signer verified. The first Android build failed because the new Dia mailbox commands were registered without the macOS-only gate; fixed in `lib.rs` before the APK was rebuilt.

## 0.2.117 — 2026-12-15 (synced)

- Remote experiment attach now waits for process confirmation before creating a local record. It reports SSH or remote errors and retries the lower-case destination only after a hostname-resolution failure. The remote helper supports Python 3.6.
- An attached process that disappears without a recorded outcome is shown as unverified. The `happiest-exp outcome` command records the verified workload result and its evidence independently of the raw command exit code.
- Checks. Frontend builds, rules, four experiment tests and the headless workspace suite passed. Remote attach and collection were verified on Python 3.6.8 using an isolated process and log. The new regressions failed before the fix and passed afterward.
- Artifacts. `dist-mobile/releases/0.2.117/Happiest.app` and `dist-mobile/releases/0.2.117/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2117 and retained upgrade signer verified.

## 0.2.116 — 2026-12-15 (synced)

- The Mac experiment board updates matching experiments in one click. It collects samples in batches, reports how many succeeded or could not be collected, and schedules model interpretation under the existing change detection and rate limit.
- Checks. Frontend builds and rule checks passed. The headless workspace suite verified that one click collects multiple experiments, respects search filters, and reports failures without clearing saved experiments. The batch regression failed before implementation and passed afterward.
- Artifacts. `dist-mobile/releases/0.2.116/Happiest.app` and `dist-mobile/releases/0.2.116/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2116 and retained upgrade signer verified.

## 0.2.115 — 2026-12-15 (synced)

- On Mac, ⌘T opens global session search in the center of the workbench. Search across spaces by title, the latest available instruction summary, or a Tied Monitor member summary. Use the arrow keys and Enter to open a result in its space.
- Checks. Frontend builds and rule checks passed. The headless workspace suite confirmed terminal shortcut capture, title and bilingual summary matches, arrow navigation, cross-space opening and Escape. The new search regression failed before the implementation and passed afterward.
- Artifacts. `dist-mobile/releases/0.2.115/Happiest.app` and `dist-mobile/releases/0.2.115/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2115 and retained upgrade signer verified.

## 0.2.114 — 2026-12-15 (synced)

- The experiment permission switch is vertically centered with its label and has more space around it. Multiline expected outcomes are justified, with the final line aligned to the right.
- Checks. Frontend builds and rule checks passed. The headless workspace suite passed, including targeted layout checks and screenshots for the permission switch and a multiline expected outcome.
- Artifacts. `dist-mobile/releases/0.2.114/Happiest.app` and `dist-mobile/releases/0.2.114/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2114 and retained upgrade signer verified.

## 0.2.113 — 2026-12-15 (synced)

- The experiment popover separates session permission, language and copy controls, and unread or recent runs. The board supports searching by experiment, goal, or machine alongside scope and comparison controls.
- Copied instructions specify registration, testable expectations, stable log metrics and final reporting. New registrations can save English or Simplified Chinese for model interpretation. The detail view separates measured metrics from model assessments and preserves cited log excerpts. Overview, Timeline and Run records are independent views.
- Checks. Frontend builds and rule checks, 100 Rust library tests, four experiment helper tests, and the headless workspace suite passed. The headless checks covered language selection, search, comparison, timeline, model evidence and Android read-only access. Model output used a fixture.
- Artifacts. `dist-mobile/releases/0.2.113/Happiest.app` and `dist-mobile/releases/0.2.113/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2113 and retained upgrade signer verified.

## 0.2.112 — 2026-12-15 (synced)

- Experiment entry and unread notices are grouped in the upper-right toolbar. The phone session list has the same upper-right entry.
- Experiment details show measured progress against the expected endpoint, a chronological timeline with distinct event markers, and expandable run environment and logs.
- Checks. Frontend builds and rule checks passed, along with four experiment helper tests and headless workspace coverage of the progress and timeline, desktop controls and Android read-only access.
- Artifacts. `dist-mobile/releases/0.2.112/Happiest.app` and `dist-mobile/releases/0.2.112/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures verified. Android package `dev.happiest.prototype`, ARM64 ABI, versionCode 2112 and retained upgrade signer verified.

## 0.2.111 — 2026-12-15 (synced)

- The Experiments plugin lets users authorize tracking per session from the terminal toolbar and copy registration instructions for the Agent. `happiest-exp` can wrap or attach to jobs and record goals, expectations, notes, metrics and artifacts.
- Mac samples active jobs every ten minutes. Haiku or Luna interprets changes against the recorded expectations and watch points. Each experiment is limited to one automatic interpretation per 15 minutes, with a one-minute limit for manual updates.
- The board supports Space filters, progress and metric charts, logs, comparisons, archiving and activity reminders. Completed or failed results can be staged in the registering terminal for manual submission. Android displays the paired Mac's records and conclusions.
- Checks. Frontend build, type and rule checks passed. Rust library tests passed (100 passed, 27 ignored), with the isolated paired-phone integration test. Four experiment tests exercised the isolated tmux runner, the remote wrapper with an SSH fixture, state parsing, permission checks and model throttling with a CLI fixture. Headless tests covered toolbar authorization, comparison, staging without Enter, and read-only Android sync.
- Artifacts. `dist-mobile/releases/0.2.111/Happiest.app` and `dist-mobile/releases/0.2.111/Happiest-Android-arm64.apk`. Mac ad-hoc and separate personal signatures verified. Android package `dev.happiest.prototype`, versionCode 2111, ARM64 ABI and retained upgrade signer verified. Packaging-time experiment and headless workspace checks passed.

## 0.2.110 — 2026-12-15 (synced)

- Mac can add machines from the local Tailscale client. Browse or search tailnet devices, see online status and already-added machines, and choose MagicDNS or a Tailscale IP for the existing SSH form. Tailscale handles sign-in, and Happiest retains SSH host verification and authentication.
- Machine records sync the node ID and DNS name. Mac skips automatic SSH checks when Tailscale reports a peer offline. Address changes can be reviewed in the device picker. Android shows a Tailscale connection hint when SSH fails.
- Checks. Frontend build, type and rule checks passed. Rust library tests passed (100 passed, 27 ignored), plus the isolated paired-phone integration test. Bilingual headless flows covered missing client, sign-in, device search, prefill, SSH host verification and the Android connection hint. Verified read-only CLI behavior on Tailscale 1.104.7 in an isolated Mac PTY. Tailscale SSH keyless authentication was not enabled.
- Artifacts: 未打包

## 0.2.109 — 2026-12-14 (synced)

- Archived sessions and Tied groups open a read-only dashboard in the terminal area. The dashboard shows summaries, tags and session information, with a fixed footer for choosing a destination Space and restoring.
- Tied archives show members and roles, collaboration routes, duties, Monitor settings, remote hosts and external links. New archives keep a collaboration snapshot. Older archives read the records still available on the session machine.
- Swipe left from Archive to return to the final ordinary Space. Ordinary Space swipes and shortcuts still skip Archive.
- Checks. Frontend build, type and rule checks passed. Rust library tests passed (97 passed, 27 ignored), plus the isolated paired-phone integration test. The tmux archive test verified the immutable collaboration snapshot and the legacy fallback. Headless tests covered both dashboard types, restore controls, Mac trackpad gestures and Android phone and HD touch gestures.
- Artifacts. `dist-mobile/releases/0.2.109/Happiest.app` and `dist-mobile/releases/0.2.109/Happiest-Android-arm64.apk`. Ad-hoc and separate personal Mac signatures verified. Android package `dev.happiest.prototype`, version 0.2.109, versionCode 2109, ARM64 ABI and retained upgrade signer verified.

## 0.2.108 — 2026-12-14 (synced)

- Fixed a black terminal after hiding the Mac sidebar. The retained terminal now occupies the main grid column and keeps its attachment and output as the sidebar is hidden and pinned again.
- Checks. The headless regression reproduced the zero-width terminal on 0.2.107. On the fix, both the single terminal and split layout with docked details kept their attachment and rendered new output. Frontend build, type and rule checks passed. Rust library tests passed (97 passed, 27 ignored), plus the isolated paired-phone integration test.
- Artifacts. `dist-mobile/releases/0.2.108/Happiest.app` and `dist-mobile/releases/0.2.108/Happiest-Android-arm64.apk`. Ad-hoc and separate personal Mac signatures verified. Android package `dev.happiest.prototype`, version 0.2.108, versionCode 2108, ARM64 ABI and retained upgrade signer verified.

## 0.2.107 — 2026-12-14 (synced)

- Space previews show the name beside its dot inside a single rounded outline. The navigation strip keeps its height during trackpad previews.
- Archive opens from a dedicated icon beside the Space strip. Swipes and Space shortcuts skip Archive. The icon also opens the empty archive list before the first archive.
- Checks. Frontend build, type and rule checks passed. Rust library tests passed (97 passed, 27 ignored), plus the isolated paired-phone integration test. Headless workspace, Space shortcuts and tmux archive tests passed. Workspace coverage included the Mac trackpad preview and simulated Android phone and HD swipes.
- Artifacts. `dist-mobile/releases/0.2.107/Happiest.app` and `dist-mobile/releases/0.2.107/Happiest-Android-arm64.apk`. Ad-hoc and separate personal Mac signatures verified. Android package `dev.happiest.prototype`, version 0.2.107, versionCode 2107, ARM64 ABI and retained upgrade signer verified.

## 0.2.106 — 2026-12-14 (synced)

- Trackpad Space previews show the Space name beside its dot without resizing the navigation strip. New sessions created in or added to a Tied group stay in the group's Space.
- The Archive Space keeps dated records for individual sessions and whole Tied groups. Archiving stops their tmux sessions and pauses Tied Monitor and messaging. Select Haiku 5.5 or GPT-6 Luna for a summary using the session machine's CLI. Restore to a chosen Space before reopening the saved CLI conversation.
- Happiest intercepts terminal URL and OSC 8 link clicks before they reach the CLI. Command-click opens recognized local file links in Happiest on Mac. Approved Tied requests use the native clipboard, including Antigravity requests that need manual paste.
- Checks. Frontend build, type and rule checks passed. Rust library tests passed (97 passed, 27 ignored); the isolated paired-phone test also passed. Headless workspace tests covered swipe captions, both Tied creation paths, terminal links under SGR mouse tracking and archive/restore. The isolated tmux test verified archived membership, process shutdown and summary persistence with a fixture CLI.
- Artifacts. `dist-mobile/releases/0.2.106/Happiest.app` and `dist-mobile/releases/0.2.106/Happiest-Android-arm64.apk`. Ad-hoc and separate personal Mac signatures verified. Android package `dev.happiest.prototype`, version 0.2.106, versionCode 2106, ARM64 ABI and retained upgrade signer verified.

## 0.2.105 — 2026-12-14 (synced)

- Visited Spaces retain independent terminal panes, split layout, right-side details, Overleaf drafts, editor history and PDF views. Switching changes visibility without reconnecting terminals; deleting a Space releases its resources and preserves moved sessions' drafts. Hidden views cannot send terminal input, and ownership remains independent across Spaces and windows.
- Trackpad switching bounds endpoint overscroll and keeps preview labels fixed in size. Space navigation scrolls only its own strip; workspace horizontal scrolling remains available.
- Checks. 97 Rust tests passed (27 ignored); the retained-address regression failed with the old slot limit. Headless full-App flows verified repeated switching without extra attach/detach, independent drafts/undo/find/PDF layout, active-only input, ownership transfer, deletion and endpoint gestures. Shortcut, multi-window and Overleaf search flows passed. Screenshots: `dist-mobile/reviews/space-workspaces/`.
- Frontend/type/rule builds passed. Artifacts: `dist-mobile/releases/0.2.105/Happiest.app` and `dist-mobile/releases/0.2.105/Happiest-Android-arm64.apk`. Ad-hoc archive and separate personal Mac signatures verified. Android package `dev.happiest.prototype`, version 0.2.105, code 2105, ARM64 ABI and retained upgrade signer verified.

## 0.2.104 — 2026-12-13 (synced)

- Overleaf find/replace uses a compact themed toolbar with match counts, previous/next icons, pressed-state search options and a collapsible replacement row. Narrow panes wrap controls without clipping. Invalid patterns and read-only editors disable replacement.
- Checks. Frontend/type/rule builds and headless real-editor flows passed in Chinese and English, with light, dark and 260px narrow screenshots. Verified Cmd+F, forward/reverse Enter, match options, single/all replacement, undo, invalid patterns, no results, read-only changes and Escape focus restoration. Screenshots: `dist-mobile/reviews/overleaf-search/`.
- Artifacts `dist-mobile/releases/0.2.104/Happiest.app` and `dist-mobile/releases/0.2.104/Happiest-Android-arm64.apk`. Ad-hoc archive and separate personal Mac signatures verified. Android package `dev.happiest.prototype`, version 0.2.104, code 2104, ARM64 ABI and retained upgrade signer verified.

## 0.2.103 — 2026-12-13 (synced)

- Managed Codex sessions enable their own tmux mouse policy at launch, attachment and scroll. This addresses the PhysicalAI PC case where Codex disables mouse capture because tmux mouse is off; fullscreen scroll no longer falls into empty history while capture refreshes. Server-wide settings remain unchanged.
- Checks. 95 Rust tests, five isolated native scroll regressions, and frontend/type/rule builds passed. The mouse-off attachment regression failed on 0.2.102. Reproduced on Linux x86_64 with Codex 0.177.3 and tmux 3.4; verified actual PhysicalAI transcript scrolls and returns to its prior position with an unchanged composer and process.
- Artifacts `dist-mobile/releases/0.2.103/Happiest.app` and `dist-mobile/releases/0.2.103/Happiest-Android-arm64.apk`. Ad-hoc archive and separate personal Mac signatures verified. Android package `dev.happiest.prototype`, version 0.2.103, code 2103, ARM64 ABI and retained upgrade signer verified.

## 0.2.102 — 2026-12-13 (synced)

- Fullscreen mouse-enabled CLIs recover from stale tmux copy mode on the next scroll, instead of remaining in an empty or one-line history buffer. Plain terminal history scrolling remains available.
- Checks. 95 Rust tests and three isolated tmux scroll regressions passed, including a stale-copy-mode test that failed without the fix. Frontend build, types and rule checks passed. Codex CLI 0.177.3 was exercised in an isolated PTY without submitting a model request.
- Artifacts `dist-mobile/releases/0.2.102/Happiest.app` and `dist-mobile/releases/0.2.102/Happiest-Android-arm64.apk`. Ad-hoc archive and separate personal Mac signatures verified. Android package `dev.happiest.prototype`, version 0.2.102, code 2102, ARM64 ABI and existing upgrade signer verified.

## 0.2.101 — 2026-12-13 (synced)

- Selecting a registered machine group for Tied includes the gateway alongside its routed members when the gateway is a remote target.
- Member cards start collapsed with basic connection information. Expanding an online member requests its hardware details on demand. The open details panel reuses completed and in-flight requests.
- Checks. Frontend and rules builds and 95 Rust tests passed. The headless test reproduced eager polling in 0.2.100 and passed in both themes on 0.2.101, including gateway selection. Verified both Mac signatures and Android version 0.2.101, package ID, version code 2101, and the retained signer.
- Artifacts `dist-mobile/releases/0.2.101/Happiest.app` and `dist-mobile/releases/0.2.101/Happiest-Android-arm64.apk`.

## 0.2.100 — 2026-12-13 (synced)

- Machine group details show GPU models and per-card VRAM, operating system, architecture, CPU core count, and RAM.
- Importing a machine group into Tied probes and saves the registered SSH proxy route, including nested hops and custom ports. If Tied is already running on a hop, the route begins there. Unavailable proxy routes are never retried directly.
- Checks. Frontend and rules builds and 95 Rust tests passed. Registered host, Tied bridge and helper tests passed. Isolated OpenSSH configuration checks and headless light and dark flows verified proxy arguments, hardware cards and the saved route.
- Artifacts `dist-mobile/releases/0.2.100/Happiest.app` and `dist-mobile/releases/0.2.100/Happiest-Android-arm64.apk`. Both Mac signatures and Android package ID, version 0.2.100, code 2100, and retained signer were verified.

## 0.2.99 — 2026-12-13 (synced)

- Password login now installs the device’s SSH public key after host verification and confirms a fresh key-only connection before changing a saved login. The separate key-login choice has been removed. Reconnect tries key authentication first and supports existing OpenSSH RSA identities.
- Checks. Frontend, type and rule builds, 95 Rust tests, and headless light and dark password-flow checks passed. A loopback SSH test exercised RSA installation, duplicate prevention and changed-key refusal. The locally signed Mac migration verified and saved seven machine logins. Three targets remained unchanged pending host fingerprint confirmation.
- Artifacts `dist-mobile/releases/0.2.99/Happiest.app` and `dist-mobile/releases/0.2.99/Happiest-Android-arm64.apk`. Mac ad-hoc and personal signatures and Android package ID, version 0.2.99, code 2099, and retained signer verified.

## 0.2.98 — 2026-12-13 (synced)

- Machine-group members appear in the gateway details with their SSH address, GPU count, connection controls, and a temporary terminal action. Happiest blocks Agent creation, resume, and attachment on group members while preserving existing session records.
- Tied groups on a gateway automatically list its direct members as remote hosts. Manual records take precedence. Automatic entries follow the machine group, share the 16-host limit, and use the gateway’s existing host-key verification and key-login setup.
- SSH key login supports a local SSH agent, default keys, or an explicit identity file. Remembered login uses the device’s existing secure storage, and host-key checks still apply on reconnect.
- Checks. Frontend, type and rule builds passed. 94 Rust tests passed, with the isolated Mac/phone integration test run separately. Real loopback SSH and SSH agent fixtures passed, as did the registered-host, Tied bridge, Tied helper, and headless light and dark UI checks. Verified both Mac signatures and the Android APK’s retained signer, package ID and version 0.2.98, code 2098.
- Artifacts `dist-mobile/releases/0.2.98/Happiest.app` and `dist-mobile/releases/0.2.98/Happiest-Android-arm64.apk`. Separate personal Mac copy `~/Library/Application Support/Happiest Local Builds/0.2.98/Happiest.app`.

## 0.2.97 — 2026-12-13 (synced)

- Added machine groups with a registered SSH gateway, editable group name, member list and “Add group machine” action in machine details. The connection form can select or change a gateway. Native SSH forwarding works independently of local OpenSSH configuration, including Android; each destination retains its own host-key verification and credentials. Groups persist and sync without credentials; cycles, missing gateways and depth over eight are rejected.
- Tied remote hosts can import registered machines or select a machine group. Reachability is checked from the Tied machine via SSH TCP / Ping; unreachable targets cannot be selected. Mac/current-machine entries are excluded, custom ports are preserved, and imports keep the existing trust/key-login setup without copying credentials or local aliases.
- Checks: frontend/rules/TypeScript build; 92 Rust tests passed (23 ignored), including actual loopback SSH gateway transport and target pin/authentication, machine-store restart and LAN profile round-trip. Three registered-host helper tests, the machine-group frontend model test, Tied CLI/bridge/join regression checks and a headless end-to-end group creation/import flow with screenshots. No production machines were modified.
- Packaging: Mac debug app ad-hoc signature and separate personal-signature copy verified. Android universal ARM64 APK verified as dev.happiest.prototype, version 0.2.97/code 2097, with the existing upgrade signer. Both platform builds passed frontend/rules/TypeScript checks.
- Artifacts: `dist-mobile/releases/0.2.97/Happiest.app`, `dist-mobile/releases/0.2.97/Happiest-Android-arm64.apk`, `dist-mobile/Happiest-Android-arm64.apk`. Personal Mac copy: `~/Library/Application Support/Happiest Local Builds/0.2.97/Happiest.app`; excluded from release archives.

## 0.2.96 — 2026-12-12 (synced)

- Overleaf highlights the focused CLI or lower editor region with a subtle 1 px inset outline, using existing accent and edge tokens. The outline follows actual input focus, includes lower file-tree/toolbar controls, clears when focus leaves both regions, and does not resize the panels.
- Checks: frontend build, rules and TypeScript passed. Isolated headless light/dark fixtures verified exclusive CLI/editor focus, file toolbar focus, clearing on outside focus, and unchanged panel dimensions; captured four screenshots.
- Packaging: Mac debug app ad-hoc signature and separate personal-signature copy verified; Android universal ARM64 APK version 0.2.96/code 2096, package dev.happiest.prototype, and existing signing certificate verified. Archived the ad-hoc Mac app and APK for Git Sync; personal signing stays outside the repository.
- Artifacts: `dist-mobile/releases/0.2.96/Happiest.app`, `dist-mobile/releases/0.2.96/Happiest-Android-arm64.apk`, `dist-mobile/Happiest-Android-arm64.apk`. Personal Mac app: `~/Library/Application Support/Happiest Local Builds/0.2.96/Happiest.app`.

## 0.2.95 — 2026-12-12 (synced)

- Added a persistent “Undo last approved edit” entry to the Overleaf file-tree toolbar. Reopen the current session's latest approved text edit after closing its review, then explicitly undo its last approved write. The backend records approval order separately from pending proposals; other sessions cannot inspect this entry.
- Undo keeps the existing exact online version/content checks, rejects stale repeated decisions, and stops on collaborator changes. A failed undo now reports a conflict even when all paragraphs were previously applied. The editor blocks undo while its target has unsaved or in-flight changes. Uploads and deletions are outside this text-edit undo action.
- Checks: frontend build/rules/TypeScript passed; all five Rust review tests passed, including reopening a completed approval, isolation, pending proposals, single-use undo, and collaborator conflict. Headless UI verified persistent entry, close/reopen without writes, explicit undo, and entry removal. The old UI fails the same entry test.
- Packaging completed on 2026-12-12 at the user's request. This build also includes the 0.2.94 Space shortcut fix. Both platform builds ran frontend/rules/TypeScript checks. The Mac debug app passed ad-hoc signing verification and its binary has no Homebrew/local-library dependencies. `npm run mac:local` produced and verified a separate personal-signature copy outside the repository. Android ARM64 APK verified as `dev.happiest.prototype`, version `0.2.95` / code `2095`, with the existing upgrade signer retained.
- Artifacts: `dist-mobile/releases/0.2.95/Happiest.app`, `dist-mobile/releases/0.2.95/Happiest-Android-arm64.apk`, and `dist-mobile/Happiest-Android-arm64.apk`. Personal Mac copy: `~/Library/Application Support/Happiest Local Builds/0.2.95/Happiest.app`; excluded from the release archive.

## 0.2.94 — 2026-12-12 (synced)

- Fixed Space shortcuts being ignored while an Agent terminal or text editor has focus. The input guard previously accepted only Command chords inside terminals, blocking the default Option+Tab preview and Control+number navigation. Configured Space bindings now work from those surfaces while ordinary terminal keys, input composition, and modal interactions retain their behavior.
- Checks: `npm run build` (includes rules and TypeScript checks); `node scripts/test-space-shortcuts.mjs` in an isolated headless browser with Mac keyboard bindings. Covered terminal/editor forward and reverse preview, modifier-release commit, Escape/blur cancellation, numbered and previous-space navigation, composition, modal blocking, and ordinary Tab input. Restoring the old filter in memory made the test fail at terminal preview.
- Artifacts: 未打包 (not packaged), following the user's instruction to update versions and checks without rebuilding the Mac app or APK.

## 0.2.93 — 2026-12-12 (synced)

- Overleaf Agents can submit up to 20 files for deletion in one approval. The review shows every project path and its required reason. If execution stops partway, the review distinguishes deleted files, files to verify, and files the app did not attempt to delete.
- Checks. Frontend build and rule checks, 88 Rust tests, and the isolated Agent CLI test passed. The headless review test reproduced the missing batch view on 0.2.92 and passed in both themes on 0.2.93. The Mac signatures and universal Android APK version, package ID, and retained signer were verified.
- Artifacts `dist-mobile/releases/0.2.93/Happiest.app` and `dist-mobile/releases/0.2.93/Happiest-Android-arm64.apk`.

## 0.2.92 — 2026-12-12 (synced)

- Agents can propose deleting a project file for approval. Happiest checks the approved target against the live project tree and file contents before sending the delete request.
- The expanded Overleaf file manager supports browsing folders, deleting files and folders, and uploading local files by selecting or dropping them into the current folder. Uploads and deletions require confirmation. The empty editor shows Happiest × Overleaf branding.
- Checks. Frontend build and rules checks, 88 Rust tests, and the isolated Overleaf Agent CLI test passed. HTTPS and headless light and dark fixtures covered approval, changed targets, file selection, native drops, and the empty editor. Both Mac signatures and the universal ARM64 APK version, package ID, and retained signer were verified.
- Artifacts `dist-mobile/releases/0.2.92/Happiest.app` and `dist-mobile/releases/0.2.92/Happiest-Android-arm64.apk`.

## 0.2.91 — 2026-12-12 (synced)

- Overleaf's project instruction buttons use the system clipboard when copying from the file tree or the Overleaf menu, with a browser clipboard fallback.
- Checks. Frontend build and rules checks passed. Headless tests verified both copy entry points, successful copying when the WebView denies writes, and browser fallback and retry. Both Mac signatures and the universal ARM64 APK version, package ID and retained signer were verified.
- Artifacts `dist-mobile/releases/0.2.91/Happiest.app` and `dist-mobile/releases/0.2.91/Happiest-Android-arm64.apk`.

## 0.2.90 — 2026-12-12 (synced)

- The hidden Mac sidebar slides out during keyboard space preview and hides again on commit or cancel. The terminal switches when the shortcut is released.
- The collapsed title bar raises the session activity badge slightly beneath the window controls.
- Checks. Frontend build and rules checks passed. Headless light and dark fixtures verified title-bar spacing, keyboard preview, commit and cancel, and mouse reveal. Both Mac signatures and the universal ARM64 APK version, package ID and retained signer were verified.
- Artifacts `dist-mobile/releases/0.2.90/Happiest.app` and `dist-mobile/releases/0.2.90/Happiest-Android-arm64.apk`.

## 0.2.89 — 2026-12-12 (synced)

- When the Mac sidebar is hidden, the terminal title clears the native window controls. The compact session activity badge appears underneath them in the existing title bar. The sliding sidebar casts a shadow until pinned.
- Overleaf project search, Todos and Tied model settings, and the app's other single-select fields use a shared menu. The menus show selection and unavailable choices consistently and support keyboard navigation and touch.
- Checks. Frontend build and rules checks passed. Headless light and dark fixtures verified title-bar clearance, activity, sidebar shadow, project search, model selection and focus. An Android phone fixture verified menu fit and touch target height. Native button geometry was checked with AppKit in a background process. Both Mac signatures and the universal ARM64 APK version, package ID and retained signer were verified.
- Artifacts `dist-mobile/releases/0.2.89/Happiest.app` and `dist-mobile/releases/0.2.89/Happiest-Android-arm64.apk`.

## 0.2.88 — 2026-12-12 (synced)

- Tied checks the live Antigravity composer before staging an approved draft, so an unavailable or stale Hook state no longer blocks an empty, ready input. A busy pane or confirmation screen keeps the task queued. A staged task still waits for Enter. Antigravity Stop Hooks distinguish background work from foreground activity.
- On Mac the sidebar toggle hides the whole sidebar. Hovering at the left edge reveals the full sidebar over the terminal. Move away to hide it or pin it open. Resizing still supports the narrow rail. Android keeps its responsive sidebar and omits folding controls.
- Checks. Frontend build and rules checks, 86 Rust tests and isolated Mac–phone pairing passed. An isolated tmux fixture verified guarded staging with stale or missing activity and refusal while busy or waiting. Antigravity 1.5.29 accepted a staged draft in an isolated PTY without a model request. Headless desktop and Android HD fixtures verified the sidebar, and the Tied approval fixture verified staging and requeuing. Both Mac signatures and the universal ARM64 APK version, package ID and retained signer were verified.
- Artifacts `dist-mobile/releases/0.2.88/Happiest.app` and `dist-mobile/releases/0.2.88/Happiest-Android-arm64.apk`.

## 0.2.87 — 2026-12-11 (synced)

- Overleaf word diffs use stronger red and green highlights in the review and the side-by-side editor.
- Opening a machine from Machine overview shows its status and files in the same dialog. Back returns to the machine list and restores focus to the card. The session detail pane stays in place.
- Checks. Frontend build and rules checks and 85 Rust tests passed. Headless light and dark fixtures verified diff colors, same-dialog machine navigation, file browsing, Back, Escape and preservation of an open session detail pane. Both Mac signatures and the universal ARM64 APK version, package ID and retained signer were verified.
- Artifacts `dist-mobile/releases/0.2.87/Happiest.app` and `dist-mobile/releases/0.2.87/Happiest-Android-arm64.apk`.

## 0.2.86 — 2026-12-11 (synced)

- Overleaf review highlights individual changed words in both the diff and the side-by-side editor. The editor updates the highlights as the proposal changes.
- During PDF compilation, the compile button becomes a disabled spinner. Failure and previous-PDF notices are shown when compilation ends.
- The Todos island centers in the area to the left of an open right pane and returns to the middle of the window when the active session has no right pane.
- Checks. Frontend build and rules checks and 85 Rust tests passed. Headless light and dark fixtures verified English and Chinese word highlights, live proposal editing, the compile spinner and Todos positioning across session switches. Both Mac signatures and the universal ARM64 APK version, package ID and retained signer were verified.
- Artifacts `dist-mobile/releases/0.2.86/Happiest.app` and `dist-mobile/releases/0.2.86/Happiest-Android-arm64.apk`.

## 0.2.85 — 2026-12-11 (synced)

- Overleaf pane boundaries use the same subtle 1 px line as docked session details. Hovering, dragging, or keyboard focus highlights the line.
- Checks. Frontend build and rules checks passed. Headless tests in both themes verified divider color and width against the session detail panel and checked pointer and keyboard resizing. Both Mac signatures and the universal ARM64 APK version, package ID and retained signer were verified.
- Artifacts `dist-mobile/releases/0.2.85/Happiest.app` and `dist-mobile/releases/0.2.85/Happiest-Android-arm64.apk`.

## 0.2.84 — 2026-12-11 (synced)

- The Overleaf file tree and editor and the compiled PDF pane now use square corners and sit flush with the workbench. The workspace canvas fills the exposed area.
- The resize lines appear on hover, keyboard focus or during a drag. The invisible resize handles still respond to the mouse and arrow keys.
- Checks. Frontend build and rules checks and 85 Rust tests passed. Headless tests in both themes verified flush panels, the hover and drag indicators, keyboard resizing, and PDF/PNG previews. Both Mac signatures and the universal ARM64 APK version, package ID and retained signer were verified.
- Artifacts `dist-mobile/releases/0.2.84/Happiest.app` and `dist-mobile/releases/0.2.84/Happiest-Android-arm64.apk`.

## 0.2.83 — 2026-12-11 (synced)

- The Overleaf file tree opens project PDFs and PNGs in read-only tabs. PDFs support scrolling, page navigation and zoom alongside the compiled PDF. PNGs fit the available space.
- The file tree and editor share a rounded panel with the same radius as the compiled PDF pane.
- Checks. Frontend build and rules checks, 85 Rust tests, and isolated Mac–phone pairing passed. A TLS fixture verified authenticated file downloads. Headless light and dark tests verified both preview formats, independent PDF zoom, retry, file switching and matching corners. These tests used fixtures. Both Mac signatures and the universal ARM64 APK version, package ID and retained signer were verified.
- Artifacts `dist-mobile/releases/0.2.83/Happiest.app` and `dist-mobile/releases/0.2.83/Happiest-Android-arm64.apk`.

## 0.2.82 — 2026-12-11 (synced)

- The Overleaf file editor and editable proposal pane support Tab and Shift+Tab for indentation, plus Command+B, Command+I and Command+U for bold, emphasis and underline. With no selection, formatting shortcuts insert a LaTeX command with the cursor inside. The Shortcuts settings list the editor keys.
- Checks. Frontend build and rules checks, 84 Rust tests, and isolated Mac–phone pairing passed. Headless editor checks covered indent/outdent, formatting, undo, line comments, keyboard focus, and the read-only original in the proposal review. Both Mac signatures and the universal ARM64 APK version, package ID and retained signer were verified.
- Artifacts `dist-mobile/releases/0.2.82/Happiest.app` and `dist-mobile/releases/0.2.82/Happiest-Android-arm64.apk`.

## 0.2.81 — 2026-12-11 (synced)

- Overleaf project instructions and the Agent CLI context include a writing collaboration guide. It favors reading the surrounding draft, preserving the author's voice, starting with focused edits, and grouping consequential questions with a recommendation.
- Editing a proposed change opens two TeX editor panes. The original is read-only and the proposal is editable. Both soft-wrap long lines and use the same selection highlighting as the file editor. Fixed the active-line fill covering selected text. Ctrl+S or Command+S refreshes the review diff, which can then be approved separately.
- Checks. Frontend build and rules checks, 84 Rust tests, and isolated Agent CLI and Mac–phone pairing passed. Headless Chinese and English tests verified both clipboard entry points, wrapping, selection contrast, read-only behavior, proposal editing, and explicit approval. Both Mac signatures and the universal ARM64 APK version, package ID and retained signer were verified.
- Artifacts `dist-mobile/releases/0.2.81/Happiest.app` and `dist-mobile/releases/0.2.81/Happiest-Android-arm64.apk`.

## 0.2.80 — 2026-12-11 (synced)

- Approved Overleaf uploads now go into the chosen folder. Uploads use temporary filenames in that folder and publish the approved names through Overleaf's conflict-checked rename operation. The report identifies a temporary file if finalizing its name could not be confirmed.
- Double-click rendered PDF content to jump to its source file, line and column. SyncTeX coordinates account for zoom and are sent with the identifiers of the displayed build.
- Checks. Frontend build and rules checks, 84 Rust tests, isolated Agent CLI and Mac–phone pairing passed. TLS fixtures verified target-folder multipart uploads, rename collisions, and build-specific SyncTeX requests. Headless light and dark flows verified an editor jump at multiple zoom levels. A live Overleaf account was not used. Both Mac signatures and the universal ARM64 APK version, package ID and retained signer were verified.
- Artifacts `dist-mobile/releases/0.2.80/Happiest.app` and `dist-mobile/releases/0.2.80/Happiest-Android-arm64.apk`.

## 0.2.79 — 2026-12-11 (synced)

- App scrollbars are transparent and occupy no layout space. The Overleaf PDF fits the full reader width and supports cursor-centered trackpad pinch zoom, with high-resolution redraw after the gesture.
- An Agent can propose up to 20 files in one Overleaf upload approval, with a 20 MiB batch limit. The dialog lists the destination, files and sizes. Approved files go into a new folder under the requested location, with per-file results if an upload is interrupted.
- Checks. Frontend build and rules checks, 84 Rust tests, and isolated Agent CLI and Mac–phone pairing passed. Headless checks verified full-width PDF rendering, zero-width scrollbars, pinch anchoring, and approving or rejecting a batch. Local TLS tests covered multipart bytes and partial failure. A physical trackpad and live Overleaf account were not used. Both Mac signatures and the universal ARM64 APK version, package ID and retained signer were verified.
- Artifacts `dist-mobile/releases/0.2.79/Happiest.app` and `dist-mobile/releases/0.2.79/Happiest-Android-arm64.apk`.

## 0.2.78 — 2026-12-11 (synced)

- Overleaf PDF uses a rounded continuous reader with floating controls for compilation, logs, paging and zoom. It preserves the current page and offset across zoom, resizing and PDF replacement, and keeps the previous PDF when compilation fails.
- The reader renders visible and nearby pages at display density. Automatic compilation batches confirmed source changes, and status checks reuse unchanged PDF output.
- The Overleaf menu labels its session-level action “Exit and revoke access”. Signing out of the plugin account revokes that account's grants.
- Checks. Frontend build and rules checks, 83 Rust tests, and isolated Agent CLI and Mac–phone pairing passed. Headless light and dark tests verified continuous scrolling, bounded page rendering, Retina canvas, position retention, automatic compilation, failure recovery, and exit. Both Mac signatures and the universal ARM64 APK version, package ID and retained signer were verified.
- Artifacts `dist-mobile/releases/0.2.78/Happiest.app` and `dist-mobile/releases/0.2.78/Happiest-Android-arm64.apk`.

## 0.2.77 — 2026-12-11 (synced)

- The Overleaf editor wraps long lines visually. Tabs have close buttons, closing the last tab keeps the editor empty across refreshes, and closing a tab preserves its draft in the current app.
- Copy project instructions from the file tree or the connected Overleaf menu and paste them into the Agent conversation. The new `context` command shows the session's authorized project, capabilities and approval requirement.
- Checks. Frontend build and rules checks, 83 Rust tests, the isolated Agent CLI and Mac–phone pairing passed. Headless checks verified wrapping, tab closure, draft recovery and copying Agent instructions. The wrap regression reproduced on 0.2.76. Both Mac signatures and the universal ARM64 APK version, package ID and retained signer were verified.
- Artifacts `dist-mobile/releases/0.2.77/Happiest.app` and `dist-mobile/releases/0.2.77/Happiest-Android-arm64.apk`.

## 0.2.76 — 2026-12-11 (synced)

- Overleaf uses the existing Cookie connection for both live editing and approved Agent text changes. Removed the Git write integration, token setting and native Git dependency.
- The approval dialog shows the Agent's explanation and paragraph diffs. Edit a paragraph to update its diff, then confirm it individually or confirm all remaining paragraphs. Approval checks the live version, and uncertain results can be verified without sending the change again. File creation, deletion, renaming and uploads use the Overleaf website.
- Checks. Frontend build and rules checks, 83 Rust tests, the isolated Agent CLI and Mac–phone pairing passed. Local TLS and WebSocket tests verified partial approval, stale-version protection, undo, uncertain receipts and UTF-16 edits. Headless light and dark workflows verified edited and partial approvals, plus Ctrl+S and Retina PDF rendering. The approval regression test reproduced on 0.2.75. A live Overleaf account was not used. Both Mac signatures and the universal ARM64 APK version, package ID and retained signer were verified.
- Artifacts `dist-mobile/releases/0.2.76/Happiest.app` and `dist-mobile/releases/0.2.76/Happiest-Android-arm64.apk`.

## 0.2.75 — 2026-12-11 (synced)

- Overleaf now supports live editing and collaborator cursors with Cookie access. Local edits sync automatically. Press Ctrl+S or Command+S to confirm pending edits and recompile the PDF. Overlapping edits keep the draft for review. Documents with tracked changes stay read-only in live mode, and Agent approval writes continue to use Git.
- PDF previews render at the display's pixel density while keeping their on-screen size, zoom and reading position.
- Checks. Frontend and rules checks, 85 Rust tests, the isolated Agent CLI test and Mac–phone pairing passed. Local TLS and WebSocket fixtures covered Cookie handshake, Unicode edits, collaborator updates, stale revisions and revocation. Headless checks verified typing sync, cursor markers, save-before-compile and a 2× PDF canvas. The Mac bundles and universal Android APK passed version and signature checks. Live Overleaf Cloud collaboration was not tested with a real account.
- Artifacts `dist-mobile/releases/0.2.75/Happiest.app` and `dist-mobile/releases/0.2.75/Happiest-Android-arm64.apk`.

## 0.2.74 — 2026-12-11 (synced)

- Overleaf's file tree shows nested folders and supports expanding and collapsing all folders. Empty folders are shown when present in the project export. The TeX editor now uses the active light or dark theme for syntax, selections, line numbers and search.
- Fixed Overleaf compile request validation and PDF build downloads. The app preserves the Cloud compile URL prefix and retries the same build through Overleaf when the PDF URL is unavailable. Compile and PDF download errors are identified separately.
- Checks. Frontend and rules checks, 83 Rust tests and the isolated Mac–phone pairing test passed. Headless checks covered both editor themes, the nested tree and PDF rendering. A TLS fixture verified the compile payload and recovery from two PDF 404 responses. Both Mac bundles and the Android ARM64 APK passed version and signature verification.
- Artifacts `dist-mobile/releases/0.2.74/Happiest.app` and `dist-mobile/releases/0.2.74/Happiest-Android-arm64.apk`.

## 0.2.73 — 2026-12-11 (synced)

- Connect to Overleaf with a browser session cookie. Cookie access supports reading source, compiling, viewing PDF and opening the original project for editing. An optional Overleaf Git token enables in-app approved writes when Git is available.
- Git uses the project's advertised default branch. Projects using `main` can open and receive approved writes. If Git cannot connect, Happiest opens the project using Cookie access.
- The project chooser filters by name or project ID and supports keyboard selection. A single connected account is selected automatically.
- Checks. Frontend and rule checks, 82 Rust tests, and the isolated Agent CLI test passed. A TLS fixture verified Cookie source download. An isolated Git repository verified writes to `main`. Headless checks covered Cookie connection, searching, keyboard selection and opening the read-only project in the browser. The Mac bundles and Android ARM64 APK passed version and signature verification.
- Artifacts `dist-mobile/releases/0.2.73/Happiest.app` and `dist-mobile/releases/0.2.73/Happiest-Android-arm64.apk`.

## 0.2.72 — 2026-12-11 (synced)

- Opening a page in the external browser closes the corresponding Happiest preview after the system accepts the link. This applies to the right panel and standalone windows. If opening fails, the preview stays open and shows the error.
- The Mac bundle includes the Overleaf plugin from 0.2.71 and links OpenSSL statically, so it does not need Homebrew libraries at runtime.
- Checks. The frontend build, 80 Rust tests, and isolated Mac–phone pairing passed. Headless regression checks covered both preview modes, successful and failed handoff, and keeping other previews available. Both Mac signatures and the universal Android ARM64 APK version, package ID and existing signature were verified.
- Artifacts `dist-mobile/releases/0.2.72/Happiest.app` and `dist-mobile/releases/0.2.72/Happiest-Android-arm64.apk`.

## 0.2.71 — 2026-12-11 (synced)

- Added Overleaf mode for local Mac sessions. Manually authorize a project, then use the Agent terminal, TeX file tree and editor, and PDF side by side. Same-project session switches preserve the draft and reading position.
- Agent suggestions require approval before any online write. The app checks the reviewed revision and online version, tracks unconfirmed writes, and protects undo against later collaborator changes. Account credentials stay in macOS Keychain.
- The first release uses Overleaf Git integration and an authenticated web session for online compilation. Overleaf Cloud and Server Pro compatibility still needs verification with an isolated real project.
- Checks. The frontend build and rules check, 80 Rust tests, isolated tmux CLI and Mac–phone pairing tests passed. An isolated Git project and HTTPS fixture covered version races, retry, shared compilation and stale PDF handling. The Git race regression fails without the exact-reference check. Headless verification covered both themes, layout resizing, approval rejection, same-project and different-project switches, and PDF position.
- Artifacts 未打包

## 0.2.70 — 2026-12-10 (synced)

- Docked web previews follow their Space. Returning to a Space restores its page. Floating windows remain available across Spaces. Docking one replaces the visible page in the focused Space, where the previous page remains available in Open Pages.
- Tied approvals for Antigravity check the target tmux pane and fill the task without submitting it. If the pane cannot accept a paste, the task remains in the inbox.
- Mac restores the workbenches that were open at exit. Upgrading also removes the obsolete blank main window that could appear alongside the only saved workbench.
- Checks. The frontend build, 72 Rust unit tests, and isolated tmux and paired-phone tests passed. Headless checks covered Space swipes, docking, and Tied approval with and without a ready Antigravity pane. The personal Mac app, ad-hoc release app, and universal Android ARM64 APK passed version and signature verification.
- Artifacts `dist-mobile/releases/0.2.70/Happiest.app` and `dist-mobile/releases/0.2.70/Happiest-Android-arm64.apk`.

## 0.2.69 — 2026-12-10 (synced)

- Fixed reopening links from Open Pages. Saved forwarded pages recover their tunnel and refresh the local port. A missing native preview can be reopened in the right panel.
- Floating browser windows can be restored from any workbench. Moving one to the right targets the focused or most recently focused workbench.
- Fixed Mac sidebar horizontal Space swipes by routing native gesture phases to the workbench receiving the gesture. The sidebar can also complete a swipe when native phases are unavailable.
- Session Outputs entries can be removed without changing the original files or pages.
- Checks. The frontend build, 69 Rust tests, six Skills helper tests and the multi-window sync suite passed. Headless checks covered web recovery, renewed forwards, two workbenches, both swipe paths, Android touch switching, and history removal on Mac and Android. The personal Mac app, ad-hoc release bundle and universal Android APK passed signature verification.
- Artifacts `dist-mobile/releases/0.2.69/Happiest.app` and `dist-mobile/releases/0.2.69/Happiest-Android-arm64.apk`.

## 0.2.68 — 2026-12-10 (synced)

- Skills shows the library and target versions from `SKILL.md`. Sync keeps the clearly newest managed copy and leaves ambiguous changes for review.
- Session Outputs shows the page title after a Happiest preview obtains it, with the address underneath. Existing entries gain a title the next time the page is previewed.
- Checks. Frontend build, 69 Rust tests, six Skills helper tests, and the multi-window sync suite passed. Headless checks covered the Skills version and conflict UI, title persistence, and both right-side and floating preview title events. Offscreen WebKit returned the title with non-ASCII text.
- Artifacts 未打包

## 0.2.67 — 2026-12-10 (synced)

- Fixed right-side web previews in secondary Mac windows. A floating preview now returns to the workbench that opened it, another open workbench if that one closed, or a new workbench if none are open. Open pages are saved per workbench.
- Checks. The frontend build and 68 Rust tests passed. The secondary-window regression failed before the fix. A headless workbench exercised opening and docking in both windows, and opening a new workbench with a docked page. The personal Mac app, ad-hoc Mac release bundle and universal Android APK passed signature verification.
- Artifacts `dist-mobile/releases/0.2.67/Happiest.app` and `dist-mobile/releases/0.2.67/Happiest-Android-arm64.apk`.

## 0.2.66 — 2026-12-10 (synced)

- Session Outputs lists the web pages, files and folders opened in Happiest on this device. Switch between the current session and its Tied group. Group entries identify the member who opened them. Icons distinguish web pages, folders and file types.
- Open a history entry to return to its preview. Forwarded links reuse the machine and original address. The file check removes paths confirmed missing and keeps records when checks fail.
- Checks. The frontend build, 66 Rust tests, and the isolated Mac–Android pairing integration passed. Desktop and Android headless checks covered recording, reopening, reloading, Tied scope and removal of missing files. The personal Mac app, ad-hoc Mac release bundle and universal Android APK passed signature verification.
- Artifacts `dist-mobile/releases/0.2.66/Happiest.app` and `dist-mobile/releases/0.2.66/Happiest-Android-arm64.apk`.

## 0.2.65 — 2026-12-10 (synced)

- Fixed Antigravity Tied approval delivery failures and wrong-session jumping on Tied approval:
  - Root cause: (1) During Tied approval (`src/main.tsx`), `selectSession` opened the target with `verify=true` and `viewOnly=latest.attached`; when the target session was attached in another window (async eviction) or previously viewed read-only, approval opened read-only and failed with "请先取得目标终端的输入权限". (2) `openTerminal` recorded `paneSpace` from stale `sharedSpacesRef.current.active` instead of the session's actual space, so approving a Tied task across spaces wrote the target into the old space's `deckLayout`, left the target space pointing at its previous session, and the space-restore effect immediately switched the pane away from the approved target to the previous session in that Tied group.
  - Fix: `openTerminal` now derives `paneSpace` from `sessionSpace(sharedSpacesRef.current, key)` for sessions; `selectSession` accepts `takeControl` so Tied approval always acquires writable control (`viewOnly=false, verify=false, forceClaim=true`) and targets the destination space's focused slot while preserving the previous space's saved layout; raised `canPaste` wait deadline from 1.8 s to 3.5 s.
- Fixed bottom-left **Session Activity** (`openSidebarActivity`) jumping to the wrong session and losing the previous space's active session:
  - Non-exited cross-space jumps now expand the Tied group and route through `pendingTodoJump` + `focusSpace`, preserving the departing space's `deckLayout` and `lastSpaceSession` so switching back restores it identically. Exited sessions preserve existing behavior (open details) without clobbering the old space's layout.
- Removed the **Resume conversation** (继续历史会话) and **Detach session** (分离会话) buttons from the terminal header (`src/main.tsx`), deleted the unused `src/mac-terminal-shortcuts.tsx`, and removed the unused `resume` shortcut from `src/workbench-shortcuts.tsx`.
- Checks: `npm run build` (including `check:rules`), `cargo test --lib` (65 passed, 21 ignored), isolated `agy` tmux/PTY + `@xterm/xterm` probes verifying `\e[?2004h` (~8–22 ms) and multi-line Chinese `tied_paste` before and after a full turn, headless Playwright E2E verifying header button/shortcut removal, cross-space activity jump into a collapsed Tied group, and Space A session restoration, with dark and light screenshots in `dist-mobile/releases/0.2.65/screenshots/`. Both Mac app (ad-hoc signed) and universal ARM64 APK (`dev.happiest.prototype`, versionCode 2065, existing signing certificate) passed signature verification.
- Artifacts: `dist-mobile/releases/0.2.65/Happiest.app`, `dist-mobile/releases/0.2.65/Happiest-Android-arm64.apk`.

## 0.2.64 — 2026-12-10 (synced)

- Separated personal Mac signing from Git Sync packaging. Personal builds retain the same signing identity across updates. Git Sync continues to publish the ad-hoc Mac bundle.
- Checks. The frontend build and 65 Rust tests passed. Two personal versions shared the same designated requirement. The public Mac bundle verified as ad-hoc and the universal Android APK retained its existing package ID and signing key.
- Artifacts `dist-mobile/releases/0.2.64/Happiest.app` and `dist-mobile/releases/0.2.64/Happiest-Android-arm64.apk`.

## 0.2.63 — 2026-12-10 (synced)

- Recovered missing Tied → External settings during Mac and Android sync. Older snapshots could have the same Tied group revision as the Mac while omitting its public name, description, liaison and bridges. Both sides now fill the missing profile at that revision. An explicitly cleared profile stays cleared.
- Checks. The Rust and frontend regressions failed on 0.2.62 and passed with the fix. A redacted replay of the affected snapshots and a headless Android settings view showed the restored profile. Frontend build, 65 Rust tests, the isolated paired-phone integration, and both package signatures passed. A physical Android device was outside this verification.
- Artifacts `dist-mobile/releases/0.2.63/Happiest.app` and `dist-mobile/releases/0.2.63/Happiest-Android-arm64.apk`.

## 0.2.62 — 2026-12-10 (synced)

- Mac and Android now sync Tied membership, roles, routes, shared tags, pinning and bridge settings from every Mac window. Previously only the main window published the workspace, and a legacy phone edit could drop the bridge profile. Open settings refresh while preserving fields being edited.
- Monitor, Tied duties and remote hosts use the settings stored on the group's machine. A phone can read and edit them through the paired Mac when the Mac has the connection.
- Checks: frontend build, 64 Rust tests, the isolated paired phone/Mac integration, multi-window sync and bridge tests passed. A headless settings test covered secondary-window publication, the phone relay and retained edits. The Mac and Android package signatures were verified. A physical Android device was outside this verification.
- Artifacts: `dist-mobile/releases/0.2.62/Happiest.app`, `dist-mobile/releases/0.2.62/Happiest-Android-arm64.apk`.

## 0.2.61 — 2026-12-10 (synced)

- Added Tied → External with a public group name and description, a liaison, and directional bridges. Tied settings use the same tabs, cards, and actions throughout. The collaboration canvas shows bridged groups with dashed nodes.
- Agents can send a task to `@group` and check delivery and completion. Happiest on Mac relays requests to the existing inbox. Each hop requires approval before filling the liaison's terminal, and the user presses Enter to submit. The inbox highlights possible paths, machine addresses, and credentials. Forwarding is limited to two hops after the initial delivery.
- Checks: frontend build, `cargo test --lib` (63 passed, 21 ignored), and the isolated Mac/phone terminal integration passed. Same-machine and loopback SSH fixtures covered direction, privacy, delivery and completion records, forwarding limits, revocation and helper upgrade. Risk and completion unit tests passed. Headless workbench checks exercised Mac and Android approval and captured light and dark settings, canvas, and inbox screenshots. The SSH fixture ran on macOS with a separate HOME. A standalone Linux machine and a physical Android device were outside this verification. Both package signatures passed.
- Artifacts: `dist-mobile/releases/0.2.61/Happiest.app`, `dist-mobile/releases/0.2.61/Happiest-Android-arm64.apk`. UI screenshots are in the same release's `screenshots/` directory.

## 0.2.60 — 2026-12-09 (synced)

- Markdown previews now render inline and block LaTeX with bundled KaTeX and fenced Mermaid diagrams in both themes. Mermaid previews are static and fall back to the source if rendering fails.
- Checks: frontend build and `cargo test --lib` (63 passed, 21 ignored) passed. Offscreen WKWebView and headless Chromium rendered equations, flowcharts and sequence diagrams. Chromium also verified fallback, narrow layout, theme changes, and preservation of ordinary code fences, tables and images. The Mac app and universal Android APK passed signature verification.
- Artifacts: `dist-mobile/releases/0.2.60/Happiest.app`, `dist-mobile/releases/0.2.60/Happiest-Android-arm64.apk`.

## 0.2.59 — 2026-12-09 (synced)

- When starting a session from a Tied member, enable **Join current Tied group** in the new session form and enter an optional role. Existing routes, membership and Monitor settings are retained. Joining a group through a paired Mac requires the Mac to be updated as well.
- Checks: frontend build and `cargo test --lib` (63 passed, 21 ignored) passed. A headless workbench verified that the switch starts off, submits the existing group and role, and saves the new member. An isolated helper test verified registration and cleanup after startup failure. The Mac app and universal Android APK passed signature verification.
- Artifacts: `dist-mobile/releases/0.2.59/Happiest.app`, `dist-mobile/releases/0.2.59/Happiest-Android-arm64.apk`.

## 0.2.58 — 2026-12-09 (synced)

- Fixed Todos plans disappearing on Mac. The native watcher previously stored only one subscription for the whole app, so a secondary window could cancel the main window's stream. Local plan reads also waited for the writer to appear in that window's session list. Each window now owns its subscription and can load the saved local plan before session discovery. A window awaiting its first snapshot leaves the current phone snapshot available.
- Checks: the native subscription and headless UI regressions reproduced the failure on 0.2.56 and passed after the fix. Using a copy of the reported data, the island, all nine items for today, and future calendar plans rendered in single-window and multi-window tests. The main watcher also kept receiving updates after the secondary subscription closed. Frontend build, five Todos data tests, and `cargo test --lib` (63 passed, 21 ignored) passed. The Mac and Android signatures were verified.
- Artifacts: `dist-mobile/releases/0.2.58/Happiest.app`, `dist-mobile/releases/0.2.58/Happiest-Android-arm64.apk`.

## 0.2.57 — 2026-12-09 (synced)

- Linked folders open in the file browser. On a Mac, a local folder can be opened directly in Finder. File links retain their previews and external app action.
- Terminal links support directory paths with trailing slashes and resolve `~/` on the session's machine.
- Checks: frontend build, `cargo test --lib` (62 passed, 21 ignored), and the local SFTP path integration test passed. Headless checks covered directory link parsing, Finder command routing, file previews, and SSH and paired Android browsing. The Mac app and Android APK signatures passed verification.
- Artifacts: `dist-mobile/releases/0.2.57/Happiest.app`, `dist-mobile/releases/0.2.57/Happiest-Android-arm64.apk`.

## 0.2.56 — 2026-12-09 (synced)

- Fixed the Mac multi-window infinite sync loop (high idle CPU in 0.2.54) and isolated the active space per window and per device:
  - Added a loop-proof cross-window sync guard (`src/shared-sync.ts`) so remote updates applied from another window never write back to `localStorage` or re-broadcast, and identical serialized state never triggers `setState` or redundant writes. Removed the duplicate `window.addEventListener("storage")` listener in `src/multi-window.tsx` so cross-window sync uses only Tauri's `"shared-state-changed"` channel.
  - Removed `active` from shared `happiest.spaces` and from `lan-workspace.json` / LAN sync payloads (`src/spaces.ts`, `src/main.tsx`, `src-tauri/src/lan/workspace.rs`). Each Mac window and each phone now persists its own active space locally via `windowStorageKey("happiest.activeSpace")`, with one-time migration from legacy `happiest.spaces.active` and per-window fallback to `default` when a space is deleted. Switching spaces no longer bumps `updatedAt` or triggers cross-window/LAN sync.
  - Restricted `lan_host_workspace` polling to the primary window on Mac so secondary windows do not duplicate host workspace polling.
- Checks: `node scripts/test-multi-window-sync.mjs` (all 5 suites passed: zero echo on remote sync, no-op on identical writes/receives, `active` excluded from shared spaces & LAN sync, legacy migration & deleted-space fallback, `mergeWorkspaceTies` preserves local `active`), `npm run build` (including `check:rules`), `cargo test --lib` (62 passed, 21 ignored, including updated `lan::workspace` tests verifying `active` is omitted from serialized snapshots). Headless 2-window Playwright E2E verified 0 idle broadcasts, independent per-window active spaces, and immediate session rename sync with 0 echoes. Real 2-window 60 s idle CPU measurement on `Happiest.app` 0.2.56 dropped from ~105% (`happiest`) / ~110% + ~110% (`WebContent` ×2) in 0.2.54 to **avg 0.88%** (`happiest`, max 2.40%) / **avg 0.98%** (`WebContent-1`, max 5.00%) / **avg 2.10%** (`WebContent-2`, max 8.60%). Mac app and universal ARM64 APK passed signature verification (`dev.happiest.prototype`, versionCode 2056, existing signing certificate).
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.55 — 2026-12-09 (synced)

- Successful Mac and Android builds now keep the latest three Happiest cache directories per category and the latest five local release archives. Dependency caches stay in place. Cleanup skips a target that Cargo or rustc is using.
- Checks passed for the frontend build and `cargo test --lib` (62 passed, 21 ignored). Temporary-directory tests verified retention, preservation of dependency caches and symlinks, and skipping while a Cargo lock is held. A separate process check verified skipping when a compiler process has the target open. Both packaging hooks ran and the Mac app and Android APK signatures passed verification. The first cleanup increased available disk space by about 59 GiB.
- Artifacts: `dist-mobile/releases/0.2.55/Happiest.app`, `dist-mobile/releases/0.2.55/Happiest-Android-arm64.apk`.

## 0.2.54 — 2026-12-09 (synced)

- Added **Mac Multi-Window** support (Arc-style; Android layout and behavior unchanged):
  - Open new windows via **File → New Window** (`⌘⇧N`, customizable in Settings → Shortcuts). Each window independently manages its active space, selected sessions, split-pane layout/ratio, and sidebar collapsed/width state while sharing spaces, session titles/tags, pins, tied groups, todos, settings, and machines in real time.
  - Added a Rust-authoritative session ownership registry (`src-tauri/src/windows.rs`) broadcasting `owner-changed` across workbench windows and enforcing at most one desktop attachment per session across all windows. Non-owning panes show a blurred **SessionTakenOverlay** with **Show here** (在此处显示) and **Go to that window** (前往那个窗口), and sidebar rows show an **Other window** (其他窗口) badge.
  - Ownership transfers only on explicit user actions; when an owning window closes or releases a session, the most recently focused waiting window automatically takes over. Window bounds, spaces, and layouts are persisted to `windows.json` and restored on next launch; `lan-workspace.json` publishing is restricted to the primary window to prevent concurrent overwrites.
- Checks: `npm run build` (including `check:rules` with `src/main.tsx` within its line budget), `cargo test --lib` (62 passed, 21 ignored, including 4 new `windows::tests` ownership/handoff/restore tests and `single_desktop_attachment_per_session_evicts_previous_window`). Two-window headless Playwright E2E verified the **Other window** sidebar badge, preemption overlay, **Go to that window**, **Show here** swap, auto-takeover on owner close, and captured both dark and light overlay screenshots. Mac app and universal ARM64 APK passed signature verification. APK package ID `dev.happiest.prototype`, versionCode 2054, existing signing certificate.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.53 — 2026-12-09 (synced)

- Fixed GPU ownership display on PID-isolated container hosts (such as `IDS`):
  - Detected when `nvidia-smi --query-compute-apps` returns host PIDs absent from the container's `/proc`, and added a `/proc/<pid>/fd` (`/dev/nvidia<N>`) fallback over only the signed-in user's processes so active user GPU processes and their Happiest tmux sessions are still identified even across PID namespaces, with a clear status note explaining container PID isolation.
  - Always show the **Using X/Y GPUs** (我占用 X/Y 块 GPU) summary row in Machine Status and Machine Fleet cards on NVIDIA hosts even when `X` is `0` (accented when `> 0`, neutral when `0`), so users immediately see their current GPU count instead of an omitted line.
- Checks: `npm run build` (including `check:rules`), `cargo test --lib` (57 passed, 21 ignored, including updated `remote_status` container PID-isolation fallback test). Verified read-only snapshot collection on real servers `ids` (detected `gpu-pid-isolated=1`) and `ids_3` (0.73 s, matched active user training process). Headless Playwright checks passed. Mac app and universal ARM64 APK passed signature verification. APK package ID `dev.happiest.prototype`, versionCode 2053, existing signing certificate.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.52 — 2026-12-09 (synced)

- Machine status now shows which NVIDIA GPUs are currently occupied by the signed-in user: highlights those GPU cards with an accent indicator and lists each of the user's processes (sanitized & shortened command name, PID, and VRAM), while summarizing other users' or hidden processes as a count and total VRAM without exposing other usernames or command lines.
- Processes spawned inside a Happiest tmux session are matched via a single `tmux -L happiest-prototype list-panes` and `ps -eo user:64=,pid=,ppid=,args=` query in the existing SSH snapshot, showing the session name as a clickable pill that jumps directly to that session.
- Added a "Using X/Y GPUs" (我占用 X/Y 块 GPU) summary in both the Machine Fleet card and Machine Status overview when at least one GPU is occupied by the user, plus graceful notes when `nvidia-smi --query-compute-apps` is unsupported or when VRAM usage comes from isolated container PID namespaces.
- Checks: `npm run build` (including `check:rules`), `cargo test --lib` (57 passed, 21 ignored, including 3 `remote_status` unit tests covering my processes, others/hidden owners, Happiest session linking, unsupported compute-apps, container PID namespace isolation, and no-GPU hosts). Verified read-only snapshot collection on real 8-GPU servers `ids` (8× H100, 0.73 s) and `ids_3` (8× A100, 0.61 s, matched user GPU process + Happiest tmux panes). Headless Playwright checks verified fleet & overview summaries, session jump dispatch, and captured desktop dark, desktop light, and mobile screenshots. Mac app and universal ARM64 APK passed signature verification. APK package ID `dev.happiest.prototype`, versionCode 2052, existing signing certificate.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.51 — 2026-12-09 (synced)

- Added Settings → Skills. Keep a single library on the Mac, import existing Skills, and pick which machines and Agents receive each Skill over the existing SSH connection.
- Sync runs when a machine connects and can also be started manually. Happiest leaves unmanaged copies alone and lets the user resolve changes to managed copies by pulling them into the library or replacing them. Paired Android devices show the sync status.
- Checks: `npm run build`, `cargo test --lib` (55 passed, 21 ignored), and five Python checks passed. A separate loopback SSH test transferred and pulled back a Skill, and real Codex recognized the installed copy. Headless checks covered both Mac themes, narrow windows, and both Android layouts. The Mac app and Android APK signatures passed verification. A separate Linux target and logged-in Claude Code and Antigravity Skill loading remain unverified.
- Artifacts: `dist-mobile/releases/0.2.51/Happiest.app`, `dist-mobile/releases/0.2.51/Happiest-Android-arm64.apk`.

## 0.2.50 — 2026-12-09 (synced)

- Fixed live sessions being marked as exited on tmux 3.4. Session and file-context reads use printable, escaped fields, and a malformed Happiest row is reported as an error.
- Tied status and briefings use the compatible format. SSH now checks the remote machine's installed locales before selecting a UTF-8 locale.
- Checks: `npm run build` and `cargo test --lib` (55 passed, 20 ignored). Verified real tmux 3.0a, 3.4 and 3.8 output, loopback SSH discovery and reattachment on 3.4, Tied approval and delivery to an isolated pane, and missing-locale fallback. Model chats on WSL2 were outside this verification. Mac app and Android signatures verified.
- Artifacts: `dist-mobile/releases/0.2.50/Happiest.app`, `dist-mobile/releases/0.2.50/Happiest-Android-arm64.apk`.

## 0.2.49 — 2026-12-08 (synced)

- Markdown previews render images, including relative paths on the document's machine, web URLs, embedded image data, and HTML image tags. Unavailable images retain their alternative text.
- Checks: `npm run build` and `cargo test --lib` (52 passed, 20 ignored). A headless check verified rendering and file routing for local, SSH and paired Mac previews, including encoded paths and unavailable images. Mac app and Android signatures verified.
- Artifacts: `dist-mobile/releases/0.2.49/Happiest.app`, `dist-mobile/releases/0.2.49/Happiest-Android-arm64.apk`.

## 0.2.48 — 2026-12-08 (synced)

- The Todos composer shows the refresh icon while empty or whitespace-only and the paper plane when there is a message to send.
- Inline session links in mobile Todos fit within the text line height. Long names truncate, and tapping the link still opens the session.
- Checks: `npm run build` and `cargo test --lib` (52 passed, 20 ignored). Headless checks covered both composer actions, whitespace, clearing and failed sends, and inline link sizing, truncation and navigation in Android phone and HD layouts. Mac app and Android signatures verified.
- Artifacts: `dist-mobile/releases/0.2.48/Happiest.app`, `dist-mobile/releases/0.2.48/Happiest-Android-arm64.apk`.

## 0.2.47 — 2026-12-08 (synced)

- The Todos island fades and resizes smoothly between the time range and the task title. It follows the system's reduced-motion setting.
- The empty input line at the bottom of the Todos panel shows a caret. Click to type and send with the paper plane at the right or Enter. Android sends through its paired Mac to the Mac's current Todos writer.
- Checks: `npm run build` and `cargo test --lib` (52 passed, 20 ignored). Headless checks covered the transition, idle and focused caret, Mac and Android sending, and Android compatibility with an older Mac. LAN tests covered unauthorized devices and stale writer selections. Mac app and Android signatures verified.
- Artifacts: `dist-mobile/releases/0.2.47/Happiest.app`, `dist-mobile/releases/0.2.47/Happiest-Android-arm64.apk`.

## 0.2.46 — 2026-12-08 (synced)

- The Todos island shows the current or next item's time range and reveals its title on hover or keyboard focus.
- The Mac Todos panel has a one-line composer and a paper-plane button. Send a plan instruction or leave the field empty to request a regular update. Failed sends preserve the draft. The composer can also request the first plan.
- Checks: `npm run build`, `cargo test --lib` (52 passed, 20 ignored), and eight frontend unit tests passed. Headless checks verified the island, composer, keyboard submission and Android layouts. The local and loopback SSH integration test verified that the configured writer received the exact Chinese instruction and published a plan. Mac app and Android signatures verified.
- Artifacts: `dist-mobile/releases/0.2.46/Happiest.app`, `dist-mobile/releases/0.2.46/Happiest-Android-arm64.apk`.

## 0.2.45 — 2026-12-08 (synced)

- Fixed a false sign-in prompt in Todos when the Codex wrapper could not find Homebrew's Node.js in a Finder-launched app. Login checks and model calls now use the same CLI search path, and settings distinguish launch failures from a signed-out CLI.
- Checks: `npm run build` and `cargo test --lib` (52 passed, 20 ignored). Verified Codex 0.174.0 in an isolated PTY with a Finder-style PATH, and checked all four availability states in the settings UI. Mac app and Android signatures verified.
- Artifacts: `dist-mobile/releases/0.2.45/Happiest.app`, `dist-mobile/releases/0.2.45/Happiest-Android-arm64.apk`.

## 0.2.44 — 2026-12-08 (synced)

- Restored the 0.2.41 preview behavior. An overlapping docked page temporarily hides and returns in place when Todos closes.
- The Mac Todos panel again has a refresh button next to the date picker. It asks the configured Agent to update and reports whether the request was sent. The existing Todos icon is retained.
- Checks: `npm run build` and `cargo test --lib` (51 passed, 20 ignored). Headless checks verified update routing, pending and error states, preview restoration, standalone pinning, and desktop and Android layouts. Mac app and Android signatures verified.
- Artifacts: `dist-mobile/releases/0.2.44/Happiest.app`, `dist-mobile/releases/0.2.44/Happiest-Android-arm64.apk`.

## 0.2.43 — 2026-12-08 (synced)

- Todos opens in its usual position above the docked macOS web preview. Only the overlapping portion of the webpage is masked. The rest of the page stays visible and interactive, and pinned standalone browser windows keep their ordering.
- Checks: `npm run build` and `cargo test --lib` (51 passed, 20 ignored). Headless frontend checks covered overlay geometry, resizing, date navigation and Android layouts. An isolated macOS WebKit check verified the rounded native mask, click routing above and outside it, and clearing the mask. Mac app and Android signatures verified.
- Artifacts: `dist-mobile/releases/0.2.43/Happiest.app`, `dist-mobile/releases/0.2.43/Happiest-Android-arm64.apk`.

## 0.2.42 — 2026-12-07 (synced)

- The Todos panel moves left as needed to fit beside the right-hand web preview. Both remain visible and usable, including in narrow windows. Pinned standalone windows keep their ordering.
- Checks: `npm run build` and `cargo test --lib` (51 passed, 20 ignored). Headless checks verified narrow and wide windows, live resizing, date switching without a native preview hide or reload, Android layouts, and the standalone pin action. Mac app and Android signatures verified.
- Artifacts: `dist-mobile/releases/0.2.42/Happiest.app`, `dist-mobile/releases/0.2.42/Happiest-Android-arm64.apk`.

## 0.2.41 — 2026-12-07 (synced)

- Todos stays above the docked web preview. An overlapping page is temporarily hidden and returns in place when Todos closes. Pinned standalone browser windows keep their native ordering.
- Checks: `npm run build` and `cargo test --lib` (51 passed, 20 ignored). A headless app fixture verified clickable Todos controls, preview hiding and restoration with the same view ID, resizing, date switching, and the standalone pin action. Mac app and Android signatures verified.
- Artifacts: `dist-mobile/releases/0.2.41/Happiest.app`, `dist-mobile/releases/0.2.41/Happiest-Android-arm64.apk`.

## 0.2.40 — 2026-12-07 (synced)

- The top Todos island now uses pure black in dark mode and pure white in light mode, including on hover.
- Checks: `npm run build` and `cargo test --lib` (51 passed, 20 ignored). Headless checks verified exact island and panel colors, desktop hover, and the existing desktop and Android layouts. Mac app and Android signatures verified.
- Artifacts: `dist-mobile/releases/0.2.40/Happiest.app`, `dist-mobile/releases/0.2.40/Happiest-Android-arm64.apk`.

## 0.2.39 — 2026-12-07 (synced)

- Todos opens at the lower right in Android HD landscape for easier right-handed use. It stays centered in portrait and follows rotation while open.
- The Todos panel uses a pure black background in dark mode and pure white in light mode.
- Checks: `npm run build`, `cargo test --lib` (51 passed, 20 ignored), and five Todos frontend tests passed. Headless checks verified both backgrounds, HD rotation, placement at 80% scale, and date navigation and dismissal. Mac app and Android signatures verified.
- Artifacts: `dist-mobile/releases/0.2.39/Happiest.app`, `dist-mobile/releases/0.2.39/Happiest-Android-arm64.apk`.

## 0.2.38 — 2026-12-07 (synced)

- Todos opens directly to the plan, with Today, Tomorrow and 2 weeks as its only top controls. Click outside or press Escape to dismiss it.
- Date changes slide in sequence and respect reduced motion. The full preface and afterword scroll with the plan. Use the Todos plugin settings to request an update.
- Checks: `npm run build`, `cargo test --lib` (51 passed, 20 ignored), the paired-phone terminal integration test, and eight frontend tests. Headless checks covered date transitions, reduced motion, full notes, date drilldown and dismissal across desktop, Android phone and HD layouts. Mac app and Android signatures verified.
- Artifacts: `dist-mobile/releases/0.2.38/Happiest.app`, `dist-mobile/releases/0.2.38/Happiest-Android-arm64.apk`.

## 0.2.37 — 2026-12-07 (synced)

- Android automatically follows Todos from its paired Mac, including plans collected from a writer session on an SSH machine. The Mac manages the writer and update settings.
- Android keeps the last synced plan while offline. The cache belongs to the pairing and is cleared on unpair. Turning off Todos on the Mac hides its entry on the phone.
- Checks: `npm run build`, `cargo test --lib` (51 passed, 20 ignored), including the paired TLS stream, disabled-state publication, and cache identity tests. Eight frontend tests passed. On the signed Android APK, a headless emulator and TLS Mac fixture verified first sync, live changes, disabling, reconnect and cached viewing after an offline restart. Mac app and Android signatures verified.
- Artifacts: `dist-mobile/releases/0.2.37/Happiest.app`, `dist-mobile/releases/0.2.37/Happiest-Android-arm64.apk`.

## 0.2.36 — 2026-12-07 (synced)

- Todos adds Today, Tomorrow and a rolling 14-day view. Tomorrow opens with its first task expanded. The overview shows daily summaries and opens dated details with a return to the previous scroll position.
- `happiest-todos` v2 writes dated plans and receives the app's local date and preview range in update prompts. Legacy day-only writes preserve other dates and stable completion IDs.
- Checks: `npm run build`, `cargo test --lib` (50 passed, 20 ignored), 8 frontend tests and 5 helper tests. Verified the helper in an isolated PTY, the update date range in local and loopback SSH writer tests, and the date views, drilldown, saved legacy plan and future Tied links in headless desktop, Android phone and HD layouts.
- Artifacts: `dist-mobile/releases/0.2.36/Happiest.app`, `dist-mobile/releases/0.2.36/Happiest-Android-arm64.apk`.

## 0.2.35 — 2026-12-07 (synced)

- The Todos island shows the current or next task title directly, including on narrow screens.
- Long action text, time labels and session links wrap within the timeline cards. The expanded timeline scrolls vertically only.
- Checks: `npm run build`, `cargo test --lib` (50 passed, 20 ignored), and 7 frontend tests. Reproduced horizontal overflow with long links before the fix. Verified wrapping and vertical-only scrolling in WKWebView and in headless desktop, narrow Android and HD layouts.
- Artifacts: `dist-mobile/releases/0.2.35/Happiest.app`, `dist-mobile/releases/0.2.35/Happiest-Android-arm64.apk`.

## 0.2.34 — 2026-12-07 (synced)

- The Todos timeline keeps scrolling while the scrollbar is fully hidden and takes up no width.
- The Todos island shows the schedule summary without the completion fraction. Narrow layouts show the status dot and Todos label.
- Checks: `npm run build`, `cargo test --lib` (50 passed, 20 ignored), and 7 frontend tests. Background Chromium covered desktop, Android phone and HD layouts. An isolated WKWebView confirmed scrolling with zero scrollbar width.
- Artifacts: `dist-mobile/releases/0.2.34/Happiest.app`, `dist-mobile/releases/0.2.34/Happiest-Android-arm64.apk`.

## 0.2.33 — 2026-12-07 (synced)

- Todos and Dia browser use the same plugin list and detail navigation. The writer picker starts with `personal` and searches across session names, spaces, machines and tags.
- Todos is read-only in the panel. The current time slot expands by default. The preface and afterword stay in place while the timeline scrolls, and long notes can be read in the same scrolling area. Completion recorded by the writer appears as a status icon.
- Session and Tied links appear inline with Agent logos and show details on hover.
- Checks: `npm run build` (including rules), `cargo test --lib` (50 passed, 20 ignored), and the Todos and activity frontend tests. Headless light, dark, phone and HD checks covered writer search, fixed notes, current-slot expansion, read-only status and inline jumps.
- Artifacts: `dist-mobile/releases/0.2.33/Happiest.app`, `dist-mobile/releases/0.2.33/Happiest-Android-arm64.apk`.

## 0.2.32 — 2026-12-07 (synced)

- Added Todos under **Settings → Plugins**. The top island shows progress across spaces. Open it for the timeline, notes, checkmarks, and jumps to sessions or Tied groups. Android uses a bottom sheet.
- Choose an existing writer session, ask it to update on demand, or set a daily time while Happiest is running. The versioned `happiest-todos` command validates and replaces the timeline while retaining completion state by item ID. Local and SSH writes refresh through notifications.
- Exact references resolve directly. Optional Claude Haiku 5.5 and GPT-6 Luna use the signed-in local CLI to suggest links and cache results. Dates are display labels.
- Checks: `npm run build` and rules check, `cargo test --lib` (50 passed, 20 ignored), 4 Todos TypeScript tests, 3 Python helper tests, and the isolated local/loopback SSH writer integration. Both local model CLIs and the helper passed isolated PTY checks. Background screenshots covered light, dark, narrow, stacked, Android phone and HD. The signed Android APK passed a headless emulator test with a simulated paired Mac over TLS. Mac signature and universal ARM64 APK package, versionCode 2032, and signing certificate verified.
- Artifacts: `dist-mobile/releases/0.2.32/Happiest.app`, `dist-mobile/releases/0.2.32/Happiest-Android-arm64.apk`.

## 0.2.31 — 2026-12-07 (synced)

- Read completion notices disappear from session activity and its preview immediately. The entry hides when there is no unread notice or active session. Waiting appears once as a live state.
- Stacked terminal panes have separate rounded borders, with a theme-colored outline around the focused pane. In both sidebar layouts, the other open session has a subtler highlight.
- Checks: `npm run build` (including `check:rules`), `node --test scripts/sidebar-activity.test.mjs` (3 passed), and `cargo test --lib` (50 passed, 19 ignored). Headless light and dark screenshots covered single-pane mode, both split focus states, and both sidebar layouts. Verified dismissal through opening a session, marking all as read, and a completion arriving in the viewed session. Verified the Mac signature and the ARM64 APK package `dev.happiest.prototype`, versionCode 2031, and signature.
- Artifacts: `dist-mobile/releases/0.2.31/Happiest.app`, `dist-mobile/releases/0.2.31/Happiest-Android-arm64.apk`.

## 0.2.30 — 2026-12-07 (synced)

- On Mac and Android HD, each space can use one full-size terminal or two stacked terminals. Each space remembers the sessions, active pane and divider position. Select or drag a session into a pane and use the Shortcuts settings to customize the layout and pane controls.
- Shortened settings descriptions and added the Happiest screen review checklist to DESIGN.md.
- Checks: `npm run build`, `cargo test --lib` (50 passed, 19 ignored) and the isolated paired-phone integration test, including OSC 52 relay bytes. Background browser verification covered separate pane input and output, divider dragging, restoring both panes after space changes and reload, and single-pane fallback in a short window. Mac signature and universal ARM64 APK package, version 2030 and signature verified.
- Artifacts: `dist-mobile/releases/0.2.30/Happiest.app`, `dist-mobile/releases/0.2.30/Happiest-Android-arm64.apk`.

## 0.2.29 — 2026-12-07 (synced)

- Added an editable Shortcuts settings page with conflict detection and reset. New Session and space and session navigation have platform defaults. Terminal shortcuts respect the terminal keyboard scope.
- Copy recent terminal context from the context menu. OSC 52 clipboard writes are on by default and can be turned off in General settings.
- Checks: `npm run build` and `cargo test --lib` (49 passed, 19 ignored). Verified OSC 52 output from tmux and Vim in an isolated PTY and over loopback OpenSSH. Browser verification on 0.2.30 covered keyboard dispatch while xterm was focused, context copy, and rejection of clipboard queries. Mac signature and universal ARM64 APK package, version 2029 and signature verified.
- Artifacts: `dist-mobile/releases/0.2.29/Happiest.app`, `dist-mobile/releases/0.2.29/Happiest-Android-arm64.apk`.

## 0.2.28 — 2026-12-07 (synced)

- Change the address or display name of a paired Mac from the phone. The new address must pass the existing certificate and device-token checks before being saved.
- Tied team, status and send show shorter output and a final next-step line. Add `--json` for a structured response.
- Checks: `npm run build`, `cargo test --lib` (49 passed, 19 ignored), the isolated paired-phone integration test and the Tied output test. An Android emulator running 0.2.30 verified the address change, rejection of a different Mac certificate, and retention of the working address. Mac signature and universal ARM64 APK package, version 2028 and signature verified.
- Artifacts: `dist-mobile/releases/0.2.28/Happiest.app`, `dist-mobile/releases/0.2.28/Happiest-Android-arm64.apk`.

## 0.2.27 — 2026-12-07 (synced)

- **Settings → General → Insert paths after dropping files** fills the same session's input with safely quoted paths after a successful drop. Upload only is the default.
- The Mac web preview can pick an element and show its selector, HTML and key computed styles for copying or inserting into the current agent session.
- Refined compact activity controls, completion colors, and machine action alignment. Reading a session keeps its event in history and removes it from the notification count and preview.
- Checks: `npm run build`, `cargo test --lib` (49 passed, 19 ignored), and the isolated paired-phone integration test. Background browser fixtures covered file drop, disconnect feedback, activity acknowledgement and element picking. Verified special-character round trips in zsh and picker isolation in WKWebView. Mac and ARM64 APK version and signatures verified, Android package `dev.happiest.prototype`, versionCode 2027.
- Artifacts: `dist-mobile/releases/0.2.27/Happiest.app`, `dist-mobile/releases/0.2.27/Happiest-Android-arm64.apk`.

## 0.2.26 — 2026-12-07 (synced)

- Mac can search OpenSSH aliases from `~/.ssh/config` and its includes, and use resolved host, port, user and jump settings. Removed machines can be restored explicitly.
- Connection now verifies the fingerprints before showing login fields and checks macOS `known_hosts`. Added SSH keyboard-interactive prompts with one-time answers.
- SSH machines can opt out of startup reconnect. Saved session metadata is available in the sidebar while waiting to connect.
- Checks: `npm run build` and `cargo test --lib` (49 passed, 19 ignored), including config includes and known host key changes or revocation. A background browser fixture exercised SSH selection and fingerprint-first login. Mac and ARM64 APK version and signatures verified, Android package `dev.happiest.prototype`, versionCode 2026.
- Artifacts: `dist-mobile/releases/0.2.26/Happiest.app`, `dist-mobile/releases/0.2.26/Happiest-Android-arm64.apk`.

## 0.2.25 — 2026-12-07 (synced)

- The terminal warns when disconnected input is unavailable. If a write fails after it was attempted, it asks you to check the terminal before entering the input again.
- Checks: `npm run build` and `cargo test --lib` (47 passed, 19 ignored). Mac and ARM64 APK version and signatures verified, Android package `dev.happiest.prototype`, versionCode 2025.
- Artifacts: `dist-mobile/releases/0.2.25/Happiest.app`, `dist-mobile/releases/0.2.25/Happiest-Android-arm64.apk`.

## 0.2.24 — 2026-12-07 (synced)

- Added waiting reasons for CLI approval, answers and supported sign-in screens. The activity list keeps recent events after they are read.
- The current foreground session is read automatically. Session actions include **Mark as unread** and **Mute session**, and machine settings also support muting. The Mac Dock counts unmuted unread sessions.
- Checks: `npm run build`, `cargo test --lib` (47 passed, 19 ignored), and an isolated Claude/OSC 7501 test with tmux 3.8. Mac and ARM64 APK version and signatures verified, Android package `dev.happiest.prototype`, versionCode 2024.
- Artifacts: `dist-mobile/releases/0.2.24/Happiest.app`, `dist-mobile/releases/0.2.24/Happiest-Android-arm64.apk`.

## 0.2.23 — 2026-12-07 (synced)

- Connection and session launch disable immediately and delay the spinner. The stacked labels keep the button width stable. Fast file operations skip the loading text.
- Machine and Tied remote host fingerprint confirmations share a security notice and confirmation styling.
- Checks: `npm run build`, `cargo test --lib` (47 passed, 19 ignored), and background screenshots of the new session form in both themes. Mac and ARM64 APK version and signatures verified, Android package `dev.happiest.prototype`, versionCode 2023.
- Artifacts: `dist-mobile/releases/0.2.23/Happiest.app`, `dist-mobile/releases/0.2.23/Happiest-Android-arm64.apk`.

## 0.2.22 — 2026-12-07 (synced)

- Added development rules for targeted regression tests, background UI verification, and recording real CLI launch results.
- Builds now reject additional hardcoded CSS colors and growth beyond the current main workbench's line limit.
- Checks: `npm run build`, `cargo test --lib` (47 passed, 19 ignored), isolated interactive starts of Claude Code 2.1.337, Codex 0.174.0, and Antigravity 1.5.25. A scratch copy verified both rule violations are rejected. Mac and ARM64 APK version and signatures verified, Android package `dev.happiest.prototype`, versionCode 2022.
- Artifacts: `dist-mobile/releases/0.2.22/Happiest.app`, `dist-mobile/releases/0.2.22/Happiest-Android-arm64.apk`.

## 0.2.21 — 2026-12-07 (synced)

- Fixed Finder drag-and-drop on macOS failing with "无法确认拖入的文件，请重新拖入。" (Unable to confirm dropped files):
  - **Root causes identified in Tauri 2.12.7**: (1) `tauri::manager::window::on_window_event` emits `tauri://drag-drop` to JS *before* running the app's `.on_window_event` closure, so `drop_session_files` could run before `AppState.file_drop` was written; (2) after opening a Web Preview (`add_child`), `window.is_webview_window()` becomes `false` and Tauri switches to `emit_to_window`, which `getCurrentWebview().onDragDropEvent` does not receive; (3) the single receipt slot and dual independent frontend listeners could collide or overwrite receipts.
  - **Fix**: Replaced frontend path echoing with Rust-issued single-use drop tokens (`FileDropReceipts`, 30 s TTL, up to 32 concurrent receipts). On `WindowEvent::DragDrop::Drop`, Rust records the OS paths first and then emits a custom `happiest-file-drag` event directly to `EventTarget::webview("main")` carrying only `{ id, position, names }`; `drop_session_files` now accepts only `dropId` and consumes the token once, preserving the security guarantee that frontend code cannot supply arbitrary local paths.
  - Consolidated `useSessionFileDrop` into a single shared webview listener with priority-ordered single-dispatch (topmost open modal dialog wins over the terminal area) so each drop is handled at most once, including after Web Preview is opened.
- Checks: `npm run build`, `cargo test --lib` (47 passed, 19 ignored, including new `file_drop_tests::receipts_are_single_use_expire_and_reject_unknown_ids` unit test covering single-use, 30 s expiration, unknown IDs, and non-overwriting concurrent drops). Browser fixtures verified modal and terminal `happiest-file-drag` single-dispatch with `dropId` only (note: live Finder GUI drag-and-drop in the user's running desktop `Happiest.app` was not automated to avoid hijacking the active desktop session; ready for user Finder check after relaunching `0.2.21`). Mac app and universal ARM64 APK passed signature verification. APK package ID `dev.happiest.prototype`, versionCode 2021, existing signing certificate.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.20 — 2026-12-06 (synced)

- Added an **About** (关于) tab in Settings showing the Happiest logo, synced version number, one-sentence summary, and developer credit (**Xiaohao**).
- Fixed file drag-and-drop in the **Add files** dialog not reacting on macOS: switched `useSessionFileDrop` to `getCurrentWebview().onDragDropEvent`, replaced fragile `document.elementFromPoint` hit-testing with direct `getBoundingClientRect()` matching across the drop zone and open Add files dialog (with high-DPI fallback), removed the stale `hasFiles` gate on hover when `enter` was missed or empty, and added `onDragEnter` for HTML5 drag-and-drop.
- Checks: `npm run build`, `cargo test --lib` (46 passed, 19 ignored). Browser fixtures verified the About tab (logo, `v0.2.20`, `Xiaohao`, summary) and native Tauri `drag-over` / `drag-drop` hover highlight and `drop_session_files` dispatch in the Add files dialog. Mac app and universal ARM64 APK passed signature verification. APK package ID `dev.happiest.prototype`, versionCode 2020, existing signing certificate.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.19 — 2026-12-06 (synced)

- Fixed Claude Code anonymous temporary sessions exiting immediately on newer CLI builds by removing the print-only `--no-session-persistence` flag in interactive mode; instead, auto-created `/tmp/happiest-anon-*` directories are purged cleanly on exit via `claude purge -y` (removing transcripts, history, and `~/.claude.json` project entries while leaving custom directories untouched), and the dialog hint reminds users to pick **Yes** on the first-time folder trust check.
- Fixed Codex anonymous temporary sessions triggering the shared daemon's **incompatible feature settings** prompt by detecting and passing `--no-daemon` when supported (and skipping conflicting `features.*` overrides on older Codex builds that lack `--no-daemon`), preventing any restart of the user's shared Codex background server.
- Fixed Codex credential safety in anonymous sessions: temporary `CODEX_HOME` now symlinks the user's local `auth.json` and, if Codex atomically replaces the symlink during an OAuth refresh, atomically writes the refreshed token back under a lock before deleting the temporary directory (credentials stay local and never pass through Happiest).
- Updated `DESIGN.md` glossary and `builds_ephemeral_agent_commands_without_tmux` unit tests.
- Checks: `npm run build`, `cargo test --lib` (46 passed, 19 ignored). Verified real interactive launches on local Mac in isolated `tmux` sessions via `capture-pane` for Claude Code (`2.1.337`), Codex (`0.174.0`), and Antigravity (`agy --sandbox`), confirming clean interactive prompts with no errors or daemon conflicts, full temp-dir cleanup on exit, zero leaked `~/.claude.json` entries, unchanged shared Codex daemon PIDs, and intact `~/.codex/auth.json` (no remote SSH host stayed reachable during this run). Mac app and universal ARM64 APK passed signature verification. APK package ID `dev.happiest.prototype`, versionCode 2019, existing signing certificate.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.18 — 2026-12-06 (synced)

- Upgraded **Anonymous temporary session** (匿名临时会话) to strict identity isolation: leaving the directory blank (the default in anonymous mode, separate from the normal session directory) launches inside a fresh empty `/tmp/happiest-anon-XXXXXX` directory that is cleaned up automatically on exit, so no username, project path, or repo rules leak to the agent.
- Enabled per-agent isolation while preserving existing login auth: Claude Code launches with `--restricted --disable-slash-commands --strict-mcp-config --no-session-persistence` (no skills, MCP, personal settings, or shell/code-running tools); Codex launches with an isolated temporary `CODEX_HOME` containing only a copy of `auth.json` plus `-s read-only`, `features.plugins=false`, and `features.skip_host_skill_discovery=true` (cleaned up on exit); Antigravity launches with `--sandbox` and an unset `HAPPIEST_AGY_SESSION_ID` (with a UI note that interactive `agy` cannot yet disable user-level skills).
- Updated the anonymous session dialog hints, directory placeholder, terminal header, rail hover card, and `DESIGN.md` glossary to reflect isolated `/tmp` defaults.
- Checks: `npm run build`, `cargo test --lib` (46 passed, 19 ignored, including updated `builds_ephemeral_agent_commands_without_tmux` unit test). Browser fixtures verified empty-directory default and isolated launch behavior. Mac app and universal ARM64 APK passed signature verification. APK package ID `dev.happiest.prototype`, versionCode 2018, existing signing certificate.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.17 — 2026-12-06 (synced)

- Added **Anonymous temporary session** (匿名临时会话) support to the Create/Select Session dialog via a subtle Ghost icon toggle right beside **Resume existing session** and **New session** (and beside **New session** on direct SSH machines).
- Anonymous temporary sessions start the selected Agent (Claude Code, Codex, or Antigravity) directly in a temporary PTY without tmux, Happiest hooks, recent-session history, spaces, pins, or sync; Claude Code automatically passes `--no-session-persistence` when supported, and closing the session discards it cleanly.
- Updated the sidebar, collapsed rail, hover card, and terminal header to display the Agent icon with a subtle Ghost badge and working directory for active anonymous temporary sessions. Added the term to the `DESIGN.md` glossary.
- Checks: `npm run build`, `cargo test --lib` (46 passed, 19 ignored, including new `builds_ephemeral_agent_commands_without_tmux` unit test). Browser fixtures verified toggling the Ghost icon, hiding history/tag fields, dispatching `open_temporary_terminal` with `{ agent, cwd }`, and displaying the active anonymous session in both expanded sidebar and collapsed rail. Mac app and universal ARM64 APK passed signature verification. APK package ID `dev.happiest.prototype`, versionCode 2017, existing signing certificate.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.16 — 2026-12-06 (synced)

- Hid scrollbars on the sidebar and collapsed session rail (`scrollbar-width: none` / zero-width WebKit scrollbar) so scrolling takes zero horizontal space and tiles stay centered.
- Clicking the bottom-left session activity pill in rail mode now opens a floating **Session activity** popover right beside the rail (with **Mark all as read** and direct session switching) instead of expanding the sidebar.
- Checks: `npm run build`, `cargo test --lib` (45 passed, 19 ignored). Browser fixtures verified 0 px rail scrollbar layout width and that clicking the activity pill opens the floating popover while keeping the rail collapsed. Mac app and universal ARM64 APK passed signature verification. APK package ID `dev.happiest.prototype`, versionCode 2016, existing signing certificate.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.15 — 2026-12-06 (synced)

- Refined the collapsed session **rail** layout: status indicators now sit independently in each tile's top-left corner while the Agent icon is centered, with optional review/pin badges in the top-right corner.
- Space dots in the rail now stay on a single horizontally scrollable row with soft left/right edge fading, automatically centering the active space when switching.
- Hovering or long-pressing a Tied member tile (or folded Tied group) now shows the Tied group's context directly in the floating card — machine, shared tags, collaboration mode, members with live status, remote host readiness, mainline summary, and quick links to Tied settings/inbox.
- Decluttered the rail footer to a single two-button row (**New session** and **More** popover containing Refresh, Machine overview, Temporary terminal, Settings, and Expand sidebar), reserving the activity pill for actionable waiting/finished items.
- Checks: `npm run build`, `cargo test --lib` (45 passed, 19 ignored). Browser fixtures verified top-left status indicators with centered icons, single-row faded space dots across 6 spaces, Tied hover cards with group context, compact More menu, and both light and dark themes. The `0.2.15` APK passed real touch drag-to-snap and 80%-scale long-press checks on an Android 15 Pixel Tablet emulator. Mac app and universal ARM64 APK passed signature verification. APK package ID `dev.happiest.prototype`, versionCode 2015, existing signing certificate.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.14 — 2026-12-06 (synced)

- The left session sidebar can now collapse into a compact **rail** on Mac desktop and Android HD split layouts, freeing more width for the terminal while keeping spaces, status shapes, attention badges, agent icons, short names or Tied roles, group/Tied boundaries, and core actions visible.
- Toggle the rail from the sidebar header button, with `⌘\` (`Ctrl+\` on non-Mac), or by dragging the resize divider below 112 px (drag past 118 px to expand and restore the previous width). Collapsed state is saved per device.
- Click a rail tile to switch sessions; hover or right-click on Mac (long-press on Android HD) opens a floating session card with full details and actions (pin, edit name and tags, move to space, copy folder/ID, end and remove). Updated `DESIGN.md` (glossary, ASCII layout, and rail rules) and bilingual READMEs.
- Checks: `npm run build`, `cargo test --lib` (45 passed, 19 ignored). Browser fixtures verified scrolling with fixed space headers, shape-coded status and attention markers, Tied groups, collapsed group pills, duplicate-name disambiguation, hover/right-click cards, keyboard shortcuts, drag-to-snap, reload persistence, and both light and dark themes. The packaged APK was verified on an Android 15 Pixel Tablet emulator in HD layout (100% and 80% scale) for real touch drag-to-snap and long-press session cards. Mac app and universal ARM64 APK passed signature verification. APK package ID `dev.happiest.prototype`, versionCode 2014, existing signing certificate.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.13 — 2026-12-06 (synced)

- The terminal's **Add files** button opens a dialog with a drop zone, image paste, a local file picker, and a picker that starts in the session directory.
- Uploaded and selected paths appear beside the terminal for copying or insertion. Android's local picker accepts multiple files for direct SSH sessions.
- Checks: `npm run build`, `cargo test --lib` (45 passed, 19 ignored), the local SFTP byte-upload test, and the isolated paired-phone integration test passed. Browser fixtures covered image paste and drop, local picker cancellation, session directory selection, and multiple Android files in phone and HD layouts. Both packages passed signature verification. APK package ID `dev.happiest.prototype`, versionCode 2013, existing signing certificate.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.12 — 2026-12-06 (synced)

- On Mac, double-click a standalone web preview's title bar to maximise the window. Double-click again to restore its previous size.
- Removed the terminal's bottom input mode strip and reclaimed its space. The title-bar control still switches between browsing and typing.
- Checks: `npm run build`, `cargo test --lib` (45 passed, 18 ignored), and the isolated paired-phone terminal integration test passed. Browser fixtures verified the title-bar double-click dispatch and the terminal controls in Mac, Android phone, and Android HD layouts. Mac app and universal ARM64 APK passed signature verification. APK package ID `dev.happiest.prototype`, versionCode 2012, existing signing certificate.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.11 — 2026-12-06 (synced)

- Mac **Settings → Plugins** shows the plugin name, installation state, and install or uninstall actions. Click an installed plugin to open its details, including Dia connection status, site approvals, and recent access.
- Uninstall disconnects the Dia integration and removes the files and native messaging registration installed by Happiest. The extension entry can be removed separately in Dia.
- Checks: `npm run build` and `cargo test --lib` (45 passed, 18 ignored), including a temporary installation and uninstall test. Browser fixtures verified list and detail navigation, focus return, and the installation and confirmation flows in both themes. Mac app and universal ARM64 APK passed signature verification. APK package ID `dev.happiest.prototype`, versionCode 2011, existing signing certificate.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.10 — 2026-12-06 (synced)

- Android HD restores the normal sidebar size at the default 100% scale.
- **Settings → General → Interface scale** shows the saved percentage and applies it to the full HD workbench, including the terminal and dialogs. Options range from 70% to 120%.
- Checks: `npm run build`, `cargo test --lib` (44 passed, 18 ignored), and browser checks for full-workbench scaling and switching back to the standard layout. The packaged APK passed checks at 70%, 80%, and 120% on an Android 15 Pixel Tablet emulator with WebView 124, including touch resizing and persistence after reload. Mac app and universal ARM64 APK passed signature verification. APK package ID `dev.happiest.prototype`, versionCode 2010, existing signing certificate.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.9 — 2026-12-06 (synced)

- Dia browser is now a card under **Settings → Plugins** on Mac. Its existing controls and permissions are available in the same card.
- Space dots and the space name stay at the top while the session list scrolls. On Android HD, the sidebar renders at 70% scale and takes less width by default. The resize handle uses the displayed width, including on older WebViews.
- Mac lists all paired devices with sync on or off. Offline rows are dimmed, unpairing works with sync off, and the Send update action is hidden while sync is off.
- Checks: `npm run build`, `cargo test --lib` (44 passed, 18 ignored), and `paired_phone_drives_a_mac_session_without_ssh` passed. Browser fixtures covered fixed headers, space swipes, the Plugins card, and unpairing while sync is off. The packaged APK was checked on the Android 15 Pixel Tablet emulator with WebView 124 for HD scaling, settings taps, and touch resizing. The Mac app and universal ARM64 APK passed signature verification. APK package ID `dev.happiest.prototype`, versionCode 2009, existing signing certificate.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.8 — 2026-12-06 (synced)

- Fix Dia browser never connecting: Dia's Chromium build reads user-level native messaging hosts from `~/Library/Application Support/Google/Chrome/NativeMessagingHosts`, not its own profile. The host is now registered there (the file only allows the Dia Browser extension ID); the registration under `Dia/User Data` is kept and the unused `Dia/NativeMessagingHosts` one is dropped. Existing installs are rewritten on the next app launch because the upgrade check now also compares the registration files.
- Extension 1.0.1: when disconnected, the popup shows the reason inline instead of only in a tooltip. Reload Dia Browser in `chrome://extensions` after updating.
- Verified in Dia 1.56.2 itself: the host launches, `dia-browser status` and `tabs` return the live tabs.
- Checks: `npm run build`; `cargo test --lib` (43 passed, install test now also covers a missing registration file); `paired_phone_drives_a_mac_session_without_ssh` passed; Mac app ad-hoc signed and verified; APK verified (versionCode 2008, same signing certificate).
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.7 — 2026-12-06 (synced)

- New **Dia browser** (`extensions/dia-browser`, formerly Page Desk): local agents use the `dia-browser` command to list tabs, open pages, read rendered pages (Markdown/text/HTML, optional CSS selector), `fetch` URLs with the user's Dia session (downloads/exports up to 40 MB), and focus/pin/move/close tabs. No site-specific commands; the Overleaf-only snapshot was removed.
- Architecture: Dia extension (MV3, fixed ID `caehegedeikdcljpfoolicpleeejbcnk`) ↔ native messaging host ↔ Unix socket `~/.local/share/happiest/dia-browser/dia.sock` (0600) ↔ CLI. Host and CLI are one Python script (`src-tauri/src/dia-browser.py`). Dia starts the host on demand; nothing stays resident and Happiest does not need to be running.
- Access: every new site needs approval in a Dia window (deny / allow 10 min for that session / always allow); redirects to another site ask again; closing a user's own tab needs confirmation. The allow-all switch exists only in the extension popup — Happiest and agents can only revoke. No cookie access; page content is returned labelled as untrusted web data.
- Mac *Settings → Dia browser*: install the host (extension files, Dia `NativeMessagingHosts` registration, `~/.local/bin/dia-browser` link), load instructions, connection status, allowed sites with revoke, recent access log, and a copyable note for agents. Installed files refresh automatically on app launch when their contents change.
- Tied helper version 8: on the Mac, the Tied context tells members about `dia-browser`.
- Settings category bar now fits five tabs; README (EN/中文), DESIGN.md (glossary + section) and DEVELOPMENT.md updated.
- Checks: `npm run build`; `cargo test --lib` (43 passed, incl. extension ID/key match and install layout); `paired_phone_drives_a_mac_session_without_ssh` passed; end-to-end run in Chrome for Testing with the real extension and host (approval window, temporary/always grants, deny, Markdown read of Wikipedia, JSON fetch, open/pin/move/focus/close, revoke/restrict). Not yet verified inside Dia itself. Mac app ad-hoc signed and verified; APK verified (versionCode 2007, same signing certificate).
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.6 — 2026-12-06 (synced)

- Android now ships as one universal APK (`dev.happiest.prototype`, “Happiest”) instead of separate standard and HD builds. The layout is chosen at runtime: screens whose shortest side is at least 600 dp start in the HD layout, others in the standard layout, and *Settings → General → Mobile layout* overrides it. `node scripts/android-build.mjs` takes no variant argument and rejects `hd`.
- Mac *LAN sync* no longer labels devices as standard/HD; existing installs of the old HD app are marked “Legacy HD app”.
- AGENTS.md, README (EN/中文), DESIGN.md and DEVELOPMENT.md updated for the single APK.
- Migration: phones with the standard app upgrade in place. The old “Happiest HD” app is a separate app with its own pairing and SSH logins; install the universal APK, pair and sign in again, then uninstall Happiest HD.
- Checks: `npm run build`, `cargo test --lib` (41 passed), `paired_phone_drives_a_mac_session_without_ssh` passed; Mac app ad-hoc signed and verified; APK verified (versionCode 2006, same signing certificate).
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`.

## 0.2.5 — 2026-12-05 (synced)

- README rewritten as bilingual pages: `README.md` (English) and `README.zh-CN.md` (简体中文), with a hero banner, a Mermaid architecture diagram, and screenshots rendered from the real UI components in `docs/images/`. The Tied features, remote hosts, monitor and glossary are now documented.
- Fixed the Tied Monitor model menu wrapping onto two lines in English (`.monitor-controls` select is wider and single-line).
- Checks: `npm run build`, `cargo test --lib` (41 passed), `paired_phone_drives_a_mac_session_without_ssh` passed; Mac app ad-hoc signed and verified; both APKs verified (versionCode 2005, same signing certificate).
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`, `dist-mobile/Happiest-HD-Android-arm64.apk`.

## 0.2.4 — 2026-12-05 (synced)

- Initial import to GitHub and release v0.2.4.
- Artifacts: `src-tauri/target/debug/bundle/macos/Happiest.app`, `dist-mobile/Happiest-Android-arm64.apk`, `dist-mobile/Happiest-HD-Android-arm64.apk`.
