# Happiest 软件开发文档

## 2027-01-02 项目画布（未打包）

[使用说明和界面截图](docs/project-canvas.md) 取自演示工作台。总览继续按原始组和会话统计。项目只引用已有的组、会话、监控和实验记录，不增加调度器。设备上的项目和草稿使用 `workspaceStorage` 隔离工作区，排除在共享键和迁移键之外。

- `src/projects/model.ts` 校验版本、关联实例、修订和布局，`library.ts` 检查并发修改。`graph.ts` 生成节点、连线和记录。`viewport.tsx` 只渲染可见区域附近的节点。顺序阅读用内容高度排版，切换视图保留滚动位置。
- `file-source.ts` 从关联会话目录解析文件，按需调用 Happiest 预览。`remote_files.rs` 在每次翻页时重新验证根目录和有序列表。手机配对路径由 Mac 根据当前会话确定根目录。旧版文件列表调用仍能读取第一页。
- `delivery.ts` 经现有 `stageIntoSession` 和 `stageAttachedDraft` 填入一个会话。每次尝试填入前校验接收人、材料、权限与连接。日志使用私人草稿占位文本，未新增 CLI 选项。
- macOS arm64、Node.js 24.21.0、tmux 3.8a。运行 `npm run build`、`npm run server:check`、`node --test scripts/*.test.mjs` 和 `cargo test --locked --manifest-path src-tauri/Cargo.toml --lib`。用单独的 `TMUX_TMPDIR` 复测 `browse_path_resolves_files_and_folders_within_the_root`、`paired_phone_drives_a_mac_session_without_ssh`、`agent_stages_to_the_pane_without_a_terminal_client`。本机隔离主机运行 `test-workspace-server.mjs`、`test-workspace-pty.py`，覆盖 2,500 项目录末页、过期游标、越界链接和只读角色。
- 无头 Chromium 运行 `node scripts/test-space-workspaces.mjs`，再分别加 `--project-canvas`、`--workspace`、`--overview-o1`、`--menu-bar`。另运行 `node scripts/test-overview-rooms.mjs` 和 `npm run check:overflow`。含中英文、两种主题、桌面、窄窗、HD 和手机。覆盖选材、拖到 Agent、输入法、草稿冲突、回执丢失、返回和滚动恢复。未在实体 Android 设备或 WSL2 上验证。
- `--project-canvas` 用 20 个会话、100 张便签和超过 1,000 条记录反复打开 30 次并平移。核对画布不会额外附着终端、扫描目录、生成简报或填入 CLI。用 `HAPPIEST_PERF_SCENES=project-canvas,overview,rooms-org,room-panel node scripts/test-idle-performance.mjs` 检查空闲预算。画布稳定后的 9 秒采样中无持续动画、动画帧回调或 WebGL 上下文。

## 0.4.66 远程工作区与 Happiest Server

[部署、配对、迁移和恢复手册](docs/remote-workspace.md) 覆盖 Linux 和 WSL2。远程工作区复用原工作台。设备保留视图和交互状态，主机管理持久数据、机器、登录、终端、后台调度及投递回执。

### 代码入口

- `src/bootstrap.ts` 在工作台模块读取偏好前选择命名空间。`src/workspace-client.ts`、`workspace-storage.ts` 与 `workspace-keys.ts` 区分共享状态、视图偏好和每台主机的本地缓存。切换时先提交待保存项。并发修改由 `server/changes.ts` 合并独立字段，同一目标冲突时重新读取。
- `src-tauri/src/remote_workspace/` 处理固定证书、设备授权、窗口隔离、分离传输、文件校验和端口监听。`src-tauri/src/lib.rs` 在远程模式阻止本地机器和旧 LAN 命令。`server/host.ts` 独立检查设备角色和操作范围。新增跨机调用时同步检查这两层及 `src/workspace-commands.ts`。
- `server/engine/Cargo.toml` 使用 `src-tauri/src/server.rs` 构建无 GUI 的 Rust 执行程序。它与客户端共用 SSH、tmux、文件、Very Happy、Overleaf、Room 和 Agent 操作。`server/main.ts` 在 Linux 负责 TLS、设备管理、凭据和调度。主机仅对每个终端的一个连接开放输入，旁观者跟随输入端尺寸。
- `src/workspace-migration.ts`、`src-tauri/src/remote_workspace/migration.rs` 和 `server/migration.ts` 分别负责本地键范围、备份及确认、空主机上的分代写入与回读。迁移副本初始暂停，原 Mac 打开后交接调度。清除要在确认前后分别校验，票据限同一个窗口和主机、30 秒内使用一次。中断恢复只接受与原备份吻合的已完成部分。
- 原 Mac 第一次进入已经校验的副本时，按窗口继承当前 Space、侧栏和分屏比例。跳过 Mac 本机槽位、预览 URL、草稿和已有远程视图。清除后仅保留运行中会话的标识和启动时间以识别被动发现。新进程、改动或新的配置仍会阻止恢复。原 Mac 打开已清除备份时先切换所有工作台，再单独确认恢复。恢复本身无需主机在线或读取登录凭据。

### 构建与复测

在 Linux 仓库根目录准备 Node.js 24、Rust stable、tmux、Python 3、OpenSSH 和 Git。用 `npm ci` 安装依赖，`npm run server:check` 检查类型，`npm run server:build` 生成 `server/dist`。制作独立包时运行 `npm run server:package -- --arch x64 --node /path/to/node-linux-x64 --engine server/engine/target/release/happiest-engine`。传入同架构的官方 Node 解压目录和 Linux 可执行文件，ARM64 把架构改为 `arm64`。归档带 Node 授权文件、版本、快速上手和独立校验文件。

- `node --test scripts/*.test.mjs`、`npx tsc --noEmit`、`npm run check:rules`。Rust 测试使用临时 HOME、TMUX_TMPDIR、XDG 路径，移除继承的 SSH 代理和 TMUX 环境变量。在 src-tauri 下运行 `cargo test --lib`。需要专用环境的用例按各自的 ignore 说明单独执行。
- 解压后，在有测试脚本的 Linux 环境运行 `python3 scripts/test-workspace-pty.py /path/to/happiest-server` 和 `node scripts/test-workspace-server.mjs /path/to/happiest-server`。仅使用新建的临时用户目录、回环端口和独立的 tmux 套接字。
- `HAPPIEST_TEST_ARTIFACTS` 指向独立目录，`HAPPIEST_TEST_BROWSER` 指向 Chromium headless shell。运行 `node scripts/test-space-workspaces.mjs --workspace`、不带参数的完整工作台、`node scripts/test-terminal-fit.mjs`、`node scripts/test-preview-design-ui.mjs`、`node scripts/test-design-capture.mjs` 和 `npm run check:overflow`。
- 跨机测试只在一次性 Linux 虚拟机执行。准备名为 `linux-test` 的回环主机、唯一的测试会话（临时目录里运行 cat）、非空普通文本文件 `test.txt`、文件 `remote-fixture.py`（文本包含 `test-host-content`）和 46883 端口的回环 HTTP 服务（响应正文以 `Happiest-Tunnel-OK` 结尾）。为每次测试单独提供私有邀请文件 `HAPPIEST_TEST_INVITATION` 和 `HAPPIEST_TEST_SESSION`。原生传输用例为 `native_lifecycle_on_linux`。设置 `HAPPIEST_DISPOSABLE_HOST=yes` 后运行 `node scripts/test-space-workspaces.mjs --workspace-live`。页面经测试桥访问真实 Linux 主机，测试仅接受空白或专用样例 Space，退出时还原。另行启动空的 `linux-migration-test`，将一次性邀请文件路径交给 `HAPPIEST_TEST_MIGRATION_INVITATION`，运行 `native_migration_fixture`。

### 2026-12-30 实测记录

- Happiest Server 0.4.66，Ubuntu 24.04.5 LTS ARM64，Node.js 24.24.0，tmux 3.4，Python 3.12.3，OpenSSH 9.6p1。隔离 PTY 的 `serve --listen 127.0.0.1 --port PORT --name NAME --data PATH` 成功监听。`pair --address HOST:PORT --role control --qr --data PATH` 生成单次邀请，测试客户端完成 TLS 配对。`devices --data PATH` 显示正确设备及权限，`revoke ID --data PATH` 后列表为空。另用 zbar 解码终端二维码，结果与原邀请一致。还验证了 view、owner、MagicDNS 格式、IPv6 地址格式及十分钟有效期。
- 同一发行目录中的 ARM64 和 x64 归档分别在原生 Ubuntu 和 QEMU x86_64 上解压并运行。各通过 10 组集成检查，包含接管、旁观行列变化、并发冲突、账号撤销、迁移、断传及主机独立调度。跨机测试另用临时 SSH 服务做文件往返、重启后登录复用和会话恢复。自动审批在领取前和写入前均校验 Agent 实例。Room 唤醒与其他投递共用终端占用检查，未收到明确回执时保留待核对状态。增加 5 项 Node 用例验证自动审批、Room 和 Todos。
- macOS 27.3.1 arm64，Rust 1.100.1，Node.js 24.21.0，tmux 3.8a。原生传输和迁移用例在独立 HOME 通过。另执行终端填入、Room 与手机操作的 7 个隔离用例及 Overleaf 测试 Agent CLI 的会话边界和撤销用例。无头工作台完成桌面双向接管、文件预览和跨设备 Space 更新。Android 15 ARM64 无窗口模拟器实测配对、冷启动、SSH、选取多个文件、路径填入、下载、断线重连、自动旁观、切回本地再进入远程。
- [本地截图和检查记录](dist-mobile/reviews/remote-workspace-0.4.66/index.md) 只使用隔离样例。未使用个人账号或在用户桌面启动测试窗口。网络经虚拟机和模拟器回环，生产 Tailscale、真实 WSL2、实体手机摄像头及第三方在线登录仍需在部署环境验证。

## Room 决策参考资料

[交互、示例和限制](docs/ui-design/room-decision-references.md) 涵盖决策卡、逐项预览、请求补充与回看。Room helper 升到 8，exchange 保持 26，Room 数据格式仍为 1。已有组下次正常读取时按原机制升级。在远程工作区使用时需要同步更新 Happiest Server，在手机经 Mac 读取时需要更新配对的 Mac。

2027-01-02 在 macOS 27.3.1 arm64、Python 3.9.6 上，用独立 HOME、临时组和 `pty.openpty()` 运行实际安装的 `exchange.approval.py`。Room 7 对新增引用参数返回 `usage` 和退出码 2。Room 8 使用 `ask --ref`、`--item-ref`、`--ref-text` 一次创建选择卡成功，回读链接、选项、文件和 Markdown 表格与输入一致。未发起请求时 `ask --supply` 返回 `invalid_supply`。用户请求后，唤醒包带原卡号和请求 ID，原成员追加资料成功，卡片仍待决定，用户按新版本提交后可回读所选项。相对路径返回 `invalid_reference`。未接入用户正在使用的会话。

- `python3 -B scripts/test-tied-room.py` 覆盖跨轮次同号卡、摘要折叠与恢复、引用校验、幂等请求、过期和撤回、绑定文件被替换、超长差异及旧组升级。另测请求结束时恰好有正在投递的唤醒包。终端明确拒绝后，只移除已经结束的补充请求，保留同批其他事件和后来的决定。回执不确定时保留原包供核对。
- `node scripts/test-tied-room-ui.mjs --references` 覆盖桌面、平板和两种手机宽度，检查按需读取、两图对照、嵌套返回、离线重试、答案回看和草稿。`node scripts/test-android-room-cards.mjs` 把手机和平板界面的真实调用交给隔离的 Python 助手，覆盖六种决策和协调组提议。
- 下节的配对回环用例也验证决策文件与补充请求。构建测试主机后再运行 `node scripts/test-workspace-server.mjs <happiest-server 路径>`，验证主机读权限、资料追加和拒绝旧版决定。工作台总览打开 PDF 的流程在 `node scripts/test-space-workspaces.mjs`。

## Room 附件回归

- 运行 `python3 scripts/test-tied-room.py`。在临时 HOME 下使用实际 exchange、Room 用户操作和 Agent CLI，检查同名并发、权限、路径、唤醒、重试及归档后登记。
- 运行 `HAPPIEST_TEST_ARTIFACTS=$(mktemp -d) node scripts/test-tied-room-ui.mjs --attachments --width`。用真实组件模拟 Tauri 拖放事件与选择器、剪贴板、拒绝及回执。仅无头浏览器。
- 在 src-tauri 运行 `cargo test --lib`。另用 `cargo test --lib --no-run` 输出的测试二进制，指定独立 `HOME` 和同名 `TMUX_TMPDIR`（用 `mktemp -d /tmp/happiest-room-files.XXXXXX` 创建），运行 `paired_room_preview_checks_registration_and_origin --ignored`。配对 TLS 使用回环地址，先核对终端访问权限，只有 room_upload 的第二帧可携带最多 6 MiB 的 JSON，普通初始帧上限不变。
- 手机通过已配对 Mac 传输，Mac 复用组所在机器的本地或 SSH 通道。Room helper 7 在组锁内创建按消息 UUID 隔离的目录，以摘要拒绝 ID 重用。重试沿用未编辑的消息 ID。若出现中断且缺少回执，先核对原消息。附件路径与轮次绑定，不能作为其他任务的预览凭据。

## 侧栏与列表布局回归

以下测试从仓库根目录运行。每次将 `HAPPIEST_TEST_ARTIFACTS` 指向独立输出目录，避免覆盖并行巡检结果。使用无头 Chromium、模拟机器与会话，无需用户凭据。

- `node scripts/test-space-workspaces.mjs --list-fit` 检查机器与文件短列表无额外滚动，长列表末行可达且外层不滚动，只有能滚动的机器列表单独接受 Tab 聚焦。
- `node scripts/test-space-workspaces.mjs --tied-density` 核对桌面、窄栏、精简栏、手机及 HD 的简介位置、字号、点击入口、徽标间距和选中范围。
- `node scripts/test-space-workspaces.mjs --adaptive-strips` 通过刷新会话切换模拟机器的 CLI 状态，校验选中成员常显、其他成员按运行中和待确认显隐、主行节点稳定、连接线端点对齐。在关闭浏览器滚动锚定的短列表里重复切换，检查首个可见成员的位置。普通手机返回列表时没有激活组，独立检查这一状态。

### 多余滚动条检查

`npm run check:overflow` 检查“明明有空位，却多出几像素导致滚动条”的问题。改动 CSS、布局、列表或对话框结构后都要跑，打包前也跑一次。它运行 `scripts/audit-ui-overflow.mjs --check --quick`：

- 用无头 Chromium 和虚构种子数据，不开窗口，不用凭据。
- 扫描桌面和手机布局，各取中文深色、英文浅色两种外观。
- 覆盖工作区、设置各 tab、设置 → 机器（2/8 台）、机器详情、文件详情（13/40 个文件）、恢复与新建会话弹窗、总览、Room、Tied 设置。

本机全程约 110 秒（2026-12-29，macOS arm64）。

判定对象是所有可见的纵向滚动容器：
- **small**：溢出 1–40 px。
- **capped**：溢出超过 40 px，但父容器或对话框外仍有至少 40 px 空余。

任何一处 small 或 capped，或者任何一步没能打开页面，都会以退出码 1 结束，并逐条打印“布局/外观/页面、选择器、溢出 px、空余 px、根因提示和截图路径”。完整数据写到系统临时目录的 `happiest-overflow-check/findings.json`。

- 全矩阵（桌面、HD、手机 × 中英 × 深浅，约 8 分钟）：`node scripts/audit-ui-overflow.mjs <输出目录>`。巡检报告见 `dist-mobile/reviews/ui-overflow/index.md`。
- 检查模式加全矩阵：`node scripts/audit-ui-overflow.mjs --check <输出目录>`。
- 审计另一份源码，例如某个发布分支：
  `git archive <提交> src package.json src-tauri/src/overleaf/writing-guide.json extensions/dia-browser | tar -x -C <目录>`，
  然后运行 `node scripts/audit-ui-overflow.mjs --check --quick --src <目录>`。
- 页面时钟固定为当天 10:00，因为总览日程会按当前时间展开条目。需要复现其他时段时设 `HAPPIEST_OVERFLOW_CLOCK=HH:MM`。`HAPPIEST_OVERFLOW_ONLY=desktop,hd,phone` 可限定布局。

合理的滚动（例如长列表在固定区域内滚动）要显式标注，不能放宽阈值，也不能删掉页面。两种写法：

- 在 `scripts/ui-overflow-allow.json` 加条目，必须写 `reason`。`pages` 是匹配页面 ID 的正则，`layouts` 限定布局，两者都可选。示例：
  `[{"selector": ".experiment-board", "pages": "^settings-Plugins$", "layouts": ["phone"], "reason": "实验卡片可能上百张，固定在面板内滚动"}]`
  从未匹配到的条目会在输出末尾提示清理。
- 在元素或其祖先上写 `data-overflow-allowed="原因"`。原因会记入 findings.json。

被允许的滚动在汇总里单独计数。

实测：
- 0.4.55（`release/0.4.55`，83f3811）的源码运行检查失败：机器列表 3 台时溢出 7 px，4 台以上封顶 3 行；文件列表 13 个文件时溢出 14–22 px，40 个文件时仍停在 52dvh。
- 当前工作树通过。

日志在 `dist-mobile/reviews/ui-overflow/check/`。

## 性能预算

所有界面，包括 Council Room 的 Rooms 列表和组织架构，都要满足下列预算。`node scripts/test-idle-performance.mjs` 在无头 Chromium 中用种子数据检查它，`--report-only` 只输出数字。

- 静止时（没有状态变化和用户操作）不运行动画，也不跑逐帧 `requestAnimationFrame`。状态变化的动画播放一到四次后停止，基础样式就是静止状态。例如 Room 运行中成员的脉冲环基础不透明度为 0，播完即消失。唯一保留的循环是加载转圈 `.spinner`，它只在请求进行中显示，窗口失焦时暂停。
- 动画写在 `@media (prefers-reduced-motion: no-preference)` 里。优先只动 `transform` 和 `opacity`。`stroke-dashoffset`、`box-shadow`、颜色等属性每帧都要重新计算样式和绘制，只能短暂播放。
- 窗口失焦或隐藏时（`html[data-idle]`）不重绘。界面轮询用 `pollWhileVisible`：隐藏时停止，失焦时间隔放大 6 倍，回到前台立即刷新，频率不高于现有。Room 唤醒、Tied 自动批准与投递、跨组中继、投递锁等后台调度不受此限，窗口隐藏时它们直接返回或只做必要的 IPC。不要在 `:root[data-idle]` 下写通配选择器：它会让获得焦点的终端每次光标闪烁都重算整页样式。
- 终端：Android 上只有可见的终端持有 WebGL 上下文，隐藏时释放并立即 `loseContext`。聚焦的光标在输入、输出或获得焦点后闪烁 10 秒，之后显示为实心光标（与 GTK 的光标闪烁超时一致）。
- 组织架构等图形界面：布局只在数据变化时计算，SVG 只渲染一次，平移缩放只改外层 `transform`，悬停不触发整图重渲染，折叠的组不渲染成员，不可见的视图不轮询、不重渲染。

检查共九个场景：三个空间各开一个运行中的终端并让当前终端获得焦点，窗口失焦，窗口隐藏，Room 面板，Tied 连线画布，减少动态效果下的连线画布，总览，Android 会话列表，以及 Android 三个空间各开一个 WebGL 终端。每个场景先等动画播完（终端 12 秒，其余 7 秒），再静置 9 秒采样，采样期至少包含一次轮询。失败条件是：静置后仍有动画在运行；`requestAnimationFrame` 每秒超过 2 次；存活的终端 WebGL 上下文多于可见终端；失焦或隐藏时每秒样式重算超过 1 次；场景打开时没有播放应有的状态变化动画；减少动态效果下仍有动画。浏览器用 SwiftShader 渲染，合成开销体现为 GPU 进程的 CPU 占用。这个数字不能直接换算成 Mac 的 GPU 使用率，但能看出合成工作量的相对变化。

2026-12-27 在 macOS 27.3.1 arm64 的 chrome-headless-shell 中测得下列结果。桌面窗口 1280 × 900，Android 为 412 × 860。表中「动画」是静置后仍在运行的动画数，括号内是其中无限循环的个数；「CPU」依次是渲染进程和 GPU 进程占单核的百分比。

| 场景 | 动画 | 样式重算/秒 | 主线程 ms/秒 | CPU 渲染 / GPU | 终端 WebGL / 可见终端 |
| --- | --- | --- | --- | --- | --- |
| 终端获得焦点、静置阅读 | 1 (1) → 0 | 120.2 → 0 | 56.8 → 0.6 | 9.3% / 4.1% → 0.1% / 0.2% | — |
| 窗口失焦、终端有焦点 | 0 → 0 | 2.1 → 0 | 2.2 → 2.0 | 0.9% / 0.3% → 0.9% / 0.2% | — |
| 窗口隐藏、终端有焦点 | 0 → 0 | 2.1 → 0 | 1.0 → 0.4 | 0.2% / 0.4% → 0.1% / 0.2% | — |
| Room 面板 | 3 (3) → 0 | 119.3 → 0.2 | 49.2 → 2.8 | 9.7% / 422% → 0.8% / 1.3% | — |
| Tied 连线画布 | 1 (1) → 0 | 119.2 → 0.2 | 31.5 → 6.4 | 7.4% / 553% → 1.9% / 0.1% | — |
| 总览 | 0 → 0 | 0 → 0 | 3.3 → 1.5 | 0.4% / 0% → 0.1% / 0% | — |
| Android 会话列表 | 5 (5) → 0 | 7.9 → 0 | 13.4 → 5.1 | 8.9% / 12% → 1.5% / 0.2% | — |
| Android 三个空间的终端 | 0 → 0 | 0 → 0 | 1.5 → 1.7 | 0.1% / 0.2% → 0.2% / 0.4% | 6 / 1 → 1 / 1 |

修复前的主要来源依次是：Tied 连线和 Room 最近通信连线的 `stroke-dashoffset` 流动、Room 状态点的 `box-shadow` 呼吸和运行中成员的脉冲环、手机和 HD 布局侧栏的运行中转圈与等待提示（桌面原生窗口已在 0.3.5 限制为播放两次），聚焦终端的 xterm 光标闪烁（每秒触发约 120 次样式重算），以及 `:root[data-idle] *` 通配暂停规则。失焦和隐藏两行的「修复前」是终端有焦点时的读数；终端没有焦点时修复前后都约为每秒 0.1 次。逐项撤回修复（连线和状态点改回无限循环、手机转圈改回无限循环、光标一直闪烁、隐藏终端保留 WebGL、恢复通配规则）后，检查都会在对应场景失败。窗口隐藏时仍在运行的定时器都是上面列出的后台调度，每秒约 1.5 次回调。原始数据保存在本机的 profiling 草稿目录（未纳入仓库）。没有在真实的 Mac 窗口上测量 GPU：这需要在隔离显示器上运行调试版，本机没有可用的隔离显示器，也不能在用户桌面上打开测试窗口。

Rooms 组织架构另由 `node scripts/test-overview-rooms.mjs` 检查：在无头 Chromium 中渲染种子数据（测试计划的 S0 和 P0-16），并把截图写到 `dist-mobile/reviews/council-room-t11/`。2026-12-27 在 50 组、300 名成员下连跑五次：从点「组织架构」到第二帧 27–46 ms；连续 60 次捏合缩放每次处理不超过 0.3 ms，帧间隔 p95 为 9.7–16.2 ms，最大 15.7–16.9 ms，即无头 Chromium 的帧节拍；缩放和平移期间图内 DOM 改动 0 次，悬停 24 个卡片和连线也是 0 次；「全部展开」到 300 名成员 53–70 ms，适应窗口 12–16 ms；手机缩进列表打开 17–33 ms。纯布局（`scripts/overview-org-chart.test.mjs`）默认 0.2–0.4 ms，全部展开 2–2.5 ms。真实应用的静置场景 `rooms-org` 已加入上面的检查：0 动画、0 样式重算、GPU 进程 0%。这些数字来自 Chromium，不等于 Mac 上 WKWebView 或 Android 真机的表现，真机尚未测量。

## 0.4.68 弱网下的文件预览与轮询（Room T-10，曾为本地 0.4.67）

2026-12-30，macOS ARM64。只连本机隔离夹具，不连用户的远程机器或手机。

**复现方法**

- SSH 路径：以当前用户在 127.0.0.1:42222 启动独立 `sshd`，使用临时主机密钥、单独的 authorized_keys 和 `/usr/libexec/sftp-server`，文件根目录在 scratch。手机 / HD 路径：`src-tauri/src/lan/weak_network_relay_bench.rs` 在进程内启动真实的 Mac 配对主机，读取本机文件；终端连接独立 `TMUX_TMPDIR` 里运行 `cat` 的会话。
- 两条路径都经过 `node scripts/weak-net-proxy.mjs`（用户态 TCP 代理，不改系统网络）。参数：`--rtt`、`--jitter`（毫秒）、`--loss`（百分比）、`--rate`（kbit/s，每个方向）、`--outage-every` 与 `--outage 3-10`（秒）。`--control PORT` 支持用 `/set?...` 实时切换档位，用 `/stats` 读取计数。TCP 代理无法真正丢包，因此丢包按 TCP 的实际代价模拟：该段及其后的数据晚到一个重传超时，即 max(200 ms, 2×RTT)。瓶颈队列约容纳 250 ms 的数据，队列满时停止读取发送端。
- 测量命令：`cargo test --lib weak_network_bench -- --ignored --nocapture` 和 `cargo test --lib weak_network_relay_bench -- --ignored --nocapture`。环境变量见两个文件开头，`HAPPIEST_WEAK_DEADLINE` 可放宽单次上限（默认 90 秒）。测量内容包括连接用时、列出 300 项目录、预览 53 KB 文本与 0.3 / 1.5 / 4 MB 二进制，以及终端回显（向 PTY 写一个字节，等回显返回）在空闲和同一连接上有大文件预览时的耗时。
- 前端主线程：`HAPPIEST_WEAK_MEASURE=1 node scripts/test-space-workspaces.mjs --weak-preview` 连续 5 轮打开 4 MB 图片再切换文件，用 PerformanceObserver 统计 longtask。修复前后都是 0 次，没有超过 200 ms 的阻塞。界面「卡」来自等待网络，不来自渲染。

**根因**

1. russh-sftp 默认同时发出 16 个 256 KiB 读请求，每个回复只等 10 秒。链路低于约 3 Mbit/s 时，排在后面的请求必然超时（「读取文件失败：Timeout」），所以 1.5 MB 以上的预览全部失败。
2. 客户端超时后，服务器仍在发送这些请求的数据，连接被堵住，下一次打开 SFTP 通道也超时（「连接远端文件系统超时」）。这属于没有取消导致的堆积。
3. 预览与终端共用一条 SSH 连接，几 MB 文件数据排在回显前面，造成队头阻塞，预览期间回显 P95 达到 8–15 秒。
4. 每次列目录或预览都新开一个 SFTP 通道，多出 3 个往返。
5. 中继路径要求整个预览作为一帧在 30 秒内传完，1 Mbit/s 下 4 MB 必然失败。Mac 只有 4 个读文件名额，被放弃的请求仍占着名额，新请求会立即被拒绝。
6. 后台轮询的频率不随网络变化，弱网时仍按原间隔与用户正在等的列表和预览抢带宽。

**修复**（不新增远端常驻服务，不改变凭据处理）

- `ssh.rs` `sftp_config`：建立通道耗时 40 ms 以上即视为非局域网，读请求改为 128 KiB，列表和预览最多 3 个在途（约 384 KiB），下载最多 8 个；每个回复最多等 120 秒。局域网保持原并发。`Machine::files()` 让列表和预览在 SSH 连接存活期间共用一个 SFTP 会话；链路出错时由 `forget_files()` 丢弃，下次重新建立。
- `remote_files/preview.rs`：按 64 KiB 分块读取，进度每 150 ms 通过 Channel 上报，`cancel_preview` 可随时取消。25 秒收不到数据算中断，与机器明确拒绝区分开。中断后间隔 1 秒、3 秒各重试一次，从已读到的位置续读，最后提示「已重试 N 次，可稍后重试或下载查看」。
- 中继：手机请求带 `chunked: true`，Mac 分 256 KiB 帧发送，每帧 30 秒，旧 Mac 忽略该字段仍发一帧，手机端都按累计长度接收。手机取消会关闭连接，Mac 发现后停止读取并释放名额。名额已满时最多等 8 秒再拒绝。
- 前端：`native.ts` 统计远程调用耗时（`src/network-pace.ts`）。平均超过 1.5 秒或连续两次网络失败即判定为弱网，所有轮询间隔乘 3，低于 0.7 秒恢复。用户等待列表或预览期间，到期的轮询最多推迟 10 秒。预览显示已读字节，3 秒后提示「网络较慢」；切换文件会取消旧读取；失败保留「重试」。目录列表同样有慢速提示和重试。

**前后对比**（同一夹具、同一档位；P50 / P95 只统计成功的预览；修复后更大的文件能读完，所以中位数变长）

| 路径 | 档位 | 阶段 | 预览成功 | ≥1.5 MB 成功 | 成功预览 P50 | P95 | 目录 P50 | 回显 P95 空闲 | 回显 P95 预览中 |
|---|---|---|---|---|---|---|---|---|---|
| SSH 远程 | A 150 ms ±20 · 1% · 2 Mbps | 修复前 | 9/12 (75%) | 3/6 | 3.1 s | 8.7 s | 2.4 s | 0.2 s | 8.0 s |
| SSH 远程 | A 150 ms ±20 · 1% · 2 Mbps | 修复后 | 12/12 (100%) | 6/6 | 5.8 s | 21.1 s | 1.6 s | 0.4 s | 1.9 s |
| SSH 远程 | B 300 ms ±40 · 2% · 1 Mbps | 修复前 | 12/24 (50%) | 0/12 | 6.0 s | 8.6 s | 4.8 s | 0.3 s | 14.9 s |
| SSH 远程 | B 300 ms ±40 · 2% · 1 Mbps | 修复后 | 24/24 (100%) | 12/12 | 13.5 s | 50.1 s | 3.6 s | 0.7 s | 5.0 s |
| SSH 远程 | C 600 ms ±80 · 3% · 512 kbps | 修复前 | 6/12 (50%) | 0/6 | 13.1 s | 18.2 s | 9.6 s | 1.5 s | 3.9 s |
| SSH 远程 | C 600 ms ±80 · 3% · 512 kbps | 修复后 | 9/12 (75%) | 3/6 | 16.7 s | 45.5 s | 8.4 s | 1.8 s | 12.0 s |
| SSH 远程 | D 300 ms ±40 · 5% · 256 kbps | 修复前 | 6/12 (50%) | 0/6 | 10.1 s | 15.2 s | 6.9 s | 0.7 s | 6.0 s |
| SSH 远程 | D 300 ms ±40 · 5% · 256 kbps | 修复后 | 9/12 (75%) | 3/6 | 13.7 s | 51.5 s | 4.8 s | 0.9 s | 12.8 s |
| SSH 远程 | E 300 ms · 2% · 1 Mbps · 每 20 s 断流 3–10 s | 修复前 | 6/12 (50%) | 0/6 | 5.7 s | 8.0 s | 4.9 s | — | — |
| SSH 远程 | E 300 ms · 2% · 1 Mbps · 每 20 s 断流 3–10 s | 修复后 | 12/12 (100%) | 6/6 | 13.8 s | 51.9 s | 3.6 s | 0.3 s | 5.4 s |
| 手机/HD → Mac 中继 | A 150 ms ±20 · 1% · 2 Mbps | 修复前 | 12/12 (100%) | 6/6 | 4.7 s | 19.2 s | 0.6 s | 0.2 s | 0.4 s |
| 手机/HD → Mac 中继 | A 150 ms ±20 · 1% · 2 Mbps | 修复后 | 12/12 (100%) | 6/6 | 4.5 s | 19.1 s | 0.6 s | 0.3 s | 0.2 s |
| 手机/HD → Mac 中继 | B 300 ms ±40 · 2% · 1 Mbps | 修复前 | 18/24 (75%) | 6/12 | 4.5 s | 19.4 s | 1.1 s | 0.3 s | 0.3 s |
| 手机/HD → Mac 中继 | B 300 ms ±40 · 2% · 1 Mbps | 修复后 | 24/24 (100%) | 12/12 | 10.9 s | 48.3 s | 1.6 s | 0.7 s | 0.3 s |
| 手机/HD → Mac 中继 | C 600 ms ±80 · 3% · 512 kbps | 修复前 | 6/12 (50%) | 0/6 | 6.3 s | 10.2 s | 3.0 s | 0.7 s | 1.4 s |
| 手机/HD → Mac 中继 | C 600 ms ±80 · 3% · 512 kbps | 修复后 | 9/12 (75%) | 3/6 | 9.3 s | 39.5 s | 3.1 s | 0.6 s | 1.4 s |
| 手机/HD → Mac 中继 | E 300 ms · 2% · 1 Mbps · 每 20 s 断流 3–10 s | 修复前 | 9/12 (75%) | 3/6 | 4.0 s | 17.9 s | 1.3 s | 0.3 s | 0.7 s |
| 手机/HD → Mac 中继 | E 300 ms · 2% · 1 Mbps · 每 20 s 断流 3–10 s | 修复后 | 12/12 (100%) | 6/6 | 11.8 s | 48.0 s | 1.4 s | 0.3 s | 0.3 s |

512 kbps 和 256 kbps 档里，修复后唯一失败的是 4 MB 文件：理论传输时间分别至少 62 秒和 125 秒，超过了测试的 90 秒上限。应用里不设这个上限，会持续显示进度和「网络较慢」。放宽上限后的结果见 `dist-mobile/reviews/weak-network-t10/index.md`。目标档（300 ms + 2% 丢包）两条路径的预览成功率都是 100%（≥ 95%）。

**测试**：`node --test scripts/network-pace.test.mjs`；`cargo test --lib preview`（取消、退避、链路错误分类）；`cargo test --lib sftp_keeps`；`node scripts/test-space-workspaces.mjs --weak-preview`（慢速提示、进度、切换即取消、失败重试、轮询让路、主线程不阻塞；去掉轮询让路后测试失败）。

## 0.4.9 Monitor 整理连线、Room 界面与概览横滑

- 整理连线：tied-monitor.py 的 coordinate 新增 `routes` 和 `routes_clear`。`routes` 要求 Monitor 已启用、至少两名成员，420 秒内已有进行中的请求时拒绝；它写入 routes-proposal.json（`pending`），用 queue 的 routes_ticket 启动 worker，worker 调 propose_routes，用 safe_model_output 让模型返回 `{"routes":[{"from","to","why"}],"summary","roles"}`。checked_routes 校验 1–64 条连线、成员必须存在、不能自连、去重、DFS 拒绝环路，角色只保留给当前没有角色的成员。结果在锁内且请求仍是最新时写回。coordination() 返回 routesProposal，coordinate 保存前把它从状态里取出，不写进 coordination.json；关闭 Monitor 时删除建议。BOARD_REVISION 升到 20（ssh.rs 与 tied-exchange.py），helper 头版本 20，已有组在下次读取时升级。
- 前端：src/tied-organize.tsx 把建议里的会话 ID 换成成员 key（丢弃已不在组里的成员并去重），计算新增、断开、保留和角色建议，渲染按钮和建议卡。TiedGraph 新增 `organize` 和 `preview`：只在定向协作时显示整理入口，预览时画建议连线并标出新增，暂停连线编辑。应用建议时更新草稿连线、补空角色，并调用 `routes_clear`，保存仍走原来的 setup。useTiedInboxes 在建议进行中把设置页的刷新从 8 秒改为 2 秒。main.tsx 只在 onMemory 同一行加了 onOrganize，行数不变。
- Room 界面：新增 src/tied-room-controls.tsx（Avatar、成员选择器 Pick、TaskMark、Segmented、Stepper、Switch），共享的 SelectField 增加 `icon`、`className` 和 `menuWidth`。tied-room-view.tsx、tied-room-open.tsx、RoomPanel 和 tied-room.css 重写，只用主题变量；`.ov-body .co` 下的按钮和输入框样式选择器优先级更高，所以卡片规则统一写成 `:is(.room-panel, .ov-body .co) .room-card ...`。组织图可收起为头像条，状态存在 `happiest.room.compactChart`。
- 概览横滑：src/trackpad-scroll.ts 的手势发起区域去掉 `.overview-workspace`（0.3.17 加入），只保留 `.sidebar, .archive-dashboard`。触摸横滑本来就只从会话栏和归档页发起。
- 测试：scripts/test-tied-bridge.py 新增 test_monitor_route_proposal（未启用时拒绝、桩模型返回、重复请求拒绝、去重和理由、角色过滤、routes.json 不变、保存工作流后 routesProposal 不落盘、routes_clear，以及 checked_routes 的环路、自连、未知成员和空列表）；去掉环路检查或把 pop 改成 get 时测试会失败。scripts/test-space-workspaces.mjs 新增 Tied 设置里的整理流程（请求、等待、预览、关闭预览、应用、保存后连线和已有角色），夹具里故意放一条重复连线，去掉前端去重时测试失败；还新增在概览大页面上原生横滑和滚轮横滑都不切换空间，去掉修复时失败。scripts/test-tied-room-ui.mjs 改为新的结构：成员选择器的头像和状态、⌘/Ctrl+回车发送、验收开关、模板卡片、没有原生下拉框、头像条收起和记忆、任务线程里不出现底部输入框。

## 0.4.8 Room 面板与自动提交

- 界面：src/tied-room-panel.tsx 提供 useRoomPanel、RoomButton 和 RoomPanel。面板是 `.detail-docked` 右栏，和会话详情、网页预览互斥，用同一个右栏宽度；手机上用 Dialog 全屏打开。src/tied-room-canvas.tsx 是组织图画布，布局在 src/tied-room-chart.ts（纯函数，借鉴 Paperclip 组织图的 tidy tree 和直角连线，没有复制代码）。src/tied-room-view.tsx 只保留任务线程、动态、输入框和预算设置。工作概览去掉了 Room 视图，openRoom 回到工作区并打开负责人的会话。main.tsx 的「移除机器」对话框移到 session-dialogs.tsx，给面板接入腾出行数，行数上限降到新值。
- 自动提交：tied_room_wake 不再因为终端有人在看而只填入，去掉了 force 参数。agy_input.rs 的提交路径先读 `#{session_activity} #{session_attached}`：有客户端连着时，要求最近按键的秒数小于当前秒减一，也就是至少安静了一整秒；粘贴后 0.35 秒再读一次，变了就输出 unsent，不按回车。没有客户端时跳过安静检查，但回车前的比对仍然有效，期间有人接入也会让它变化。只读接管照旧拒绝。
- 调度：useTiedRooms 在 room_answer、room_user、room_open、room_state、room_import 成功后 400 毫秒内跑一次调度，不等 6 秒轮询；被拒绝的成员保留退避。room.py 的任务创建活动带上 member，指派也会点亮连线。
- 2026-12-26 在 macOS ARM64、tmux 3.8 上用独立 TMUX_TMPDIR 观察：通过 Happiest 的 attach 输入一个键后 60 毫秒内 `session_activity` 已更新为当前秒；新建会话和客户端接入也会更新它；窗格持续输出 3 秒只更新 `window_activity`，`session_activity` 不变。时间只精确到秒：按键发生在某秒的 0.9 时，0.1 秒后的下一秒检查会误判为安静，因此要求差两秒。
- 测试：Rust 新增 room_wake_yields_to_a_user_typing_in_an_attached_terminal（真实 attach，安静时提交、刚按过键时不写、粘贴期间按键时只留填入），去掉安静检查或回车前比对后这条测试都会失败。scripts/tied-room.test.mjs 新增组织图布局、两列中轴、成环保护、适应窗口和卡片状态优先级测试。scripts/test-tied-room-ui.mjs 改为驱动面板：组织图、节点切换终端、缩放复位、决策卡、任务线程、标签页、开启表单和手机全屏页。scripts/test-space-workspaces.mjs 在真实工作区里检查「等我处理」打开面板、节点切换会话、侧栏和标题栏按钮、切到组外会话时隐藏，以及回答后立即调度。

## 0.4.7 Tied Room

- 机制参考 Paperclip（github.com/paperclipai/paperclip，MIT）：任务领取、合并唤醒、带续跑方式的结构化决策卡、等待守卫、有上限的续跑和任务看门狗。只借鉴机制，没有复制代码，出处写在 src-tauri/src/ssh/tied-room.py 的模块说明里。
- 机器侧新增 room.py（Room 修订 1），随 exchange 与 context 升到版本 19，由 setup、join 和 upgrade 一起安装；旧组首次读取时按 roomRevision 触发升级。数据在组目录的 room/：room.json、tasks/T-n.json 与 .thread.jsonl、asks/A-n.json、queues.json、pairs.json、discussions/、notes.jsonl、activity.jsonl、watchdog.json，全部在 .membership.lock 下用临时文件加 os.replace 写入。关闭后整目录移到 room-archive/（保留 5 份），解散组时一并删除。
- Agent 命令挂在原有 CLI 上：room、task new|take|say|set|show、note、ask（含 --withdraw）；Room 开启时 send 变成按成员对计数的讨论，跨组 @ 和 --forward 仍走审批。连线用与 exchange 相同的 permits；反向信息只有完成和阻塞通知。协作说明在 Room 开启时替换审批相关的几行。
- 唤醒调度只在 Mac：src/tied-room-host.ts 每 6 秒由认领到 tied_room_claim 的窗口对开启的 Room 调用 room_queue，再按 room_wake_begin → tied_room_wake → room_wake_finish/room_wake_release 处理，同一时刻只写一个终端。tied_room_wake 复用 stage_ready_tied 的元数据与校验和检查，粘贴确认后 0.35 秒、且不在复制模式时才发送回车；用户正在查看的终端只填入，只读接管直接拒绝。明确拒绝按 5 秒起指数退避，tmux 没有回执时记为“结果待核实”并提示检查终端。额度低于房间设定比例的成员暂停唤醒。
- 这是对“回车留给用户”规则的一处有意例外，来自用户确认的方案：唤醒包仅在 CLI 空闲、输入框为空、未被查看且非只读时提交。其余 Tied 投递、设计批注和审批仍只填入。
- 续跑：提交后记录完成令牌。令牌变化（Stop 钩子）后至少两次观察为空闲且空闲满 10 秒，或见过运行后连续三次观察为空闲且满 30 秒，或提交已过 600 秒，才视为一轮结束；单次空闲采样不算。结束时若有进展、仍在排队、或成员没有可推进的任务（全部完成，或只剩有未完成 blockedBy 的阻塞、有待答卡的待审、有未完成复核任务的待审），就不续跑；否则 15 秒后再复查一次进展才发续跑，最多两次后标记“连续无进展”。排队中的续跑在成员此后有进展时撤回，不计次数。看门狗在全部成员空闲、无排队、根任务未完成且静止 90 秒后按状态指纹运行一次，先做规则核验，Monitor 启用时再让小模型复核；模型输出只接受 ok、wait、reopen、ask 四种结论，其余记入 rejected。
- 手机：tied_settings 的白名单加入 room_view、room_answer、room_user、room_state，唤醒相关操作只在 Mac。Mac 把待决定的卡片放进工作区快照的 roomAsks；Android 后台拉取后比对 room-notified.json，把新卡写入 room-notify.json，由 WorkspaceSyncJob.kt 发通知。配对后的第一次拉取只记录不推送。Android 13 以上在出现 Room 时请求一次通知权限，清单加入 POST_NOTIFICATIONS。
- 测试：scripts/test-tied-room.py（35 项，隔离 HOME，模拟 claude CLI 作看门狗模型）覆盖连线、领取冲突、唤醒表与合并、暂停与补发、回执与重复认领、等待守卫、续跑上限与标记清除、看门狗指纹去重与权限、预算暂停、来回上限、六种决策卡状态机、Monitor 补卡（空问题、陈述句、列表项、截断句和已用 ask 的轮次不补卡，补卡不改任务状态，可忽略）、续跑的轮次判定与进展复查、父任务不阻止完成（--blocks 仍阻止，确认卡列出未结束子任务）、--parent none 与 task set --parent 的权限和防环、工作流转任务、成员移除、大房间摘要限长和升级。逐项删去对应守卫后相应测试都会失败。scripts/tied-room.test.mjs 覆盖调度候选、退避、额度、模板与任务树。Rust 新增 tied_room 单元测试和两个隔离 tmux 测试：room_wake_submits_only_into_an_empty_idle_composer 和 room_runs_end_to_end_with_fake_members（三名原始模式假成员走完指派、讨论、完成通知、草稿拦截和用户验收）。scripts/test-tied-room-ui.mjs 与 scripts/test-space-workspaces.mjs 检查 Room 页、等我处理、调度退避和手机推送数据。
- Room 摘要随组读取一起返回，控制在 96 KiB 内（exchange 输出上限 256 KiB）：依次截短活动和白板、去掉已处理卡片、缩短卡片和任务文本，仍超出时只保留前面的待决定卡片并返回 hiddenAsks。列表长度不变，按序号回答依然有效；缩短过的卡片带 short，界面打开时通过 room_view 取全文。
- 2026-12-26 在 macOS ARM64、tmux 3.8 上用独立 TMUX_TMPDIR 运行以上 tmux 测试，没有向用户会话投递，没有使用新的 CLI 参数。看门狗沿用 Monitor 已记录的 claude -p / codex exec 调用。

## 0.4.6 工作台和跨机器文件中转

- 以 0.4.5 为基线。移除侧栏原生材质和 Hindsight。已保存的数据留在原处，Monitor 版本 19 停止提炼经验、发布项目笔记或把它们加入提示。Tied 职责仍在使用。
- 跨机器附件只在用户勾选并取得审批凭据后中转。Mac 协调两端已有的 Tied helper，配对手机沿用 Mac 审批通道。发送侧按会话当前工作目录逐级打开普通文件，拒绝越界、链接、隐藏文件和常见密钥名。最多 4 个文件，共 4 MiB。文件内容不经过 WebView，不写入跨组收件箱。接收侧再次核对对接人，在 /tmp/happiest-tied-* 的独立目录创建私有副本，由系统临时目录策略清理。副本更改不会写回。
- 中转完成后将替换过路径的指令保存到原审批凭据，再执行现有的终端检查和粘贴。传输失败时不尝试填入，明确拒绝只重试粘贴，回执不明时保留已批准指令供核对。回车仍由用户完成。
- scripts/test-tied-bridge.py 使用隔离的 HOME 验证跨组传输、文件范围、路由和凭据。scripts/test-space-workspaces.mjs 检查审批重试、分隔条、终端链接、Android 小数像素密度下的排版及只读缩放。scripts/test-design-capture.mjs 在本地 HTML 验证选取表单按钮不会触发提交。scripts/test-preview-design-ui.mjs 覆盖停靠及独立预览。

## 0.4.5 独立预览与 CLI 填入

- macOS 上 Tauri 的 webview_windows() 会排除包含子 WebView 的窗口。预览使用 windows() 查找工作台。独立窗口按会话键合并目标，优先使用拥有该终端的工作台，其次选择最近聚焦且列出该会话的工作台。工作台关闭时取消等待中的回执。预览的 draftKey 在移出、移回和恢复时保持不变，网页子视图不接收批注或终端权限。
- 2026-12-26 使用两个隐藏、禁用聚焦的 macOS 原生窗口，每个窗口均包含子视图。旧查询返回空列表。使用本地测试页面和模拟回执验证 web_preview_design 复制与发送携带 150 KB 模拟图片的中文批次。无头工作台测试另行检查 request.md、截图与 CLI 写入。
- Tied 审批和已连接终端的手动填入共用 src/tied-delivery.ts 中的 guardedPaste。返回 true 才算填入。仅明确返回 false 时短暂重试，重新检查原连接、只读和浏览状态。回执异常停止投递，提示核对终端。受保护的粘贴不追加回车。
- 回归覆盖 scripts/coordination.test.mjs、scripts/test-preview-design-ui.mjs、scripts/test-space-workspaces.mjs 和 Rust 的 floating_notes_follow_the_selected_terminal_across_workbench_focus_changes。另用独立 TMUX_TMPDIR 运行 agent_stages_to_the_pane_without_a_terminal_client，模拟 Codex、Claude Code 和 Antigravity 的输入框，检查粘贴内容与已有草稿保护。

## 0.4.4 Hindsight 记忆总览

- src/memory-overview.ts 按当前服务地址和命名空间读取本机副本。对组和目录建立索引后逐条匹配，按存储记录计数。多个组关联同一项目时，共享记忆只出现一次。未筛选时也能查看失去组或目录关联的旧记录。按空间筛选时保留个人记录并校验组和成员归属。
- src/memory-hub.tsx 与工作概览共用同一份索引。批量勾选按本机存储 ID 和版本绑定，改变筛选或页签会清空选择。写入前复核条目版本、待确认状态、有效期以及同项目、同范围、同归属、同主题的冲突，包括搜索结果以外的生效条目。逐条替换会额外比对当时展示的旧条目版本。更新沿用本机存储和已启用的同步队列，待确认记录不发往服务端。
- 运行 node --test scripts/hindsight.test.mjs 覆盖跨项目和跨命名空间隔离、绑定去重、冲突与并发修改。scripts/test-space-workspaces.mjs 使用四个项目的演示数据检查首页跳转、徽标计数、组合筛选、跳过冲突、替换旧规则和手机批量操作。

## 0.4.3 Tied 手动批准与终端填入

- 0.4.2 的手动批准先切换 Space 并连接终端，只尝试一次粘贴。无头回归在第一次返回 false、第二次可以接收的场景复现了退回收件箱的问题。自动投递由独立定时器重新尝试，触发条件不同。
- Mac 通常先用 terminal_auto_tied 将已批准的正文填入指定的 tmux 会话，成功后才打开对应 Space。只读、正在浏览历史或手机连接使用原终端的权限与模式检查。界面打开失败会给出已填入的提示，不再投递。工作概览中已展开的审批会阻止当前窗口自动填入该条原文。
- src/tied-delivery.ts 在同一份批准回执内处理手动投递。仅明确返回 false 才能再次尝试，首次尝试后的等待间隔为 180、360、720、1000 毫秒，3.5 秒后不再发起重试。每次检查会话标识、创建时间、成员关系、退出和 CLI 活动状态。网络操作自身还可能耗时。终端报错、回执丢失或返回非布尔值均视为结果未知，保留已批准的正文供核对。自动模式仍用原调度器。
- 2026-12-25 在 macOS ARM64 和 tmux 3.8a 上，用隔离的 TMUX_TMPDIR 执行 agent_stages_to_the_pane_without_a_terminal_client。以原始模式 PTY 模拟 Codex、Claude Code 和 Antigravity 的输入框，确认多行中文、括号粘贴边界及无附加回车，拒绝已有草稿和等待审批的输入框。未添加 CLI 参数，未向用户会话投递。另用 scripts/coordination.test.mjs 和 scripts/test-space-workspaces.mjs 验证状态变化、跨 Space 填入、工作概览审批和手机原连接重试。

## 0.4.2 Very Happy 网络访问

- 2026-12-25 在 macOS ARM64 上使用原生客户端只读请求 veryhappy.dev 首页，复现 CloudFront 返回的网络访问限制。0.4.1 每次新建的 HTTP 客户端丢弃 Set-Cookie，WebView 的 WebSocket 也无法复用原生 HTTP 的授权。不同浏览器个人资料之间的访问差异符合这个现象。未读取浏览器凭证值，也没有用真实账号做配对。
- 网络授权与账号登录独立。very_happy/access.rs 只接受 veryhappy.dev 根路径的 Secure、HttpOnly vh_edge_pass，或用户在本设备明确提供的单个访问凭证。只发往固定 HTTPS/WSS 地址，禁用重定向。成功登录或恢复后将可持久化的授权随原凭证写入系统安全存储。遵守服务端过期和撤销，最长保留七天。未声明时限的服务端会话 Cookie 只保留在内存中。旧版仅含 token 和 secret 的记录仍可读取。退出登录时清除授权和原生连接。
- 有网络授权时通过 Tauri Channel 和固定地址的原生 WebSocket 传输 Engine.IO 帧。Socket.IO 继续负责会话握手、心跳和重连。没有授权 Cookie 时保留原 WebView 通道。浏览器仅接收一次性配对公钥链接，用户自行核对指纹。
- 用 `cargo test --manifest-path src-tauri/Cargo.toml --lib very_happy` 和 `node --test scripts/very-happy.test.mjs` 验证 HTTP 及 WebSocket 回环、授权轮换、重定向、过期、配对和重连。单独执行 `cargo test --manifest-path src-tauri/Cargo.toml --lib live_access_check_without_credentials -- --ignored --nocapture` 只检查当前网络。工作台无头测试使用合成凭证，HD 的终端断言从 xterm 可见缓冲区读取，兼容 WebGL 渲染。

## 0.4.1 长期记忆与 Hindsight

**存储与信任范围**

- src/experience.ts 负责范围、相关性、状态、过期、同主题冲突和输入预算。个人库与项目库分开。Tied 组 UUID 是默认项目 ID，显式关联按机器和规范化目录或组 ID 匹配。组和成员还要检查 owner。跨项目推荐只搜索当前库的本地项目副本，迁入后需要确认。
- src/hindsight.ts 使用工作台 localStorage 分条保存设置、条目与同步状态。本机模式、不同服务地址和个人命名空间互相隔离。个人命名空间只是命名约定，部署共享服务时需要服务端认证与访问控制。敏感文本检查只覆盖常见格式，连接外部服务前应检查数据范围。
- 在干净的设备上先启动独立的 Hindsight v1 服务。应用不安装服务，也不代配模型。填写服务根地址，例如同一设备的 http://127.0.0.1:8888，外部服务要求 HTTPS。Android 上的回环地址指手机自身。服务端需要允许列举库、创建或写入库、检索、列举和删除文档。用同一受信任服务、命名空间和项目 ID 连接第二台设备。可选 Bearer 密钥通过测试后，在保存时按服务地址存入系统凭据库。
- src-tauri/src/hindsight.rs 仅允许工作台使用固定的 /v1/default/banks 路由。测试读取库列表，写入 memories，检索 memories/recall，按页读取 documents，按文档 ID 删除。禁止重定向，响应上限 2 MB。仅解析带有受管 hm- 文档 ID 和合法 happiest 元数据的条目。检索标签使用 any_strict，再校验作用范围、状态与有效期。
- 开启远程模式会发送检索词和已生效记忆的正文、主题、来源与范围等元数据。检索词可包含角色、标题、目标和步骤。不会将完整终端记录或脚本请求作为记忆提交给 Hindsight。待确认内容、使用记录和关联配置保留在设备。已填入的 CLI 草稿和既有投递记录独立于记忆删除。

**采集、同步与检索**

- Tied helper 18 在原 Monitor 提取中额外选择最多两条有行号依据的经验，校验原文、围栏和常见凭据，不额外启动模型。src/memory-events.ts 在启用时每 15 秒检查新事件，设计反馈变化后延迟 450 毫秒合并处理。只在本地采集开启时整理。组内规则仍以原协调记录为准。
- Web Locks 协调工作台之间的采集和推送。按事件生成稳定文档 ID。已生效条目写入，撤销或删除后清理远程文档。待写入批次每轮最多 12 条，失败保留本地状态并在一分钟后重试。可见工作台约每 5 分钟拉取一次，每页 50 条，手动同步可提前重试。缺失库、失败或不完整分页不会清理本机副本。删除核对使用拉取开始时的本地版本，避免依赖两端时钟一致。
- src/recall.tsx 先用本机结果，350 毫秒后异步补充远程排序。检索超时 3 秒，缓存最多 64 项、90 秒。每次至多 10 条，默认 1550 字符，按草稿剩余空间进一步缩减。不会等待检索结束才打开终端，迟到的结果不会重新填入草稿。
- 回归入口包括 node --test scripts/hindsight.test.mjs、python3 scripts/test-tied-bridge.py、cargo test --manifest-path src-tauri/Cargo.toml --lib hindsight 和无头 scripts/test-space-workspaces.mjs。用合成事件、双设备模拟存储、HTTP 回环和演示工作台验证。没有增加 CLI 选项。

## 0.4.0 Tied 协作与监督脚本

**数据与冲突处理**

Tied helper 和 board 的版本均为 17。读取旧组会升级两个脚本。组所在机器的 `coordination.json` 是工作流、用户记忆、处理标记与最近 24 次变更的来源。使用现有成员锁和原子替换。工作流和记忆写入必须匹配加载版本。逐项标记独立更新，最近 160 条保留在组内。没有组的提示、本机投递、设计验收与 Autopilot 配置使用设备存储。手机沿用直连或配对 Mac 的 Tied 通道。

`coordinate(generate)` 仅由用户触发。队列把请求交给组内 Monitor 的现有只读模型。模型调用期间释放成员锁，写回前检查发起时间、配置和成员。单独的 `proposal.json` 不参与路由。有效步骤最多 12 个，只能指派本组成员。自动填入沿用 Tied 路由和风险检查，并在人工验收或流程完成时暂停。

**投递语义**

`src/work-log.ts` 按记录分别持久化。空闲队列由 Web Locks 串行排空，核对创建时间，24 小时后放弃自动尝试。写 PTY 前先标为待核实，明确拒绝填入可重试，异常和丢失回执需要人工核实。普通 CLI 不替用户回车。Todos 沿用已有发送确认。Tied 的跨设备去重依据仍是原收件箱凭据。验收引用独立于截图和批注编辑器，成功填入后才建立。

**Autopilot v1**

仅在 Mac 工作台运行。每 30 秒检查到期计划，同一组通过 Web Locks 排他执行。使用保存的源码副本，源文件后续改动不会进入计划。脚本进程具有当前用户的文件和网络权限。隔离 Python 搜索路径与清理环境变量不提供系统沙箱。不要授权不可信的脚本。

- Python 3 从标准输入读取单个 JSON 对象，含 `version`、`group`、`pending`、`open`、`running` 和 `members`。成员字段为 `id`、`name`、`state`、`issue`、`agent`、`machine`。
- 标准输出只写一个 JSON 对象。必填 `status` 取 `ok`、`warn` 或 `fail`，`summary` 为非空字符串，可附 `suggestion` 供人审阅。执行目录为临时目录。源码限 32 KiB，输入限 64 KiB，标准输出限 16 KiB，错误输出限 4 KiB。超时 15 秒。记录最近 20 次结果，连续 3 次失败暂停。
- 2026-12-25 在 macOS 27.3.1 arm64 独立 PTY 检查系统 Python 3.9.6 的 `-I -c`。清空环境后通过 stdin 传入 pending 值 2，stdout 返回 warn、摘要 2 和隔离标志 1。Monitor 复用已有模型选项。

**验证**

运行 `node --test scripts/*.test.mjs`、`python3 scripts/test-tied-bridge.py`、`python3 scripts/test-tied-join.py`、`python3 scripts/test-tied-spawn.py`、`python3 scripts/test-session-archives.py`、`cargo test --manifest-path src-tauri/Cargo.toml --lib` 和两个无头脚本 `scripts/test-space-shortcuts.mjs`、`scripts/test-space-workspaces.mjs`。Monitor 测试使用隔离 HOME 和模拟 CLI 输出，实际运行升级、队列、工作进程和读取流程。

## 0.3.21 Android 会话密度与终端圆角

`WorkbenchSettings` 在桌面和 Android 复用外观偏好中的 `density`。Android 通过 `phone-workbench.css` 控制单行会话、Tied 成员和更多按钮的高度。组成员网格按内容排布，激活组的状态行独立占位。

`AndroidCorners` 单独保存本机的 `happiest.android.terminalCorners`。初始化时校验整数半径，失效的偏好回退到自动模式。自定义时用 `--custom-terminal-radius` 覆盖外框半径，按 HD 缩放换算为布局像素。自动模式移除覆盖，沿用窗口插件上报的圆角和安全区。

`scripts/test-space-workspaces.mjs` 使用 Android 视口覆盖舒适和紧凑行高、操作菜单、激活组摘要、普通会话的机器名、直角、自定义值记忆、恢复自动、跨布局重载、HD 缩放和文件覆盖层。

## 0.3.20 Android 后台同步和终端内缩

`android_system_bars` 返回设备圆角及原生容器已经扣除的左、上、右、下间距，单位为 dp。各角先减去相邻两边的平均间距，再换算界面缩放并扣除 CSS 外边距均值。终端与 HD 文件覆盖层共用同一组变量。无设备读数或下角被输入法遮挡时使用面板默认值。

`usePhoneWorkspace` 在页面隐藏时交接与前台请求相同的工作区元数据。Android 进程可执行时，退到后台和网络恢复会触发快速尝试。联网成功后每两分钟复查，失败后间隔五分钟。Handler 不主动唤醒休眠设备。JobScheduler 的网络约束任务提供退避重试，另有 15 分钟周期的持久任务应对进程回收和重启。系统决定实际运行时间，强制停止或省电限制会阻止或延后执行。关闭开关或取消配对会撤销任务。

`WorkspacePull` 通过 JNI 运行 `lan/background.rs`，无需 WebView。仅通过现有配对链路发送一次待同步元数据或拉取工作区，读取共享 Todos 的第一份快照，不连接终端。应用私有目录仅保存一份待发记录和一份工作区快照，沿用 Todos 的配对标识及缓存。写入前校验任务、配对、地址和前台版本。回到前台恢复快照时保留离线状态，终端授权只采信实时请求。Mac 端仍需打开 Happiest 并启用同步，设备必须能访问配对地址。

## 0.3.19 Android 窗口与额度显示

`useAndroidWindow` 在主题、空间底色过渡结束和窗口变化时，把工作台计算后的 sRGB 颜色传给 `android_system_bars`。Android 插件继续处理安全区和输入法，按亮度选择状态图标颜色。Android 12 起通过 `WindowInsets.getRoundedCorner` 读取四角并换算为 dp。CSS 按 HD 缩放与面板外边距调整，半径限制在 6 到 34 px。旧系统、无读数或键盘遮挡的下角沿用原面板半径。

`src/agent-usage.tsx` 的 Android 汇总仅选当前有效的 Gemini 分组，按时间窗口独立处理。缺失分组的旧数据不使用混合汇总值。其他模型组仍可在详情中查看，桌面端沿用原汇总方式。

`scripts/test-space-workspaces.mjs` 覆盖不对称圆角、键盘和无半径回退、HD 覆盖层、主题与空间换色，以及 Gemini 额度高于其他组和单项过期的情况。Android 15 ARM64 模拟器验证了 0 px 和 91 px 屏幕圆角，并比对状态栏和工作台相邻像素。

## 0.3.18 HD 文件预览与返回

HD 的双栏判断复用 `splitViewport`。工作区和详情各自经过 `RetainedSpaceViews` 包裹，旧的直接子元素选择器无法同时匹配两者。覆盖时用工作区的 `inert` 状态将两者固定在同一网格位置，保留终端尺寸与连接。窄窗口使用全屏详情，旋转和分屏调整不重建预览。

`TerminalReturn` 只给 HD 已打开终端的会话详情提供关闭回调。文件预览在 Android 返回栈中先于文件列表处理返回键，编辑弹窗和键盘仍优先。选择返回目标时跳过其他空间保留的隐藏详情。`scripts/test-space-workspaces.mjs` 验证区域重合、列表切换、不同宽度下的标题和操作、两种返回方式以及覆盖期间的终端输出。

## 0.3.17 看板资源与待做忽略

`src/overview-ignore.tsx` 将 Tied 组、成员、卡片 ID 与首次记录时间组成的键保存到本机 `happiest.overview.ignored.v1`。最多保留最近 5000 个键，其他窗口通过 storage 事件同步。写入失败时保留当前列表并提示。看板在 `collectOverview` 中拆分可见和隐藏待做，项目、计数及简报输入共用可见集合。忽略不会写回 Monitor、清除审批或变更 Todos 日程。

`src/overview-resources.tsx` 与空间栏通过 `useQuotaReadings` 共用额度缓存。前台每 5 分钟按机器合并请求，手动刷新间隔为 20 秒。跳过离线机器和未就绪的配对连接。读取失败时提示可能显示上次读数。每个额度窗口单独取最低已知余量，避免跨机器重复累计同一账户。设备概览复用会话状态，打开详情后再读取硬件信息。

`scripts/overview.test.mjs` 覆盖跨组同名卡片、任务更新、完成及重新创建。`scripts/test-space-workspaces.mjs` 使用模拟机器验证汇总、离线跳过、详情、忽略和恢复，并检查手机从资源区切回任务时忽略按钮在可视区内。

## 0.3.16 看板统计、刷新与模型简报

`src/overview-data.ts` 汇总 Monitor 上报的 todaySeconds。各机器按当地午夜切日。完成时间取 done 卡片的 last，限定在当前时刻及之前的 86400 秒。图表按经过时间分桶，跨夏令时仍有 24 桶。筛选范围内的项目名、主线、监控问题与计数经字段白名单和长度限制后供模型使用。缺少监控、已停用或报告错误的组不参与，最多 24 组。模型没有访问终端、发送 Todos 或批准任务的入口。

前台沿用 Tied 8 秒轮询，后台降频，隐藏后暂停。手动刷新先读已连接机器的会话，再通过 useTiedInboxes 排队读完整快照。部分失败保留上次数据。自动整理默认关闭，只在本窗口指定范围、前台、无搜索时运行。输入变化后等待稳定，同一窗口自动调用至少相隔 5 分钟。手动整理也经独立的 Rust 并发锁和 15 秒冷却。按模型、语言、范围、输入内容匹配结果，过期响应不展示。输出仅接受受限的 summary 和 next 纯文本。

2026-12-21 在 macOS arm64 独立 PTY 和临时工作目录以两个虚构项目验证 CLI。Codex CLI 0.179.0 用 `--no-daemon -a never exec --ephemeral --ignore-user-config --ignore-rules --skip-git-repo-check --sandbox read-only --model gpt-6.2-sol`，禁用 hooks、shell、MCP、apps、plugins、网页搜索，使用隔离的 CODEX_HOME，从 stdin 输入，-o 取得中文 summary 和 next JSON。相同参数以 gpt-6-luna 也成功，原 Todos 关联继续使用 Luna。Claude Code 2.1.353 用 `--print --safe-mode --no-session-persistence --model claude-haiku-5-5`，工具和 MCP 关闭，OAuth 登录过期，未得到真实 Haiku 结果。浏览器用模拟数据验证成功、失败和本地回退。

## 0.3.15 总览空间

`@overview` 是窗口内的临时导航目标。持久化、跨窗口和手机同步读取 storedSpaces，当前视图与终端聚焦读取 spaces。仅导航菜单和相邻空间快捷键计入总览，分配会话、重命名和数字快捷键沿用实际空间。退出后移除总览内容，已有终端沿用保留机制。侧栏滑动以稳定的 sidebar 容器为目标，预览替换会话列表时手势仍能完成。

`src/overview-data.ts` 仅在展示或预览总览时汇总未归档会话。先按包含机器的会话键定位项目，再在该组读取成员状态和近 24 小时任务。复用 Tied 收件箱、memberView、待审批队列与 Overleaf 本地审批记录。停用监控时不引用旧看板。总览不增加模型调用和远端轮询。

`src/overview-agenda.tsx` 使用现有 Todos 控制器和计划订阅，仅对唯一匹配的引用给出跳转。指令只在内存中保留，绑定当前写入会话，换写入会话即重置。单行最多 280 个 Unicode 字符。发送经过 requestUpdate 和原有的写入状态检查。手机走配对 Mac 的 send_shared_todo，需 Mac 在线。用户发送后编辑的新草稿不受旧请求成功回调影响。

单元测试见 scripts/overview.test.mjs。scripts/test-space-workspaces.mjs 用固定项目和模拟事件检查跨空间跳转、筛选、日期、写入失败重试、手机共享计划和连接复用，并在无头浏览器中截图。

## 0.3.13 Android WebView 工作台

手机和 HD 版由 Tauri WebView 运行同一个 React 入口。导航和额度共用桌面组件，触控布局见 `src/phone-workbench.css`。Android 在 `BackNavigationPlugin` 中处理系统栏、屏幕缺口和输入法占用的空间。WebView 按剩余尺寸布局，xterm 通过原有的尺寸监听重新计算行列。

运行 `node scripts/android-build.mjs` 时，脚本会清理 0.3.10 到 0.3.12 在生成项目里添加的 Compose 文件和依赖。升级沿用包名和签名密钥。手机直登 Very Happy 的快捷入口打开账号页，退出再进入插件页应回到插件列表。

`node scripts/test-space-workspaces.mjs` 覆盖空间、搜索、额度、会话菜单、Esc 单次输入、账号登录与恢复、远程文件和归档。2026-12-20 在无窗口 Android 15 ARM64 模拟器上用固定数据复查系统返回、键盘输入、末行可见性、滑动与深浅主题。分发 APK 由标准构建脚本单独生成。

## 0.3.10 Android 原生工作台（历史版本）

2026-12-20 在 macOS 27.0.1 arm64 上使用 Tauri CLI 2.12.6、JDK 17、Android SDK 36 / 37.0、NDK 27.2.12479018 和 Rust Android 工具链。配置 `JAVA_HOME`、`ANDROID_HOME`、`NDK_HOME` 后运行 `node scripts/android-build.mjs`。脚本从生成项目读取 Kotlin 版本，加入同版本的 Compose 编译插件，并复制 `src-tauri/android` 的源码和由桌面 SVG 生成的图标。不要直接维护生成目录。覆盖安装需要沿用同一签名密钥。

主 WebView 通过 `android_workbench` 向 Activity 发送显示状态，按钮只传动作编号。同一页面复用一个有序 Channel，旧版本的操作直接丢弃。键盘和工具栏的位置用实际布局像素回传，前端按设备像素比换算。运行 `node scripts/test-space-workspaces.mjs` 覆盖点击、旧事件、弹窗移交与完整工作台回退。

同日在隔离 PTY 执行 `tauri android build --debug --apk --target aarch64 --config <测试配置.json>`，以临时 frontendDist 和空 beforeBuildCommand 生成了独立测试包。Android API 35 ARM64 无窗口模拟器使用真实 Compose、Tauri 通道和 WebView，机器、会话、额度和终端输出使用固定数据。验证了搜索、滑动、菜单、深浅主题、中英文和系统返回。输入法展开、输入和收起后检查末行。测试配置仅用于模拟器，分发包重新用标准脚本生成。

## 0.3.5 macOS 渲染回归

运行 `node scripts/test-space-workspaces.mjs` 检查侧栏材质请求、运行中的会话、跨包中文和 ANSI 序列、切换与分屏。前端使用固定会话和模拟的 Tauri 命令。另用下列命令在离屏 AppKit 窗口检查实际材质的尺寸、复用、层级和移除行为。

```sh
xcrun swiftc src-tauri/src/mac_panels.swift scripts/test-sidebar-material.swift -o /tmp/happiest-material-test
/tmp/happiest-material-test
```

2026-12-20 在 macOS 27.0.1 的离屏 WKWebView 模拟前台状态。六个会话运行时，侧栏无限循环动画从 9 个降至 0 个。向真实终端事件入口连续传入 256 个 4096 字节的数据块，两轮解码并提交给 xterm 写入队列分别从 13 和 9 毫秒降至 1 和 1 毫秒。两轮均看到末尾标记。计时排除异步解析、绘制和网络传输。

同一组会话在 1280 × 900 无头 Chromium 中用 DevTools Tracing 记录 DrawFrame 事件。打开终端等待 5.3 秒后开始采样。

| 场景 | 采样时间 | 0.3.4 | 0.3.5 |
| --- | ---: | ---: | ---: |
| 前台静置，光标未聚焦 | 3.2 秒 | 385 | 0 |
| 光标聚焦并闪烁 | 3.2 秒 | 384 | 7 |
| 每 16 毫秒输出一行，共 120 行 | 2.3 秒 | 276 | 127 |
| 失焦并等待过渡结束 | 1.8 秒 | 0 | 0 |

连续输出时的主线程耗时在多轮测试中有波动。绘帧次数反映合成工作量，无法直接换算成 Mac 的 CPU 或 GPU 使用率。对比真实桌面时应保持显示刷新率、缩放、窗口尺寸、会话输出和背景内容一致，并计入 WebKit 与 WindowServer 的开销。

## 0.3.2 macOS Liquid Glass

编译 Mac 包时选用 macOS 26 或更高版本的 SDK。标准窗口按钮的外观由 AppKit 根据最终程序链接的 SDK 和运行系统决定。仅更新系统或单独更新 Swift 编译步骤无法保证三色按钮使用新版外观。使用 `xcrun --show-sdk-version` 检查当前 SDK，用 `otool -l src-tauri/target/debug/bundle/macos/Happiest.app/Contents/MacOS/happiest | grep -A6 LC_BUILD_VERSION` 检查产物。

2026-12-20 在 macOS 27.0.1 使用 Apple 已签名的 Command Line Tools 27.3 在临时目录构建。为构建进程设置 DEVELOPER_DIR、SDKROOT 和 PATH 指向同一套工具，系统默认的 15.5 SDK 保持原样。使用旧版工具重新构建时会退回经典样式。build.rs 按 SDK 主版本启用 Swift 和 Rust 的玻璃分支，运行时再检查系统版本。

当前 Tao / Wry 的纵向偏移以按钮高度为基准。离屏标准窗口实测旧版按钮外框 14 × 16 pt，间距 20 pt，新版 14 × 14 pt，间距 23 pt。切换 SDK 或窗口库后复核按钮垂直中心和窄栏宽度。前端测试只检查预留空间，无法绘制 AppKit 的窗口按钮。

## 0.3.0 macOS 工作台与终端原型

2026-12-20，Apple M4 Pro、macOS 27.0.1、Swift 6.1.2、Node 24.21.0。Mac 构建通过 xcrun swiftc 链接原生面板。命令栏和快捷外观面板使用 SwiftUI，右键菜单使用 AppKit。macOS 12 以下或原生调用失败时回退到工作台控件。完整设置和终端仍在 WebView 中。系统材质依赖 Tauri 的 macOS 私有 API，分发前需核对目标渠道要求。

独立离屏实验从 [Ghostty VT tip](https://github.com/ghostty-org/ghostty/releases/download/tip/ghostty-vt.xcframework.zip) 取 XCFramework，本次压缩包 SHA-256 为 `bbb441127521ef592a0b28591111b6c56a07e056c0af947cd2cd5d10a79a31c5`。tip 会变化。解压后运行

```sh
GHOSTTY_VT_MACOS=/path/to/ghostty-vt.xcframework/macos-arm64_x86_64 node scripts/terminal-prototype/compare.mjs
```

120 × 40，输入一万行含 ANSI 和中文的文本，共 638890 字节。三次独立测量如下。

| 路径 | 第一轮 | 第二轮 | 第三轮 |
| --- | ---: | ---: | ---: |
| Node xterm.js write 到异步回调，毫秒 | 13.72 | 10.60 | 8.68 |
| Ghostty VT 同步写入，毫秒 | 0.98 | 0.91 | 0.84 |
| CoreText 纯文本绘制，毫秒/帧 | 3.40 | 3.11 | 3.03 |
| Core Image 到 Metal，毫秒/帧 | 1.54 | 1.14 | 1.11 |

两种写入计时的调度开销不同。实验未覆盖 DOM、窗口合成、输入法、选区、tmux 网络和整帧呈现，不能据此推算用户看到的切换加速比。原型不随应用打包。真实桌面仍使用 xterm.js。

## 工程检查与 CLI 实测

2026-12-27，Council Room P1 使用 Tied helper 22，独立会议模块修订 1。macOS 27.3.1 arm64、Python 3.12.1，运行 `python3 scripts/test-council-pty.py`。临时 HOME、真实 PTY 和安装后的 `exchange.approval.py --as MEMBER --json council` 验证了 guide、start、list、show、represent、submit、follow、propose、receipt。Agent 裁决被拒绝。测试应用确认后，两个隔离组各自收到 2 和 1 条行动，按 received、running、verified 逐步回执。未使用用户项目、真实跨机器邀请或真实日程。接口、权限、时序与前端接入见 [Council P1 交接](docs/council-meetings.md)。

2026-12-27 在 macOS 27.3.1 arm64、Python 3.12.1 的临时 HOME 和独立 PTY 中运行安装后的 Tied helper 21（Room 修订 6）。用 `exchange.approval.py --as <测试成员> --json team` 分别读取授权与撤销后的数据。授权时 `result.council` 只含一条获准的公开资料、粗粒度状态和带时间的议题摘要，`bridges` 为空。撤销后再次读取，`council` 消失。未发真实任务。Mac 复用现有 `bridge_sync` 同步，机器失联或中转停止时，协调目录自上次续期起最多可读 30 秒。该期限只作用于新增的协调目录。

Rooms 数据接口为 `roomsData(source, now, filter)`，时间用 Unix 秒，范围是当前 Mac 工作区。组 ID 定位组，行键由机器、组和轮次组成。当前轮次与最多五轮历史分开，`room_view` 按元数据匹配历史轮次，`snapshot: true` 通过 `archiveRoom` 返回只读快照。历史快照不进入调度器。写留言和回答卡片均携带当前轮次 ID，旧客户端缺少 ID 时需更新后重试。读取时间与离线快照只在本次运行中保留。交付物兼容旧字符串，结构化项按 `order` 排序，`due` 为可选的本地日历日期，跳过已完成、已取消的条目。前端保存时附上编辑前的列表，写入端在组锁内检查。

验证入口包括 `scripts/rooms-data.test.mjs`、`scripts/test-tied-room.py`、`scripts/test-tied-bridge.py`、`scripts/test-tied-room-ui.mjs`，以及 Rust 的 `lan::workspace::tied_sync_tests` 和隔离 `TMUX_TMPDIR` 下的 `ssh::tests::room_`。大组数据测试只测聚合、计数和可达性，图的绘制与手势耗时需单独测量。

2026-12-20 在 macOS 的隔离 tmux 3.8a PTY 启动 codex-cli 0.179.0 和 Claude Code 2.1.353。二者均停在目录信任界面，未确认或提交。只读观察已有空闲输入框，Codex 的前台进程可能显示 bash，提示符带额外颜色重置，Claude Code 可能显示版本号，提示符后带不换行空格和暗色建议。用独立 TMUX_TMPDIR、原始模式 PTY 和模拟这些输入框的进程测试 stage_ready_tied，逐字节核对中文多行内容和括号粘贴边界，确认没有回车。测试也覆盖已有草稿、普通 shell、运行中及等待确认的拒绝路径。

2026-12-16 的 Mac 空间切换回归在无头工作台模拟原生抬手先于 WebKit 的合并滚动事件到达，复现旧版遗漏短促横滑。新版将位移和阶段放在同一原生事件流中，测试覆盖最后一段位移随抬手提交、连续反向横滑、多空间横滑、垂直滚动、取消和空间边界。Rust 测试验证抬手后的惯性事件不会进入空间切换流程。位移沿用 WebKit 的滚动方向约定。 [WebKit 滚动事件实现](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/dom/WheelEvent.cpp)

2026-12-16 在 Survey-Physical-AI 所在机器实测 tmux 3.4。该会话的输入框为空且显示空闲，`bracket_paste_flag` 返回空值。另起隔离的 tmux 套接字，用测试进程验证在相同状态下能填入单行设计文件路径，收到的字节不含回车或换行。运行中的请求和原会话输入框未用于投递测试。

2026-12-15 在登记失败涉及的 Linux 机器上通过已有 SSH 配置实测 Python 3.6.8。用临时目录、测试进程和合成日志执行实验 helper 的远程 attach 和 collect，返回进程状态与指标。macOS 隔离 tmux 测试验证 `outcome` 可保留跟踪命令退出码并登记经查验的实验结论。SSH 替身还覆盖主机名解析失败、小写别名重试和远端拒绝时无本地登记。

2026-12-15 的实验插件测试在 macOS 隔离 tmux 中执行 `happiest-exp`，覆盖会话授权、`run`、`attach`、预期更新、结果登记、取消授权与归档。短训练脚本验证进度、OOM/NaN、进程被杀和退出码；卡住判定使用有过期日志与低 GPU 利用率的固定样例。远程包装器以隔离 HOME 的 SSH 替身验证固定参数、启动、采集和退出状态，未连接用户的远程主机。模型复用 Tied Monitor 的非交互命令，在本机 CLI 替身上验证预期偏离、证据校验和 15 分钟／手动 1 分钟节流。未发送真实模型请求。

2026-12-15 在 macOS arm64 的隔离 PTY 实测 Tailscale 1.104.7。使用 `TAILSCALE_BE_CLI=1`，`/usr/local/bin/tailscale` 和应用内 CLI 的 `version` 与 `status --json` 均退出 0。实际状态为 Running，`Peer` 提供稳定节点 ID、带结尾点的 DNS 名、在线状态、最后在线时间及 IPv4/IPv6 地址；账户显示取 `Self.UserID` 对应的 `User.LoginName`。只检查了 `login --help`，实际登录和状态自动刷新使用模拟客户端验证。现有 Mac 已登录，且没有独立测试节点用于实测 russh 的 Tailscale SSH `none` 认证，因此本版沿用 SSH 认证和指纹检查。从 Tailscale 添加机器不会触发自动安装 Agent CLI。[Tailscale CLI](https://tailscale.com/docs/reference/tailscale-cli?tab=macos)

单元测试优先覆盖容易悄悄出错的解析、安全边界、持久化、迁移、并发、状态机和跨平台路径。测试调用生产入口，使用固定预期，并能在撤回修复后失败。界面通过截图或少量关键端到端流程验收。验证时用脱离桌面的 tmux、无头渲染器或隔离显示环境，测试应用保持后台运行。

`npm run check:rules` 会对比现有的 `main.tsx` 行数上限和每个 CSS 文件已有的色值，允许已有例外，报告新增超限和硬编码色值。比较以项目基线为准，无需 Git。新增界面使用现有主题变量，清理例外后同步收紧基线。

新增 CLI 参数或依赖行为时，用真实 CLI 在隔离 PTY 中启动并记录结果。记录应区分参数被接受、启动成功、登录后行为和真实状态事件。远端、其他版本或未覆盖能力保持待验证。

| CLI | 版本与日期 | 交互启动与匿名会话 | 恢复入口与状态来源 |
| --- | --- | --- | --- |
| Claude Code | 2.1.337，2026-12-07，Mac | 隔离 PTY 中 `--restricted --disable-slash-commands --strict-mcp-config` 进入初次配置界面。0.2.19 发布记录另有已登录交互与临时目录清理的实测。 | `--resume <id>`。Hook 和会话状态文件。需另补带日期的恢复和状态实测。 |
| Codex | 0.174.0，2026-12-07，Mac | 独立 `CODEX_HOME` 中以 `--no-daemon -s read-only -c features.plugins=false` 启动。0.2.19 发布记录另有已登录交互与临时目录清理的实测。 | `codex resume <id>` 或原生选择器。App Server 线程状态、后台终端和 Hook。需另补带日期的恢复和状态实测。 |
| Antigravity | 1.5.25，2026-12-07，Mac | `agy --sandbox` 进入登录选择界面。0.2.19 发布记录另有已登录交互的实测。 | 使用原生恢复入口及 Hook。需另补带日期的恢复和状态实测。 |

2026-12-08 在 Mac 的隔离 PTY 实测 Codex 0.174.0 的 `login status`。只使用 Finder 的系统 PATH 时，Homebrew 安装的 Codex 包装脚本因找不到 `node` 以 127 退出。补充 Homebrew 路径后，当前 ChatGPT 登录返回 0，空白认证配置返回 1 和 `Not logged in`。Todos 为探测与模型调用共用 CLI 搜索路径，并区分未登录与探测失败。

2026-12-07 在 Mac 实测 Claude Code 2.1.337 直接启动时发送 OSC 7501 探测。tmux 3.8 的原始 pane 流能读到未封装的 7501，普通 attach 下游读不到。开启 `allow-passthrough` 后只有显式使用 tmux DCS 封装的探测到达下游。Happiest 的只读附着、多端接回和未附着会话均依赖 tmux。接入需要独立管理 pane 原始流与探测应答所有权，并验证 Claude 在应答后停止更新窗口标题时的兼容性。目前沿用 CLI、Hook 和现有状态来源。登录状态仅在尚未绑定原生对话时识别 Codex 与 Antigravity 实测过的登录选择界面。

2026-12-09 在 macOS arm64 的隔离 tmux 套接字上实测 3.0a、3.4 和 3.8。旧分隔符在 3.4 上输出四个字面字符 `\037`，另两版输出字节 `0x1f`。三个版本的新格式都保留 `✳`，并转义标题、目录和指令中的竖线。用 3.4 和本机回环 SSH 验证活跃、空闲、已退出会话识别，以及两个客户端向同一个测试会话发送文本、重新附着后保持同一 pane PID。Tied 的成员状态、简报探测、看板状态、批准及向测试 pane 投递均通过。交互使用隔离测试进程和合成状态，未调用在线 Claude/Codex 模型，也未连接用户的 WSL2 PC。缺失 UTF-8 locale 时改用已安装的 locale，另测了只提供 `C.utf8` 的配置。

2026-12-10 在 macOS arm64 隔离 PTY 启动 Antigravity 1.5.28 与 tmux 3.8，确认 CLI 进入界面后设定 `bracket_paste_flag=1`。独立 tmux 回归测试用同样的粘贴模式验证了多行 UTF-8 原样填入、无提交按键，以及任务运行中和已退出时拒绝粘贴。实测期间未提交模型请求。

2026-12-14 的归档回归用隔离 tmux 验证原生会话 ID 留存、整组退出、Tied 清单停用和恢复，以及拒绝过期成员列表。摘要模型调用沿用 Monitor 的非交互入口，测试使用本地 CLI 替身；测试不会上传真实会话。无头工作台覆盖轮换空间、归档界面、指定空间恢复和新建 Tied 会话。xterm 测试启用 SGR 鼠标模式，确认点击普通 URL、OSC 8 链接及 Command 加本地文件只触发应用打开。

2026-12-12 在 macOS arm64 用 Antigravity 1.5.29 与 tmux 3.8 的隔离 PTY，核对了空白输入框、首次打开的输入占位语和目录信任界面的区别。Tied 只在明确识别到 Antigravity 输入框、光标、空闲提示和括号粘贴模式时填入。内置 Hook 的状态可滞后，Stop 的 `fullyIdle=false` 代表还有后台工作。 [Antigravity Hooks](https://antigravity.google/docs/hooks/)

### Git worktree、审阅改动与 Dia 设计模式（2026-12-16，macOS arm64）

2026-12-16 在 macOS arm64 的隔离 tmux PTY 中，用临时仓库实测 git 2.39.3（Apple Git-146）。`git worktree add -b 已存在的分支` 以 255 退出；工作区有未提交或未跟踪文件时，不带 `--force` 的 `git worktree remove` 以 128 退出；`git branch -d` 删除未合并分支以 1 退出，`-D` 以 0 退出；`git check-ref-format --branch` 对非法名称以 128 退出；`git check-ignore` 对被忽略文件返回 0、对已跟踪文件返回 1；`git diff --no-index` 有差异时返回 1。机器端 `git-tools.py` 据此只把 0 和 1 视为有效的差异结果，删除 worktree 时不加 `--force`，名称冲突时自动加后缀。helper 用 `-c core.fsmonitor=false -c core.quotepath=false`、`GIT_TERMINAL_PROMPT=0`、`GIT_OPTIONAL_LOCKS=0` 运行，经现有 SSH 连接以固定操作名和 stdin JSON 调用，不拼接 shell 参数，兼容 Python 3.6。`scripts/test-git-tools.py` 在临时仓库上覆盖创建、`.worktreeinclude`、路径穿越、主检出保护、删除和差异摘要。

Tied 新成员请求复用收件箱文件：`requests/` 存请求，`spawn-policy.json` 存允许的成员，`spawned.json` 记录谁开了谁。`scripts/test-tied-spawn.py` 覆盖默认关闭、8 人上限、角色和名称校验，以及只能结束自己开过的成员。

Dia 设计模式不新增常驻服务。Happiest 在 Mac 上每 30 秒把会话列表写到 `~/.local/share/happiest/dia-browser/design/targets.json`，Dia 启动的连接程序把用户发送的内容写进 `outbox/`，Happiest 每 3 秒取走并删除。连接程序只接受 targets 里列出的会话，文件名由它自己生成。元素读取代码 `extensions/dia-browser/design-capture.js` 同时被 Happiest 网页预览的设计模式复用（在 `web_preview_design.rs` 中拼接到 `web-preview-design.js` 前面，运行在名为 `dev.happiest.preview-design` 的隔离 WKContentWorld 里）。预览截图不需要扩展接口：页面脚本把元素滚动到可见处，用 `viewRect` 把 `getBoundingClientRect()` 换成 WKWebView 自身坐标（pt，左上为原点，按 visualViewport 的缩放和偏移换算并裁到可见区域；devicePixelRatio 只影响输出像素），Rust 用 `takeSnapshotWithConfiguration:`（`rect` 为该区域、`snapshotWidth` 最多 1200、`afterScreenUpdates`）截图并转成 PNG。预览窗口和工作台之间不新增服务：工作台发布会话列表时同时存在内存里供预览读取，预览发送时 Rust 按目标会话键把批次转给对应工作台，工作台复用 Dia 的写入和填入代码后回复结果（最多等 120 秒）。会话列表加了 space、group、tie 字段，连接程序升到第 3 版透传它们，插件升到 1.2.0。`scripts/test-design-capture.mjs` 用无头 Chrome 检查表单值、密码框、脚本和事件属性不会带出，HTML 截断在 8 KB，选择器唯一，并用替身的扩展运行时驱动设计模式列表，并通过 DevTools 穿透封闭的 shadow root 按分组和角色搜索目标会话。`node --test scripts/preview-design.test.mjs` 覆盖矩形换算（双指缩放、滚动、超出视口）、Dia 与应用两份目标分组逻辑一致、侧栏展开为目标、按预览标签页保存与清理、发送内容组装。`node scripts/test-preview-design-ui.mjs` 渲染真实的 WebPreview，中英文、深浅色各走一遍选择、写要求、搜索目标、关闭提示、恢复和发送。`scripts/test-space-workspaces.mjs` 检查工作台发布的目标按侧栏空间排列，并把预览批次写成 request.md 和截图、只填入终端。

2026-12-16，macOS 27.0 arm64：`scripts/test-preview-snapshot.swift` 在从不显示的离屏窗口里加载测试页，运行真实页面脚本和与 Rust 相同的截图配置。可见元素量得 40,30 200×100，截图四角和中心都是该元素的颜色；折叠线以下的元素先滚动到可见处，截图左上角是元素左上角的标记（坐标与 CSS 同向，不需要翻转）；2× 屏幕输出 320 px 宽的 160 pt 元素；比视口宽的元素被裁到可见宽度；页面自己的脚本看不到 `happiestPreviewDesign`。颜色有色彩管理带来的轻微偏差（纯蓝读回约 4,50,255）。

### Codex 双指滚动（2026-12-13，macOS arm64）

隔离 PTY 中实测 Codex CLI 0.177.3 与 tmux 3.8，使用临时 CODEX_HOME 和工作目录，`--no-daemon -s read-only` 进入全屏输入界面，未提交模型请求。观察到 `alternate_on=1`、`mouse_sgr_flag=1`，tmux 历史为 0；进入 copy-mode 后对话历史仍属于 Codex。Happiest 的旧路由仅在 `pane_in_mode=0` 时转发鼠标滚动，因此残留 copy-mode 会持续吞掉后续滚动。现在全屏且启用 SGR 鼠标的应用会先退出残留 copy-mode，再接收滚动；其他 tmux 模式保持不动，普通终端仍使用 tmux 历史。真实入口隔离测试覆盖上下滚动的精确输入字节、残留模式恢复、普通历史浏览与回到底部；残留模式测试在撤回修复时超时失败。此实测未覆盖所有远端 Codex 版本或所有最初触发 copy-mode 的时机。

2026-12-13 补充 PhysicalAI PC 实测：Linux x86_64、Codex 0.177.3、tmux 3.4。目标会话全屏但 `mouse=0`、`mouse_sgr_flag=0`、`history_size=0`；0.2.102 仅覆盖鼠标捕获已开启的残留 copy-mode，未覆盖此状态。先在 PC 的独立 tmux 服务器和附着 PTY 中启动真实 Codex，无模型请求；仅设置该 session 的 `mouse on` 后，Codex 自行恢复 SGR 捕获。随后同样设置应用到用户指定的会话，观察到 SGR 从 0 变 1、原 pane PID 不变、全局 mouse 仍为 off。0.2.103 在 Codex 启动、接回和滚动时设置 session 级鼠标支持；全屏且捕获尚未恢复时不再进入空历史或注入鼠标字节。新增原生入口回归先显式设置 session mouse off，再验证接回恢复捕获且不改变全局设置；该测试在 0.2.102 上超时失败。额外测试覆盖没有开启捕获的全屏 Codex 不进入 copy-mode。 对用户指定的真实 PC 会话再以无前台窗口的只读附着 PTY 验证 SGR 向上/向下滚动：对话内容确实移动，反向滚动恢复原浏览位置，输入框保持为空；未提交模型请求。

### 用户级 Skills（2026-12-09，macOS arm64）

设置里的 Skills 同步功能已于 2026-12-29 移除（Room T-3）。本节只保留各 CLI 用户级目录的实测记录；Happiest 不再读取或写入这些目录，也不删除用户已有的 Skills 和 app 数据里的 `skills-sync.json`。

| CLI | 用户级目录 | 实测 |
| --- | --- | --- |
| Claude Code 2.1.337 | `~/.claude/skills` | 隔离 PTY 启动到首次设置流程。独立 Skill 目录不属于 `plugin validate` 的插件校验范围。目录、frontmatter 和会话内重载以官方文档为准。 |
| Codex 0.174.0 | `~/.agents/skills` | 隔离 App Server 的 `skills/list` 识别 `name`、`description`，接受未知字段并跟随目录链接。运行中增加文件后，`forceReload` 无需重启可重新发现。真实 CLI 也识别了通过 Happiest 回环 SSH 安装的 Skill。 |
| Antigravity 1.5.26 | `~/.gemini/config/skills` | 隔离 PTY 到达登录页。CLI 二进制包含共享 Skills 路径，目录与官方说明一致。登录后的未知字段、链接和重载行为尚未实测。 |

同步保留完整的 YAML frontmatter。常用可移植字段为 `name` 和 `description`。此外，Agents 可解释各自的扩展字段，Happiest 读取说明用于列表显示。库与目标使用目录副本，顶层导入链接仅可解析到已知用户级 Skills 目录中的实际 Skill，包内禁止符号链接。 [Claude Code Skills](https://code.claude.com/docs/en/skills) · [Codex Skills](https://learn.chatgpt.com/docs/build-skills) · [Antigravity Skills](https://antigravity.google/docs/skills/)

终端输入带附着 ID 发送。SSH 通道和 Mac 配对的 TLS 通道都没有确认字节已进入目标 PTY 的回执。重新附着后的 ID 不同，无法可靠区分断开边界上已收到与未收到的按键。连接中断时界面会提示重新输入，发送结果不确定时提示核对终端中的内容。

Mac 从本机 SSH 配置列出明确的 Host 别名，递归读取 Include，并用系统 OpenSSH 解析连接地址。跳板由本机 OpenSSH 建立临时转发，目标机的主机密钥仍由 Happiest 核对。交互认证按 SSH 服务器给出的提示逐轮提交，回答仅用于本次连接。缓存仅存会话目录、名称、ID 等列表元数据。

## 1. 产品定义

Happiest 是一个面向 Claude Code、Codex 和 Antigravity 的跨机器终端管理器。用户添加一台常用开发机，保存 SSH 登录方式，选择项目目录，即可从 Mac、iPhone 或 Android 打开机器上的原生 CLI。所有机器的会话汇总在一个侧栏，点击即可回到正在运行的终端，或恢复该会话绑定的历史对话。在 Mac 上启动的会话可以用手机接回，反之亦然。项目文件可在各端的文件面板中查阅和传输。

参考 Happier 的「机器 → 项目 → 会话」交互，以及从原生终端接回会话的体验。Happiest 采用独立的工作台界面和局域网直连部署。Happier 本身提供应用、CLI 和中继服务，可作为产品参考。 [Happier 官方网站](https://happier.dev/) · [Happier 源码](https://github.com/happier-dev/happier)

| 范围 | 首版约定 |
| --- | --- |
| 客户端 | macOS、iOS、Android 同属首版，共用 Tauri 2 客户端和 Rust 连接逻辑 |
| 开发机 | 局域网内的 Linux 和 macOS，启用 SSH 与 SFTP，安装 tmux 和至少一个目标 CLI |
| 使用方式 | 单用户，多机器。按 IP 或主机名手动添加 |
| Claude Code / Codex | 使用远端 SSH 用户的安装、登录状态、工作目录和权限设置。发消息、确认工具调用和取消操作均在原生 TUI 内进行 |
| 部署 | 仅分发客户端。远端使用已有系统服务和 CLI |
| 当前边界 | 开发机共享 Happiest 会话定位信息。机器列表、置顶、工作空间和会话移除记录经 Mac 扫码配对同步，SSH 凭据与界面偏好各端独立保存。默认局域网直连，Mac 可选开放公网同步端口。无账户服务、云中继、浏览器版或 Agent 编排 |

这里的「只做前端」指交付一个可独立使用的客户端。普通网页的 WebSocket 接口需要对端支持 WebSocket 握手，现有 SSH 端口无法直接对接。Tauri 应用内的 Rust 代码在各设备本地发起 SSH，无需部署独立应用后端或在目标机器安装 Happiest 服务。手机和 Mac 分别连接同一台开发机，Mac 关机时，手机仍可访问其他在线开发机。客户端与机器之间的连接走局域网，CLI 访问各自模型服务沿用远端机器的网络与配置。 [WebSocket 标准](https://websockets.spec.whatwg.org/) · [OpenSSH](https://github.com/openssh/openssh-portable)

## 2. 界面和交互

Mac 工作台采用三栏。左侧显示跨机器会话，中央显示原生终端，右侧按需展开当前会话的项目文件。手机端把会话列表、终端、文件做成独立页面，点会话直接进入全屏终端。各端都显示会话的机器、目录、CLI 和连接状态。手机终端提供 Ctrl、Esc、Tab、方向键和 Ctrl+C，可通过系统输入法输入中文。软键盘弹出、旋转屏幕或切换前台时重新计算 PTY 尺寸。

Android 只构建一个通用 APK，共用 React、xterm.js 和 Tauri 客户端。普通布局分操作页和终端，HD 布局沿用 Mac 工作台；屏幕最短边不少于 600 dp 时默认 HD 布局，设置中可切换。

各设备通过独立的 SSH 连接访问开发机。扫码配对建立局域网 TLS 同步通道，双向交换开发机地址、端口、用户名、别名和最近打开的会话记录。Mac 本机的会话例外：扫码同时授予该手机终端权限，手机经同一 TLS 通道（TCP 47728）请求 Mac 列出、新建、结束会话，并通过长连接接入 Mac 本机的 tmux 会话，Mac 无需开启远程登录。终端长连接每 15 秒双向心跳，任一端 45 秒无数据即断开，Mac 随即释放对应的 tmux 客户端。旧版配对设备需重新扫码才能获得终端权限。机器按 SSH 端点合并，会话按端点和 tmux 标识合并。各设备校验 SSH 主机指纹并使用本端凭据。开发机返回实时会话、终端和文件数据。手机在前台轮询 Mac，同步断开时可继续访问开发机。配对码单次有效。Mac 可单独移除某台设备，也可停止同步撤销全部设备。同一地址 10 分钟内配对或令牌校验失败 8 次后，Mac 会暂时拒绝该地址的连接。设备列表显示本次运行期间各设备的最近连接时间和地址。

| 界面 | 行为 |
| --- | --- |
| 机器列表 | 新增、编辑、移除、测试连接。显示上次检查时间和结果，并分别显示 SSH、SFTP、tmux、Claude Code、Codex 的检测结果 |
| 新增机器 | 填写名称、地址、端口（默认 22）、用户名和认证方式。首次连接确认服务器指纹，认证成功后保存资料。密码或导入的密钥可自动记住，也可以关闭「记住凭据」 |
| 新建会话 | 选择机器、项目目录和 CLI。默认使用该机器上次选中的目录和 CLI。成功打开后将记录加入侧栏 |
| 会话侧栏 | 支持按机器分组、搜索标题和目录、置顶、重命名、结束并移除。点击条目后直接连接；连接失败时保留条目并显示可重试的原因 |
| 终端区 | 支持输入、粘贴、选择和复制、ANSI 颜色、原生键盘操作和窗口尺寸同步。切换条目只分离当前终端视图 |
| 文件面板 | 默认定位到当前会话的启动目录；支持目录浏览、刷新、复制路径、小文本预览、上传、下载、新建文件夹和重命名。删除、覆盖均需确认，首版仅删除文件或空目录 |

「结束并移除」确认后关闭对应的 tmux 会话，移除界面中的会话记录和 Tied 成员。删除记录按机器与 tmux 会话 ID 合并，优先于旧缓存。原生 CLI 历史仍保留。旧归档迁移把离线机器的清理待办持久化，重新连接后继续执行。

## 3. 技术方案与开源复用

```text
Happiest 客户端（macOS / iOS / Android）
  React + TypeScript + xterm.js
          │ Tauri IPC
          ▼
  Rust 应用层 ── 本地资料库 + 系统凭据存储
          │ SSH（russh）
          ├── PTY → tmux → Claude Code / Codex 原生 TUI
          └── SFTP → 项目目录
```

| 职责 | 选型 | 使用方式 |
| --- | --- | --- |
| 客户端外壳、打包 | Tauri 2 | 共用前端和 Rust 应用逻辑；系统权限、安全存储与文件选择按平台接入。 [Tauri](https://v2.tauri.app/start/) · [移动插件](https://v2.tauri.app/develop/plugins/) |
| 工作台 | React + TypeScript + Radix Primitives | 复用对话框、菜单和选择器；侧栏和文件列表用项目自己的布局。 [React](https://github.com/react/react) · [Radix Primitives](https://github.com/radix-ui/primitives) |
| 终端显示 | `@xterm/xterm` + `@xterm/addon-fit` | 用同一套终端控件显示两款 CLI；传输 UTF-8 字节、按键和 PTY 尺寸。 [xterm.js](https://github.com/xtermjs/xterm.js) |
| SSH、SFTP | `russh` + `russh-sftp` + 目标机 OpenSSH | 复用认证、主机密钥校验、PTY 和文件传输。开发第一阶段在三端验证密码、加密私钥、PTY 和 SFTP。 [russh](https://github.com/Eugeny/russh) · [russh-sftp](https://github.com/AspectUnk/russh-sftp) · [OpenSSH](https://github.com/openssh/openssh-portable) |
| 远端进程保留 | tmux | 在当前 SSH 用户下使用独立 socket，每个受管会话对应一个 tmux 会话。关闭客户端或断网后仍可重新附着。 [tmux 文档](https://github.com/tmux/tmux/wiki/Getting-Started) |
| 本地保存 | Keychain、Android Keystore + 带版本号的本地 JSON | macOS/iOS 凭据存本机 Keychain；Android 用 Keystore 中生成的密钥加密应用私有目录中的凭据。机器配置与缓存留在应用本地。 [Apple Keychain](https://developer.apple.com/documentation/security/keychain-services) · [Android Keystore](https://developer.android.com/privacy-and-security/keystore) |

应用代码主要负责机器和会话索引、连接生命周期、两种 CLI 的启动和恢复规则、文件面板和运行状态展示。PTY 由远端 SSH 提供。依赖版本进入锁文件，发行包记录所用组件的许可证及声明。

Shell360 已在 Mac、iOS、Android 上提供 SSH/SFTP，可参考其 Tauri、React 和 Rust 实现。其仓库采用 GPL-3.0，若评估直接复用源码，需要一并确定发行许可。 [Shell360](https://github.com/nashaofu/shell360)

## 4. 机器连接与本地数据

1. 连接时先校验 SSH 主机密钥。首次展示指纹供用户与目标机器核对，认证成功后保存；后续连接匹配已保存的密钥。已经保存的地址、端口或用户名发生变更时，按新连接重新验证。
2. 三端均支持 SSH 密码和导入私钥（含可选口令）。选择记住凭据时，认证成功后写入该设备的系统凭据存储。Mac 可额外支持本机 SSH agent，保存认证方式并在后续连接时使用；手机用系统文件选择器导入私钥。安全存储不可用时提示用户，并允许仅本次使用。
3. 认证后检查 CLI 路径及版本、tmux、工作目录访问和 SFTP。非交互 SSH 与用户终端的 PATH 可能不同，允许配置远端 CLI 的绝对路径。CLI 缺失或登录过期时给出检查指引，原生登录与工作区信任仍由远端 CLI 处理。缺少 SFTP 时文件面板单独显示不可用。
4. 应用启动后先显示本地缓存，将机器状态标为「未检查」。打开会话或手动刷新时更新该机结果；连接期间用 SSH keepalive 感知掉线。机器状态区分未检查、连接中、已连接、不可达、认证失败及主机密钥变更；显示缓存结果时带上最后检查时间。
5. 本地 Rust 应用层串行写入版本化数据，用同目录临时文件和原子替换提交。机器列表和已信任的主机指纹保存在应用数据目录的 `machines.json`，由 Rust 在连接时自行查找指纹，界面只在用户刚确认新指纹时传入。WebView 的本地存储仅作为首屏缓存；旧版保存在 WebView 中的机器和指纹会在首次启动时导入一次。
6. 非交互 SSH 不加载 `.zshrc` 等文件。远端命令会读取登录 shell 的 `PATH`（每 10 分钟刷新一次，最长等待 4 秒），缓存在 `~/.cache/happiest/login-path`，使 nvm、fnm、volta、bun 安装的 CLI 可被找到。
7. 状态 Hook、Claude 状态探测和额度查询依赖远端 `python3`。缺少时机器概览会提示安装命令。

| 记录 | 主要字段 |
| --- | --- |
| Machine | `id`、显示名、地址、端口、用户名、认证方式、`credentialRef`、服务器密钥及指纹、CLI 路径、最近目录、上次检查时间和结果 |
| Session | `id`、`machineId`、`agent`、`cwd`、标题、`tmuxName`、可空的 `nativeSessionId`、创建和最近访问时间、置顶状态 |
| Credential | 本地引用、加密后的密码或私钥及其口令。由本地原生层读取 |
| 运行时连接 | SSH 连接、PTY 通道、挂载视图、检测与重连状态，保留在内存 |

CLI 对话历史由远端 CLI 保存，终端画面由 tmux 维持。应用侧栏只缓存定位信息。机器离线时仍可查看本地列表。

### 4.1 手机与 Mac 共享会话入口

每台开发机在对应 SSH 用户的私有目录维护会话索引，每个 Happiest 会话对应一条版本化记录，包含应用会话 UUID、CLI 类型、启动目录、tmux 名称及已验证的原生会话 ID。首个客户端建立远端记录后再启动 tmux；绑定历史 ID 时更新同一条记录。通过已认证的 SSH/SFTP 读取，写入用同目录临时文件原子提交。索引由目标机保存，通过 SSH 按需读取。首次在另一端添加并验证同一台机器、登录同一 SSH 用户后，打开或刷新侧栏即可发现条目。远端索引和本地缓存按机器与 SSH 用户隔离；密码、私钥、偏好和对话正文各自沿用自己的存储。

索引是共享定位信息的来源，tmux 探测决定进程是否存活。新建或绑定如遇索引写入失败，显示待重试，避免把该记录显示为可跨设备恢复。索引需要 SFTP；若机器关闭 SFTP，基本终端连接仍可用，侧栏仅保留本地条目。

## 5. 会话生命周期

### 5.1 新建与附着

1. 验证远端目录和 CLI，生成应用会话 UUID 及由该 UUID 派生的 tmux 名称。先写入本地待启动记录及远端索引，再创建远端会话，以便客户端崩溃后重试时仍可找到同一条记录。在缺少 SFTP 的机器上可进入仅本机登记的终端模式。
2. 在指定目录启动原生 CLI。Claude Code 用 `claude --session-id <uuid>` 预先绑定 ID；Codex 用 `codex` 启动。每次明确新建生成新的应用 UUID。连接重试复用原 UUID。
3. 在 SSH PTY 内附着 tmux，按 xterm.js 的实际行列数申请 PTY。xterm.js 用终端控制序列渲染远端输出，键入内容经通道送回原生 CLI，尺寸变化调用 SSH 窗口调整。限制 IPC 输出缓冲，渲染器处理变慢时暂停读取，恢复后继续。
4. 同一个条目的并发点击合并为一次连接操作。创建时以 tmux 会话名作为唯一键；遇到已存在或远端结果超时，先查询该名称再附着，避免重复启动。保留已退出的 pane 以展示启动报错和退出码，显式重启时再处理死 pane。

[Claude Code CLI 文档](https://code.claude.com/docs/en/cli-reference) · [Codex CLI 文档](https://learn.chatgpt.com/docs/cli/reference) · [russh](https://github.com/Eugeny/russh)

### 5.2 点击侧栏条目时的恢复顺序

| 远端状态 | 点击后的行为 |
| --- | --- |
| tmux 会话仍运行 | 重新附着，回到同一 CLI 进程。若另一端正在控制，则进入只读视图，接管后可输入或处理原有的权限提示 |
| CLI 已退出或远端重启，且有已绑定的历史 ID | 在保存的项目目录创建新的 tmux 运行实例，执行 `claude --resume <id>` 或 `codex resume <id>` |
| Codex 已退出且缺少历史 ID | 打开原生 `codex resume` 选择器。用户选定对话后，可以把 ID 保存到对应条目，后续点击直接恢复 |
| 恢复失败、工作目录不可用或从未形成可恢复历史 | 显示 CLI 错误或目录错误，提供重试、编辑目录、打开原生选择器或显式新建对话 |
| 机器不可达或认证失效 | 保留条目及上次连接信息，提供重连或更新凭据入口 |

首版提供「绑定历史会话 ID」入口。Codex 新会话的进程可直接重连，持久恢复所需的 ID 可由用户从原生界面获取并保存，例如通过 `/statusline` 显示 session id。用户若在 TUI 内执行 `/resume`、`/new` 或 fork 等切换对话的操作，可以更新侧栏条目所绑定的 ID。远端历史需要可恢复时，应先完成至少一轮实际对话再验证。产品按 ID 恢复，避免同一目录有多个对话时选错。Codex 官方 hook 提供自动绑定的验证路径，见第 9 节。 [Codex 原生命令](https://learn.chatgpt.com/docs/developer-commands) · [Codex 恢复命令](https://learn.chatgpt.com/docs/cli/reference#codex-resume) · [Claude Code CLI 文档](https://code.claude.com/docs/en/cli-reference)

网络断开时展示「连接中断」，暂时禁用输入并停止发送按键。恢复连接后重新附着，避免重复提交提示词。连接断开时的会话进程状态标为未知，远端探测成功后再更新。侧栏只显示传输和进程状态，Claude Code 或 Codex 的模型状态以 TUI 为准。

### 5.3 设备切换与手机后台

同一远端会话已有客户端控制时，另一端默认以只读方式打开，显示「接管终端」操作。用户点击后通过 tmux 的 `attach-session -d` 分离其他客户端并接管当前终端。控制权检查与附着在远端按会话串行执行，处理 Mac 与手机同时打开的情况。只读端使用 tmux 的只读附着和尺寸忽略选项。重连发现其他设备正在控制时回到只读。 [tmux 手册](https://man.openbsd.org/tmux)

手机锁屏、切到后台或系统回收应用时，远端进程由 tmux 保持。回到前台重新检查连接，必要时重连并恢复上次打开的条目。上传下载中断时保留可重试状态。Wi-Fi 路径不可达时显示连接原因；首版远程范围为可达的局域网。

### 5.4 Agent 运行状态

| 状态 | 来源 | 侧栏显示 |
| --- | --- | --- |
| 运行中 | Claude/Antigravity Hook、Claude 会话状态文件、Codex App Server 的活动轮次或后台终端 | 绿点脉冲，空间圆点外转圈 |
| 待确认 | Claude 的 `PermissionRequest`、`Elicitation`、`AskUserQuestion` 和权限通知；Codex 线程的 `waitingOnApproval`、`waitingOnUserInput` | 蓝点闪烁，底栏优先显示「需要确认」，空间圆点显示蓝环 |
| 空闲 | 回复结束、空闲通知 | 黄点 |
| 未知 | 尚未收到 CLI 状态 | 灰点 |

待确认不会触发完成提示；用户处理后回到运行中，结束时再提示完成。

## 6. 文件管理

- 用已验证的 SSH 连接打开独立 SFTP 通道，共用机器认证，文件传输与终端输入各有通道。列表按需读取，上传和下载走流式传输，显示进度、取消和失败重试。
- 路径使用远端 POSIX 格式，客户端通过 SFTP 解析路径和读取元数据，文件面板支持返回项目目录。符号链接显示目标路径，权限由远端 SSH 用户决定。文件面板的起始路径是便利入口。
- 小文本只读预览，以纯文本展示。首版预览上限设为 256 KiB，二进制和超限文件提供下载。
- 上传先写到同目录的临时文件，再用服务端支持的重命名提交。普通上传用目标已存在即失败的提交方式，避免检查重名后有其他进程创建同名文件。确认覆盖后才允许替换，服务端缺少所需覆盖能力时提示改用新文件名。下载先写本地临时文件，完成后在 Mac 保存到用户选择的位置，在手机通过系统文件选择器或分享面板导出。取消或失败时清理临时文件，并保留已存在的成品。

## 7. 进程边界

- Tauri WebView 只加载打包的本地界面，通过 capabilities 和受限命令提供明确的操作，如 `machine.test`、`machine.save`、`session.open`、`session.detach`、`session.end` 和 `files.list`。Rust 应用层校验调用来源、条目归属和参数，按活动终端通道收发数据。
- 主机指纹改变时中止连接，展示旧值和新值供用户核对。密码、私钥口令与密文留在凭据链路中，机器列表及诊断日志只显示认证方式、引用与结果。CLI 的账户令牌由远端 CLI 管理。
- 启动命令由已知 CLI 和固定操作生成。远端路径、CLI 路径和 ID 分别校验并按远端 shell 规则编码，在支持的系统上使用固定的引导方式。文件操作走 SFTP 接口。覆盖空格、引号、Unicode 和前导连字符路径的测试。
- 终端输出交给 xterm.js 处理。OSC 52 默认允许写入 UTF-8 文本（上限 64 KiB，设置可关），查询请求不接触系统剪贴板。链接打开由用户触发。保留用户主动复制、粘贴和 CLI 原生确认。
- Dia 浏览器不在 Happiest 进程里运行。Happiest 只把插件、连接程序（`src-tauri/src/dia-browser.py`）和本机消息通道登记文件写到用户目录（Dia 从 `~/Library/Application Support/Google/Chrome/NativeMessagingHosts` 读取登记文件，不读自己的配置目录），启动时按内容更新已安装的文件。连接程序由 Dia 启动，在 `~/.local/share/happiest/dia-browser/dia.sock`（权限 0600）上接收 `dia-browser` 命令的请求。插件只接受固定 ID 对应的连接程序，网站授权只在 Dia 弹窗中给出；通过 socket 只能撤销授权，不能扩大授权。插件不读取 Cookie，网页内容按不可信数据返回给 Agent。

[Tauri Capabilities](https://v2.tauri.app/security/capabilities/) · [xterm.js 安全指南](https://xtermjs.org/docs/guides/security/)

## 8. 开发顺序与验收

首连前处理平台局域网权限。Apple 平台配置局域网访问说明，并在启用沙盒的 Mac 构建中验证出站连接；Android 按版本及目标 SDK 处理权限，目标 SDK 37 或更高时按 Android 17 指引请求 `ACCESS_LOCAL_NETWORK`。权限被拒绝时，界面提供系统设置入口，避免误报 SSH 认证失败。 [Apple 局域网权限](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy) · [Android 局域网权限](https://developer.android.com/privacy-and-security/local-network-permission)

2026-12-07，macOS 隔离 PTY，tmux 3.8 与 Vim 实测：显式声明剪贴板支持、启用剪贴板写入并关闭查询后，外层终端收到 Vim 的 OSC 52 写入序列。

| 阶段 | 交付与验收 |
| --- | --- |
| 1. 验证端到端终端 | 用 Mac、iPhone 和 Android 实机连接 Linux、macOS 开发机，验证两种 CLI 原生确认、中文输入、复制粘贴和窗口尺寸。手机同时验证软键盘、触控滚动、旋转和局域网权限 |
| 2. 机器与凭据 | 新增并测试两台机器，分别走密码与加密私钥认证，重启应用后无需重新填写已保存凭据；在三端验证凭据保存和解锁失败，另测 Mac SSH agent、密码错误、密钥变化和 CLI 不在 PATH |
| 3. 集中会话与恢复 | 两台机器分别建会话，在同一目录创建两条并验证条目不会互串。在 Mac 与两类手机之间双向发现和接回同一会话，验证只读与显式接管、Mac 关机、手机锁屏和应用被系统回收。模拟局域网中断后接回原进程。退出 CLI 或重启远端后，Claude 和已绑定 ID 的 Codex 恢复原对话；未绑定 Codex 进入原生选择器。验证快速重复点击、启动回执丢失和首次提示词发送前退出 |
| 4. 文件和打包 | 浏览目录、预览文本、往返传输并校验文件内容，验证同名冲突、取消、路径特殊字符、权限失败及传输中断。完成 macOS 签名安装包、iOS 真机测试分发和 Android 签名测试包。三端重装后分别验证「加机器 → 接回已有对话 → 下载文件」 |

首版通过上述验收后即可供个人使用。跨设备同步机器配置、自动绑定 Codex ID 和已有历史浏览已实现；Windows 客户端与 iOS 打包仍待评估。

## 9. 远程 Agent 集成候选

| 方案 | 可复用能力 | 接入代价与适用场景 |
| --- | --- | --- |
| Codex App Server | 官方 JSON-RPC 接口。可用 `thread/list` 和 `thread/read` 发现历史，也提供会话启动、恢复、事件和审批 | 用 SSH 在目标机按需拉起现有 `codex app-server`，通过无 PTY 的 stdio 通道查询，无需额外开端口。适合给原生 TUI 补充历史列表。历史列表本身无法确定同目录的某个 tmux pane 当前对应哪个对话。 [官方文档](https://learn.chatgpt.com/docs/app-server) |
| Claude Agent SDK | TypeScript SDK 提供 `listSessions()` 和 `getSessionMessages()`，也能以结构化接口继续对话 | 可在远端用同一 SSH 用户运行 SDK 查询历史，需准备运行时和 SDK。当前通过 `claude --session-id` 已可绑定新会话，等需要浏览客户端之外创建的历史时再评估。 [官方 SDK 参考](https://code.claude.com/docs/en/agent-sdk/typescript) |
| Agent Client Protocol（ACP） | 统一客户端与 Agent 的消息、工具事件和权限请求。可复用现成的 Claude 与 Codex 适配器 | 在远端运行适配器，客户端可通过 SSH 转发 stdio。列出和加载历史要检查适配器声明的能力，并验证能否读到同账号原生 CLI 历史。适合以后新增统一聊天面板；接回正在运行的原生 TUI 仍由 tmux 完成。 [ACP 传输](https://agentclientprotocol.com/protocol/v1/transports) · [会话列表](https://agentclientprotocol.com/protocol/v1/session-list) · [Claude 适配器](https://github.com/agentclientprotocol/claude-agent-acp) · [Codex 适配器](https://github.com/agentclientprotocol/codex-acp) |
| Happier 自托管 | 可直接复用多 Agent 会话同步和终端接回体验 | 完整接入沿用 Happier 的机器侧 CLI / daemon 和中继部署。适合接受这套部署后直接复用现成产品能力。 [终端接回说明](https://docs.happier.dev/apps/cli) · [自托管说明](https://docs.happier.dev/self-hosting) |
| Tabby + SFTP 插件 | 复用桌面终端、SSH 配置、凭据管理、插件机制和文件传输 | 作为 Mac 交互和插件生态参考。cctabs 提供 Claude/Codex 命名标签和恢复，可借鉴其会话组织。 [Tabby](https://github.com/Eugeny/tabby) · [SFTP 插件](https://github.com/wljince007/tabby-sftp-tab) · [cctabs](https://github.com/generativereality/cctabs) |
| Termish | iOS/Android 的终端、手机键盘、SSH 和 SFTP；原生 Agent 聊天通过 SSH 启动随应用提供的远端 Rust Bridge | 可参考移动端输入和会话交互。其结构化聊天需要远端 Bridge，适合以后评估。 [Termish](https://github.com/farlume/termish) |

### 验证优先级

1. **先验证 Codex 官方 `SessionStart` hook 自动绑定。** Codex 会通过 stdin 提供 `session_id` 和 `cwd`。在用户启用并信任 hook 的机器上，验证能否将该 ID 与本次启动的应用会话准确关联。只记录会话 ID 和对应关系，经现有 SSH 读取，不采集提示词和转录。验证同一个目录并行开两条会话、在 TUI 内切换会话、进程退出后按 ID 恢复，以及缺少 hook 或用户未信任时回到手动绑定或原生选择器。 [Codex Hooks 文档](https://learn.chatgpt.com/docs/hooks)
2. **需要从侧栏发现现有历史时，再验证 Codex App Server。** 通过 SSH 启动短生命周期的 stdio 进程，只请求列表和必要元数据。用同一 SSH 用户和同一套 Codex 配置，验证列表能看到已有 TUI 历史，选择后仍能通过原生 `codex resume <id>` 继续。若本机还存在其他 Codex 账户，核查列表的账户筛选语义。 [Codex App Server 文档](https://learn.chatgpt.com/docs/app-server) · [账户维度的本地历史](https://github.com/openai/codex/blob/main/codex-rs/app-server/README.md#local-history-by-account)
3. **三端共用客户端方案。** 按第 8 节先验证 Tauri 的 SSH/SFTP、终端输入和设备接回，再投入侧栏和文件面板开发。Tabby 只作为桌面交互参考。

以上比较基于项目文档和源码说明。适配器的历史兼容性、hook 对当前安装版本的支持，以及 Tauri 三端的连接和原生终端体验需要在实际设备与开发机上验证。

## Todos CLI 实测

2026-12-27，macOS 27.3.1 arm64、Python 3.12.1，`scripts/test-council-pty.py` 在临时 HOME 和 PTY 运行 happiest-todos v2 的 `preview FILE --json`、`write --base REVISION FILE --json`、`merge --base REVISION --original OLD FILE --json`、`show --json`。旧版本写入失败，重新合并后保留会议来源。已有计划的替换写入需带 show 的 result.revision，首次建立可不传。revision 只代表内容，文档格式仍为 version 2。勾选单独保存。

2026-12-07，macOS ARM64，隔离 PTY 与临时工作目录。

| CLI | 版本 | 实测选项与结果 |
| --- | --- | --- |
| happiest-todos | 1 | 用临时 HOME 执行 `help`、`show`、`write FILE`、`write -`、`done`、`undone` 与 `--json`。重写保留同 ID 的勾选。 |
| Claude Code | 2.1.337 | `--print --safe-mode --no-session-persistence --model claude-haiku-5-5`，关闭工具和 MCP。经 stdin 提交 Todos 提示词，返回可校验的关联 JSON。 |
| Codex | 0.174.0 | `--no-daemon -a never exec --ephemeral --ignore-user-config --ignore-rules --skip-git-repo-check --sandbox read-only --model gpt-6-luna`。临时 Codex 目录引用现有 CLI 登录，关闭命令工具、应用、插件、Hooks、MCP 和网页搜索。stdin 输入产生关联 JSON，临时目录没有新增会话记录。 |

后端集成测试在隔离 tmux 与回环 OpenSSH 上各运行一次固定的测试 Agent。验证更新指令进入空提示框、写入后推送新快照，以及勾选变化返回。无界面 Chromium 使用合成数据验证界面层，包括切换空间、跳转到 Tied 成员及关闭浮窗。

2026-12-07，隔离 PTY 实测 `happiest-todos` v2 的多日写入、未来条目完成状态、v1 更新保留其他日期，以及 `show --json` 完整返回未来计划。

## Overleaf

2026-12-31，在 Happiest 0.4.65 上按 [Stet 调研及交互取舍](docs/overleaf-paper-review.md) 更新 PDF 审阅区。验证环境为 macOS 27.3.1 arm64、Python 3.9.6、tmux 3.8a、Node 24.21.0、Rust 1.100.1，未打包。用独立 HOME 和含 `overleaf` 的专用 TMUX_TMPDIR 运行 `cargo test --locked --manifest-path src-tauri/Cargo.toml --lib isolated_agent_cli_obeys_session_boundaries_and_revocation -- --ignored`。先验证旧 CLI 无法提供选项。更新后在真实隔离 PTY 运行 `happiest-overleaf.py feedback "$replyId" --option '限定结论' --option '补充实验' < answer.txt`，得到 `answered`，审批计数仍为零。相同回复再次提交仍成功，替换方案或撤销授权后提交被拒绝。旧调用读纯文本，显式请求结构化回复时取得正文和有序选项。有待回复问题时，`context` 才提示这个参数。另在隔离 PTY 跑通终端暂存测试。

验收使用无头 Chromium 和临时 Playwright 1.66.1 WebKit 27.2，均运行 `scripts/test-overleaf-paper.mjs` 的同一组操作。WebKit 通过临时运行器把测试的鼠标、键盘、视口和截图请求映射到 Playwright，未给项目添加依赖。复现旧的回复到达时移除输入框问题，验证延迟回复和手动重试、选项转草稿、两轮追问、撤回未发草稿、页边编号、暂缓和恢复、搜索、局部快捷键、240 像素宽的编辑区、展开后手动调整宽度、过期提示和回到阅读模式。截图使用测试项目，见使用说明。沿用人工确认的 CLI 填入、原有编译与逐段审批流程。Node 全套、Rust 常规测试及工作台回归另行执行。

2026-12-31，macOS 27.3.1 arm64、Python 3.9.6、tmux 3.8a、Node 24.21.0、Rust 1.100.1，以 Happiest 0.4.65 为基线，未打包。[PDF 评阅和改稿](docs/overleaf-paper-review.md) 在原有批注中加入任务选择、跨页对照、评语回传、建议关联与新旧选区比较。绑定接口只为当前会话附加已回复的问题 ID，正文按需读取。评语不能写稿或产生审批。批注发送复用受保护的手动填入路径，短指令的通用投递记录仅存条数，长指令保留暂存路径。

在隔离的 HOME、TMUX_TMPDIR 和模拟论文中，实跑 `happiest-overleaf.py context`、`--json context`、`read main.tex`、`feedback "$replyId" < answer.txt`（同样从 stdin 管道输入中英文评语）及 `propose`。未登记和撤权后的回答均被拒绝，重复提交同一评语返回同一回执，评语没有进入审批队列。另用隔离的 tmux 终端验证无前台客户端时的手动填入。Rust 测试分别为 `isolated_agent_cli_obeys_session_boundaries_and_revocation` 和 `agent_stages_to_the_pane_without_a_terminal_client`，需显式指定 `-- --ignored`。

执行前端构建、Node 和 Rust 单元测试、`node scripts/test-space-workspaces.mjs --overleaf-paper` 及常规工作台回归。无头浏览器加载真实 PDF.js 与模拟 Tauri 响应，覆盖中英文、明暗主题、窄栏、错误回执、转交修改、引用核对、截图选择和重新编译。基线上 `scripts/coordination.test.mjs` 仍调用已移除的 `corrections`，复现失败后改为验证实际投递函数 `track` 保留原始文件引用并阻止重复填入。未访问真实 Overleaf 项目或外部模型。

0.3.14 的编译预览在设计模式下为可见页和邻页挂载 PDF.js 文字层。页面坐标按宽高归一化，SyncTeX 查询异步补充源码位置。批注按会话、账号和项目保存在内存，使用 PDF 修订标识过滤标记和失效的行号。框内截图从现有画布裁切，只有用户勾选时才附加。复制或发送超过 2400 字符的指令或带图请求时，复用本机 git_tools 的 design 暂存目录，写入 request.md 和所选图片，终端只填入短指令。暂存文件独立于内存草稿。

bindings 每 2.5 秒读取本地审批队列，当前会话携带摘要，其他会话只返回计数。队列写入期间保留前一轮的显示，窗口恢复焦点时立即刷新。审批详情仍按会话和建议 ID 获取。scripts/test-space-workspaces.mjs 使用模拟项目测试文字选择、框选、缩放、草稿、重新编译、长指令、只读权限、发送失败与重试以及远程文件树不可用时的审批。

2026-12-21，macOS 27.0.1 arm64、Python 3.9.6、tmux 3.8a、Happiest 0.3.14。在隔离的 TMUX_TMPDIR 和模拟项目中实跑 happiest-overleaf.py context、read、propose、tree 和 upload。验证建议在首次文件树查询前进入绑定会话的审批列表，非当前会话只返回计数，撤权后访问失败。

Overleaf 使用登录后的网页 Cookie 连接本机 macOS 会话。参考 [Overleaf Workshop 的协作接口](https://github.com/overleaf-workshop/Overleaf-Workshop/blob/master/src/api/socketio.ts)，Rust 通过 Socket.IO 0.9 维持按项目复用的连接，使用 ShareJS 或 History OT 的 UTF-16 位置。TeX 编辑器使用 CodeMirror 6 的 sTeX 模式，差分使用 Rust similar 和前端 jsdiff，PDF 使用 PDF.js。

后端验证网页会话所属账号，凭据从本机钥匙串读取。HTTPS 请求禁用重定向，编译输出 CDN 不带会话 Cookie。本机 Unix socket 按连接对端 PID 和 tmux pane 进程树核验授权。Agent 可读取、编译和提交文档建议，批准入口仅在 Happiest 工作台。建议和审批状态位于应用进程。撤销会话授权后无法调用建议或写入命令。远程会话与 Android 无 Overleaf 控件或 Agent socket。

建议固定为一个文档版本，下发后保存差分与审批修订。修改待审段落会轮换审批修订。提交批准前重读线上文件，发送的范围限定为已确认的段落。服务器可通过 OT 合并传输期间到达的并发操作。仅在收到匹配版本的回执并读取到完整预期内容时记录为已应用。如果回执不确定，核对操作只读文档并对照预期内容。撤销上一批写入同样检查线上版本。跟踪更改的文档保持只读。上传和删除在 Happiest 内审批，其他结构操作在 Overleaf 网页中完成。

项目连接不可用时通过 ZIP 提供只读源码。ZIP 缓存 30 秒，显式编译前后重新获取。编译请求包含独立的编辑器 UUID，选项目默认主文档时省略 `rootResourcePath`。CDN 下载保留服务端路径前缀，必要时尝试同一 build ID 的网页下载端点。取消编译停止在 Happiest 等待结果。PDF 以设备像素密度渲染，并限制画布像素数。

2026-12-11，macOS arm64、Python 3.12.1、tmux 3.8。隔离终端实跑 `happiest-overleaf.py --json tree`、`read main.tex` 与 `propose <id> <读取版本> <说明> replace main.tex`（完整建议稿从 stdin 读取）。验证使用隔离 TLS、WebSocket 和 tmux 环境。覆盖登录、项目树、Unicode 差分、逐段批准、全批批准、撤销、并发版本、结果核对及会话撤销。实际 Overleaf 项目兼容性仍需在测试项目上确认。

在 0.2.77 的相同隔离环境中实跑 `happiest-overleaf.py --json context`。已授权会话返回当前项目和命令，授权前和撤销后均报错。请求无法指定另一个项目。编辑器截图验证单个源码行的折行布局，前端流程覆盖关闭相邻标签页、关闭最后一个标签页后的轮询、保留断线草稿与复制 Agent 说明。

0.2.78 的 Overleaf 阅读区在一个滚动容器内按页绘制。PDF.js 使用独立 Worker，可见页面及附近页面才生成画布，离开区域会释放画布。位置按页号、页内比例和缩放记录，滚动时按帧更新阅读状态，持久化采用 300 ms 防抖。编译响应区分源码版本与 PDF 产物标识，重复查询只返回状态。新版 PDF 读取成功后替换旧文档，失败保留上一份。隔离的多页 PDF 流程覆盖纵向滚动、缩放和编译更新后阅读位置、Retina 画布、自动编译与撤销权限。

0.2.79 的 Overleaf 批量上传先把本地文件快照和 SHA-256 放入会话审批队列。审批检查当前账号、项目权限、父目录 ID 和审批修订。Overleaf 的文件上传接口使用覆盖语义，因此每批先建立一个经审批的新目录，再通过带 Cookie 和 CSRF 的 multipart 请求逐个写入。失败结果保留每个文件的回执状态，结果不明时不重传该批。新版文件树在写入后重新读取。参考 [Overleaf 上传控制器](https://github.com/overleaf/overleaf/blob/main/services/web/app/src/Features/Uploads/ProjectUploadController.mjs)。

2026-12-11，macOS arm64、Python 3.12.1、tmux 3.8。用隔离会话实跑 `happiest-overleaf.py --json upload <id> '<说明>' <file1> <file2>`，验证两份文件进入待审批状态。独立 TLS 测试验证 multipart 内容、部分成功和未重试的文件。PDF 使用 AppKit Magnify 事件接入本机触控板，其他 WebView 可走浏览器手势事件。手势期间缩放现有画布，结束后按设备像素密度重新绘制。


0.2.80 的上传在用户指定的现有目录内发送 multipart，始终先使用唯一临时文件名，并保留原扩展名，再用 Overleaf 的重命名接口提交用户批准的最终名称。Overleaf 在重命名时检查同名实体，从而避免上传接口的覆盖语义。重命名回执不明确时会保留状态和临时名供核对，防止重复提交或误删。验证参考 [Overleaf 项目实体重命名实现](https://github.com/overleaf/overleaf/blob/main/services/web/app/src/Features/Project/ProjectEntityMongoUpdateHandler.mjs)。

PDF 双击按 PDF.js 的页面视口转换为 SyncTeX 坐标。后端把原编译的 build ID、editor ID 和 CLSI 路由与具体 PDF 版本绑定。定位只接受项目树里的可编辑文件，输入坐标和线上返回路径都校验。旧的或替换中的 PDF 无法误用新编译的定位数据。协议参考 [Overleaf Workshop 的 PDF 反向定位](https://github.com/overleaf-workshop/Overleaf-Workshop/blob/master/views/pdf-viewer/index.js) 和 [Overleaf 的 SyncTeX 路由](https://github.com/overleaf/overleaf/blob/main/services/web/app/src/Features/Compile/CompileController.mjs)。

0.2.81 将 Overleaf 写作协作规范放入一份中英双语资源。文件树和连接菜单的复制入口使用当前界面语言。会话授权后的 `context` 文本输出附上英文规范，JSON 输出提供双语 `writingGuide`。规范借鉴专业编辑如何维持作者意图、控制修改幅度、减少作者查询，以及如何处理依据和归属。[Editors Canada 编辑基本规范](https://editors.ca/publications/professional-editorial-standards/fundamentals-editing/)、[文风编辑规范](https://editors.ca/publications/professional-editorial-standards/stylistic-editing/)、[ICMJE 论文写作中的 AI 使用建议](https://www.icmje.org/recommendations/browse/artificial-intelligence/ai-use-by-authors.html)

2026-12-11，macOS arm64、Python 3.12.1、tmux 3.8。隔离会话中的 `happiest-overleaf.py context` 和 `--json context` 均返回写作协作规范。无头验证两个复制入口会按当前界面语言返回同一份规范。审批编辑复用 TeX CodeMirror 实例，原文只读，建议稿上的保存快捷键只刷新待审批的差分。双语界面测试覆盖两列编辑、长行软换行及独立批准。

2026-12-12，macOS arm64、Python 3.12、tmux 3.8。隔离终端验证 `happiest-overleaf.py delete <id> <project-path> <reason>` 的会话授权，以及 Agent 请求文件夹和撤销授权后的拒绝。模拟 HTTPS 服务验证删除实体使用已绑定项目、实体 ID 和 CSRF，内容变更会让审批失效。文件管理器的本地选择和拖放共用上传审批。Overleaf 删除接口不提供原子的版本前置条件，应用在发出请求前检查目录和文件内容，连接异常时保留待核对状态并避免重发。 [Overleaf 删除接口实现](https://github.com/overleaf/overleaf/blob/main/services/web/app/src/Features/Editor/EditorHttpController.mjs)

2026-12-12，macOS arm64、Python 3.12.1、tmux 3.8。隔离终端验证 `happiest-overleaf.py delete <id> --file <path> '<reason>' --file <path> '<reason>'` 可以提交每个文件的理由，服务端拒绝重复路径和空白理由。旧的单文件用法仍可使用。模拟 HTTPS 服务验证第二个文件内容变化时整批停止，以及请求中断后分别记录已删除、待核对和未执行的文件。

## Machine groups — 2026-12-13

Registered gateway routing is stored as `gatewayId` on each child profile; `machineGroup` names an entry's group. Machine store and LAN profile serialization retain both. `Machine::with_gateway` wraps an authenticated registered machine and dials a separate SSH connection over its direct-tcpip stream, preserving independent target pinning and authentication on both Mac and Android. No SSH credentials are copied to gateways or Tied remote hosts. Frontend and native checks reject cycles and routes deeper than eight gateways; missing gateways never fall back to a direct connection.

Tied helper version 12 adds the UI-only `hosts_registered` discovery action. It tests candidates on the Tied machine, trying SSH TCP then bounded Ping, and returns reachability before any host record is written. Candidates are validated, probes run with bounded subprocess deadlines and 32 workers, and import retains the existing 16-host limit and key-login/trust flow. `scripts/test-registered-hosts.py` exercises the real helper entry; `scripts/machine-groups.test.mjs` covers source/Mac exclusions and graph handling. Rust loopback SSH fixtures test actual forwarded transport, independent target authentication, unknown/changed host keys, and cycles; persistence and LAN serialization have fixed round-trip expectations.

CLI observation: 2026-12-13, macOS 27.0.1 arm64, isolated PTY, system `/sbin/ping -n -c 1 127.0.0.1` returned exit 0 with one reply and 0% packet loss. The bundled system ping has no standalone version output recorded; OS version identifies this implementation. The source helper enforces its own timeout for platform-independent bounds.

Version 0.2.98 scopes member connections to hardware status, connection management and ordinary SSH terminals. Rust rejects managed Agent operations for registered members and routed connections. Existing Agent attachments are released when the machine becomes a member. The loopback fixture checks create, resume, read-only and writable attach, anonymous Agent launch, and ordinary PTY startup through the gateway.

The Tied helper derives direct host records from the native profile store or the Mac relay's synced profiles. Python tests cover manual precedence including resolved aliases, destination deduplication, the 16-host cap, topology changes and strict host-key checking. Automatic entries share the regular trust and key-login flow.

2026-12-13，macOS 27.0.1 arm64、OpenSSH 10.3p1。使用隔离 PTY 检查 ssh -G 直连参数和 2200 端口，并在回环环境启用实际的 ssh-agent 和 ssh-add。Rust 连接入口实测本地身份文件、仅使用 SSH agent、匹配指定公钥及按已保存方式重连。未知和变化的指纹均被拒绝。

## Password-to-key migration — 2026-12-13

Password connections install the public half of a usable device identity over verified SSH. The install script reads a single normalized public key from stdin and preserves existing authorized_keys entries. A second, independent connection must authenticate with a key before the saved credential changes. The native SSH build enables RSA authentication for existing OpenSSH RSA identities. An isolated real SSH transport test with an RSA key generated by OpenSSH verified that a changed host key prevents changes, existing content without a newline survives, a repeated attempt adds no duplicate, and the fresh key connection works.

On macOS, running the personally signed Happiest executable with --migrate-ssh-key-login explicitly processes the current native machine store in gateway order. It uses Keychain with interaction disabled and reports machines that need fingerprint confirmation or login. It leaves existing credentials in place until a fresh key connection succeeds.

## Tied registered group routes — 2026-12-13

The registered-machine picker derives each route from gatewayId, preserves the custom port of every hop, and groups nested members under their root gateway. If the Tied source is already a hop in that chain, the route begins at the next hop. The helper probes routed candidates over SSH and never retries them over direct TCP or Ping. A host-key or authentication prompt can be reviewed after import. A connection timeout stays unavailable. Changes to a saved manual route require reimporting it.

macOS 27.0.1 arm64, OpenSSH 10.3p1. In an isolated PTY, ssh -G retained a two-hop ProxyJump route with non-default ports, including an IPv6 hop. The helper fixture verified the actual arguments sent to SSH and the absence of direct fallback. Headless light and dark flows checked GPU models, VRAM, CPU and RAM, the route displayed by the picker, and the route in the saved request.

### Overleaf 查找界面（2026-12-13）

CodeMirror 搜索使用独立的主题面板，复用原生 SearchQuery 与查找、替换命令。匹配计数最多缓存 1000 处，更多时显示加号，避免每次选择变化扫描整个文档。替换默认收起，只读时隐藏并禁用；所有字段和按钮有中英文标签。`node scripts/test-overleaf-search.mjs` 在无头浏览器中渲染真实 TexEditor 和项目样式，验证 Cmd+F、Enter/Shift+Enter、大小写与全字匹配、单次替换、原生撤销、全部替换、无匹配、无效正则、只读切换和 Esc 返回编辑器。深浅主题与 260px 窄栏截图位于 `dist-mobile/reviews/overleaf-search/`，验证未打开用户桌面窗口。


### Retained Space workspaces — 2026-12-14

Visited Space views stay mounted under hidden/inert containers. Each Space owns its terminal pair and layout refs, while native attachment and ownership addresses increase independently of visual slots. Hidden terminals stop forwarding input and blinking; deleting a Space disposes its panes and releases ownership. Automatic restoration does not take ownership from another window. Explicit session moves detach the old Space attachment. Overleaf document state follows session/project identity, while view dimensions belong to the Space, preserving unsaved drafts when a Space is deleted.

`node scripts/test-space-workspaces.mjs` exercises the real App with seeded native commands in an isolated headless browser. It checks terminal DOM and attachment identity, split layout, details input, independent same-project TeX drafts/undo/search, PDF bitmap/zoom/size, visible-only input, ownership transfer, Space deletion and bounded endpoint gestures. Screenshots are in `dist-mobile/reviews/space-workspaces/`. Native tests cover retained addresses through `start_terminal` and ownership transfers; restoring the previous visual-slot limit made the entry-point regression fail. Rust: 97 passed, 27 ignored. Existing Space shortcut, multi-window and Overleaf search flows passed. No new CLI options were introduced.

### Tied Auto Mode · 2026-12-17

Linux, isolated tmux 3.8 socket, Codex 0.177.3. The update picker reported bracketed paste enabled and tmux returned staged, but the draft was absent. After dismissing the picker the idle composer had cursor column 2 and a dim placeholder. A guarded paste of two UTF-8 lines appeared in the composer without submission. No model request was submitted.

### Very Happy · 2026-12-17

On Mac, open Settings → Plugins → Very Happy and choose Continue with Google or enter a veryhappy.dev username and password. The Google option opens the official Very Happy terminal authorization page in the default browser. Choose Google if prompted, verify the 12-character fingerprint and approve. An existing browser session goes directly to approval. The plugin uses claim-secret pairing v3 with an ephemeral key pair. It requests the account-key response so it can decrypt existing machines. The browser URL carries only the public key. The plugin then reads the machine list and opens a user-scoped Socket.IO connection. Keychain holds the token and account secret. Sign out removes this local entry. No CLI installation, daemon startup or machine enrollment is needed on the viewing Mac.

Choose a machine in the plugin and click New agent session to open the Happiest creation form with that machine selected. The form can retry failed probes, show tmux setup and select an installed agent. The same machine view offers Files, Port forwarding and Web terminal actions. Files and forwarding work independently of the Agent CLI probe. The Agent list opens unarchived Very Happy conversations in the system browser. Agent conversations are independent of the Web terminal count. Use the machine list to create and resume Happiest agents in the remote happiest-prototype tmux server. These managed sessions carry the agent IDs and hooks used by Tied. Opening a pre-existing Web terminal leaves it outside the Tied roster.

The remote daemon needs a Unix shell, tmux, Python 3 and the desired agent CLIs. The file browser uses the OpenSSH sftp-server executable. Temporary Web terminals carry the interactive client and individual file, loopback preview and model streams. They can appear in the account terminal list. The client closes its own wrappers on normal detach. Reconnect and refresh machines in plugin settings after a daemon change.

Tested on Linux with the Very Happy CLI 0.2.276 terminal manager, tmux 3.8, an isolated socket and a local Socket.IO relay fixture. Confirmed Unicode input, detach with inner session preserved, Tied helper setup/send/ack/finish, SFTP version negotiation and loopback data transfer. The fixture used synthetic account keys and a local shell RPC handler. Production account login, Keychain persistence, and signed app behavior require device verification.

### Mixed tmux versions · 2026-12-17

On Linux with tmux 3.8 first on PATH and an isolated 3.0a Happiest server, list-sessions and display-message printed “server version is too old for client” on stderr with exit status 0. The selected 3.0a client read the existing pane with the original PID. The default socket continued using 3.8. Run python3 scripts/test-tmux-client.py to exercise fallback, first launch and stdin preservation. The mixed-version test uses a separate TMUX_TMPDIR and skips if the two clients are unavailable.

A local relay fixture with Very Happy CLI 0.2.276 WebTerminalManager attached to the 3.0a session via its resolved executable, sent UTF-8 input and detached with the session still running.

### Very Happy agent creation · 2026-12-17

The Chromium 149 workbench fixture starts on a local session, simulates a remote Mac with no terminals, fails the initial probe and retries with only Codex installed. It verifies one create_session request with the remote ID and an empty directory, followed by attachment to the same machine. On Linux, exercised the Rust launch command templates with isolated tmux 3.0a and 3.8 sockets and stand-in Claude, Codex and Antigravity executables. A separate local Socket.IO fixture ran the Codex command through the Very Happy WebTerminalManager, verified terminal input and detached. No live account or model was used.

### Very Happy terminal startup · 2026-12-17

On Linux, the Very Happy 0.2.279 terminal manager with tmux 3.8 emitted a geometry frame before the initial encrypted open response for a 199×62 pane. The nested Happiest 3.0a session remained attached when the old client closed its stream. With a local relay fixture and a stand-in Claude command, replay from sequence zero recovered the frame, subsequent encrypted output arrived and UTF-8 input reached the same pane. Also exercised an early two-frame burst with the 0.2.276 manager. The fixture follows the daemon's encryption negotiation timing.

### Very Happy files and port forwarding · 2026-12-17

On Linux, used an isolated tmux socket with the Very Happy 0.2.279 terminal manager, a local Socket.IO relay fixture and a harness running the Rust service and forwarding code with simulated Tauri IPC. Listed a directory and compared a 130,000-byte binary file after writing and reading it through OpenSSH sftp-server. Removed and restored the machine binding, then fetched a 130,000-byte HTTP response through the restored local listener. Repeated with extra terminal geometry and whitespace around startup. Verified the plugin buttons in the Chromium 149 workbench fixture with the Agent probe unavailable.

### Very Happy RPC throttling and terminal errors — 2026-12-19

On macOS ARM64, the installed Very Happy CLI reports version 0.2.280. Its local `sessionOps` implementation recognizes server RPC limit responses with `rpc_rate_limited` or `rpc_account_rate_limited`, uses `retryAfterMs`, and retries bounded permission calls. Its RPC handler wraps remote exceptions as an encrypted `{ error }` response. Happiest 0.2.151 issued a session-list `rpc-call` every 5 seconds per connected machine and treated a rate-limit response as machine unavailability. It also treated an encrypted `{ error: "terminal-gone" }` response from `open-terminal` as an incompatible terminal. The 0.2.154 workbench tests now exercise the rate-limit path, and the client tests exercise short retry, long cooldown and daemon error propagation. These were isolated fixture checks, without a live relay call.

### Very Happy RPC priority and service windows — 2026-12-28

Fixture benchmarks on macOS 27.3.1 ARM64, Node 23.11, Python 3.13.3 and the system `/usr/libexec/sftp-server`. No Very Happy account, relay or remote machine was used. Real network results need a device check after installation.

- RPC: `node scripts/very-happy-bench.mjs [client.ts]` drives the bundled client against a fixture relay that answers each RPC after the round trip. It measures the time from a request to open a terminal until `open-terminal` is sent. In one case six background `bash` calls are queued at once. In the other, six pollers keep the queue full and terminals are opened at random moments.
- Services: `cargo test --lib bench_service_download -- --ignored --nocapture` runs the shipped helper behind a fixture daemon. Each direction takes half the round trip, and output arrives one complete line at a time, as with `streamMode: "lines"`. It reads a 4 MiB file through the real SFTP client and `remote_files::preview`, and sends 4 MiB over one forwarded TCP connection. `HAPPIEST_VH_HELPER=<path>` substitutes another copy of `vh-service.py`, for example the previous one.

| Round trip | Measure | Before | After |
|---|---|---|---|
| 30 ms | `open-terminal` wait, 6 queued | 1496 ms | 248 ms |
| 30 ms | `open-terminal` wait, steady polling (median / max) | 1671 / 1713 ms | 196 / 241 ms |
| 30 ms | 4 MiB SFTP | 1169 KiB/s (3.50 s) | 6270 KiB/s (0.65 s) |
| 30 ms | 4 MiB forward | 1277 KiB/s | 6379 KiB/s |
| 150 ms | `open-terminal` wait, 6 queued | 1495 ms | 245 ms |
| 150 ms | `open-terminal` wait, steady polling (median / max) | 1488 / 1581 ms | 106 / 192 ms |
| 150 ms | 4 MiB SFTP | 279 KiB/s (14.66 s) | 1605 KiB/s (2.55 s) |
| 150 ms | 4 MiB forward | 299 KiB/s | 1510 KiB/s |

Changes:

- RPCs share one token bucket per account. It refills one token per 250 ms and holds at most three. Any span of time T allows at most 3 + T/250 ms calls, so the average stays at 4 per second. In the steady benchmark the client sent 51 calls in 12.0 s, which is exactly the bound. Before the change it was 121 calls in 30.0 s.
- Foreground calls take the next token ahead of queued background calls. Rust marks each request explicitly: `Daemon::capture` sends `background`, and opening or closing a stream sends `foreground`. Command text is never used to guess. Staging a long launch command inherits the open's priority, as do the plugin's Web terminal and the encrypted replay of a live terminal. A server `retryAfterMs` still holds every call. Afterwards calls resume one at a time, because a cooldown caps the bucket at one token and nothing refills during it.
- `vh-service.py` still marks every 48 KiB with `HAPPIEST-WINDOW`, but it stops only when eight marks are unacknowledged, which is 384 KiB in flight. Each ACK releases one window. The Rust side still acknowledges each mark.
- Port forwarding credit went from 8 to 16 frames of 16 KiB, in both `vh-forward.py` and `forward.rs`. With the service window alone, forwarding measured 3442 KiB/s at 30 ms and 805 KiB/s at 150 ms, which is the 128 KiB credit limit. With 32 frames it measured 9740 and 2337 KiB/s, but one download could then occupy the whole shared 384 KiB service window. 16 frames leaves room for the page's other connections. A unit test keeps the two constants equal.
- Encoding layers were not changed. Once the windows were raised, throughput reached 1.5 MiB/s at 150 ms and was still bounded by the round trip, so the encoding layers are not the bottleneck.

Regression checks: `scripts/very-happy.test.mjs` "opening a terminal goes ahead of queued background commands" fails against the previous client, which sends `open-terminal` after all six `bash` calls. `service_helper_keeps_eight_windows_in_flight` fails with the previous helper (`HAPPIEST_VH_HELPER`), which stops after 1 window instead of 8. `terminal_calls_are_foreground_and_commands_are_background` checks the priority each request carries.

### Room wake and AGY announcement · 2026-12-27

On macOS ARM64, ran the installed `agy --version` in an isolated PTY: 1.6.4. A read-only capture of the reported blocked session showed the exact Introducing Gemini Helium announcement, its passive “esc to dismiss” line and an empty composer. No input was sent to that live session. The native guard recognizes only this verified notice and empty composer, checks pane identity, modes, screen fingerprint and recent client activity again, then sends one Escape. It returns not-ready; a later scheduling attempt must validate the normal composer before filling/submitting. Other notices, permission prompts, waiting state, drafts and running input are refused.

The real `submit_ready_tied` entry point passed an isolated tmux/C-PTY fixture for notice dismissal then a separate revalidated wake. Disabling only the dismissal branch made the test fail on expected Escape bytes (`[]` versus `[27]`); restoring it passed. The fixture uses a stand-in executable named agy, not a live model. Existing Room wake, recent-key guard and end-to-end fake-member PTY checks passed too. A native wake is bounded at 30 seconds; the frontend waits 45 seconds for its acknowledgement and quarantines ambiguous events instead of replaying them. An unresolved invocation also prevents another wake to that member. Expired server leases are preserved as uncertain history after 120 seconds.

Persistent-notice follow-up: the pane records the last dismissed announcement fingerprint in a pane-local tmux option before Escape. A persistent notice is left for the user after the first attempt. The isolated real-entry regression reproduced three Escape bytes before the guard, then expects exactly one across three scheduling attempts (`/tmp/happiest-room-notice-once-red.log`, `/tmp/happiest-room-notice-once-green.log`). No retry is inferred as successful delivery.

### Room 交付物 · 2026-12-27 · 0.4.13

macOS ARM64、Python 3.12.1，隔离 HOME 与 TMUX_TMPDIR，在 PTY 中实测 exchange.approval.py 20 / room.py 3。新组的 Agent 领取 T-2 后，用 `task set T-2 --status done --artifact /绝对路径 --artifact https://example.invalid/review --note 说明` 和 `note --text 记录 --artifact /绝对路径` 登记产物。关闭 Room 后，经 app 的 `room_view` 核对任务两个地址顺序和白板一个地址，均保留。命令行选项沿用原版。任务详情现在带 `roomId`，Mac 和手机宜一起升级。只读文件须在点击时核对同一轮次的登记并通过原有预览限制。

复现运行 `python3 -B scripts/test-tied-room.py`、`node scripts/audit-ui-interactions.mjs --artifacts`，以及 [T-27 回归记录](docs/ui-design/room-artifacts-0.4.13.md) 中的隔离配对测试。


### 2026-12-27 · Room file preview toolbar (0.4.14)

On macOS ARM64, Room and the file browser now use the same FilePreviewPanel. `audit-ui-interactions.mjs --artifacts --toolbar --round` passes 72 checks; the old Room UI fails the four toolbar checks. This exercises the real frontend with a seeded transport, including cancellation, failures, single-flight clicks, busy Esc, refresh and relay context. Native paired testing uses isolated HOME/TMUX_TMPDIR and an installed Room helper; it downloads a 25,231,367-byte synthetic file over bounded frames while the preview path refuses that size. Origin and registration failures are tested for both paths. Stream-size validation has a failing isolated mutation and passing production tests. No user terminal received input.

Android ARM64 compilation validates the content-URI save and FileProvider external-open implementations. The APK contains FsPlugin, FileOpenPlugin and the provider resource. The initial mobile error-conversion compilation failure was corrected before both final builds. System chooser, external applications and provider behavior still require real-device acceptance; headless tests simulate those acknowledgements. Logs and screenshots: `dist-mobile/reviews/room-artifacts-0.4.14/verification/` and `toolbar-final/`. No new coding-agent CLI options were introduced.

### 0.4.18 负责人会议与组级行动

2026-12-27，macOS 27.3.1 arm64，Python 3.12.1，Tied helper 23、Council 修订 2、Room 修订 6。`python3 scripts/test-council-pty.py` 在临时 HOME 和独立 PTY 中执行安装后的 `exchange.approval.py --as MEMBER --json council`。实测通过邀请、确认代表、提交意见、补问、提案、三条行动与回执，Agent 自行裁决被拒绝。Todos v2 预览、版本化写入、拒绝过期修改、合并与来源核对通过。同一 PTY 脚本还用新建的三组临时目录测试两个重名项目。CLI 拒绝模糊名称，按 `team --json` 给出的组 ID 成功邀请空闲组与已结束上一轮的组，两组首位成员均能确认代表并提交意见。没有增加命令行选项。

配对预览测试 `paired_room_preview_checks_registration_and_origin` 需要把 HOME 与 TMUX_TMPDIR 设为同一个新建的 `/tmp/happiest-room-files.XXXXXX` 目录。旧测试固定替换修订 3，在修订 6 上无法生成旧版。改为校验并替换首行版本号后，在独立测试进程中确认修订 2 拒绝预览，读取升级后才允许查看已登记文件。错误组、错误轮次、未登记文件和符号链接仍被拒绝。

`python3 scripts/test-council.py` 隔离每组的 HOME。测试故意让两个未设置公开资料的组同名，分别保留无轮次和已结束轮次。按名称邀请被拒绝，按组 ID 邀请可完成决策和行动回执。收件前后比较任务文件，保留空白来源字段，再开启新轮次，检验此前草稿仍可追溯。普通跨组发送、越权代答和迟到授权仍被拒绝。`node --test scripts/council-relay.test.mjs` 调用实际 Mac 中转函数，用临时目录里的 Python helper 代替网络运输，覆盖自动收发人变化、冷启动和收窄范围时机器离线后重连。修复前未读到收件箱会误撤权，修复后只将身份匹配的旧授权保留为离线，不能用临时推断的首位成员替换原收发人。

`scripts/test-council-ui.mjs` 的第 16 至 20 张截图覆盖多选空闲组、组织架构中的会议、发起会议、邀请预览和最近一轮已结束的组。会议 IPC 使用固定数据，实际授权与任务文件检查由隔离测试负责。截图和回归日志在 `dist-mobile/reviews/council-reach-0418/`。

### 负责人会议仅使用已指定的对接人

2026-12-27，macOS 27.3.1 arm64，Python 3.12.1，Tied helper 24、Council 修订 3、Room 修订 6。此前 0.4.18 测得的首位成员代收规则到此为止。应用版本留给统一集成。

- `python3 scripts/test-council-pty.py` 在临时 HOME 的独立 PTY 运行已安装的 `exchange.approval.py --as MEMBER --json council`。验证无公开名的空闲组与上一轮已结束的组均可按 ID 受邀，对接人确认代表后提交意见。移除其中一组对接人后，按该组 ID 或重名组名调用 `council start` 均被拒绝，另一个组不会误收。移除协调组对接人后发起会议也被拒绝，三次错误均包含「该组没有对接人」。未增加 CLI 选项。
- `node --test scripts/council-meetings.test.mjs scripts/council-relay.test.mjs scripts/rooms-data.test.mjs` 检查缺失、失效、撤销对接人及离线重连。真实中转连接隔离 Python helper，核对会议授权和普通发送路由分离。`python3 scripts/test-council.py` 覆盖修订 2 旧授权、同步早于脚本升级、阻止迟到行动和提交意见、保留已送达行动。旧版红灯包括无对接人仍可选、协调组仍可发起、旧授权仍收下迟到行动。升级测试另外复现了首次同步先于读取时旧脚本被调用。
- `scripts/test-council-ui.mjs` 通过真实组件操作 Rooms、组织架构、会议弹窗和 Tied 设置。校验禁选原因、跳转后焦点、留空公开名保存以及协调组缺少对接人时的按钮状态。会议 IPC 使用固定数据，手机和 HD 使用无头浏览器布局。验收目录为 `dist-mobile/reviews/council-liaison-t3/`。

### 负责人会议的发起、反馈与回查

2026-12-27，macOS 27.3.1 arm64、Node 23.11、Python 3.12.1。沿用现有会议 RPC 与 CLI 参数。本轮 UI 在后台的 Chromium 中运行，桌面、手机与 HD 均用隔离数据。入口与布局截图见 `dist-mobile/reviews/council-launcher-t5/`。

- `node scripts/test-council-ui.mjs` 使用真实 React 组件、受控会议数据和隔离的 Todos 工具。覆盖未选组发起、补设对接人、加入范围、保留草稿、批量检查、单条重试和只复制、组行动去向。旧入口只能数到 0 个步骤，预期为 5 个。手机短列表、长列表和横竖屏来回切换都测量底栏矩形。短列表曾把操作贴在最后一条卡片下，现保持在屏幕下沿。
- `node scripts/test-space-workspaces.mjs` 从实际工作台的 Rooms 入口指定协调组，再为未开任务的组选择对接人。直接检查隔离工作区的持久化结果、自动勾选和没有发送邀请。`node scripts/test-overview-rooms.mjs` 另测组织架构、同名、离线、筛选、中文和英文及 50 组数据。
- `node scripts/test-tied-room-ui.mjs` 在真实面板中验证同号任务跨组、跨轮次均不跳转，匹配后只定位一次。未接入接收逻辑时测试超时。接入后从面板顶部跳转，曾经能选中任务但标题仍在决策卡下方。回归直接测量标题与面板滚动区位置，测试脚本不代替产品滚到目标。
- `node --test scripts/council-meetings.test.mjs` 检查三种限定范围修复、普通发送授权和步骤计数。`node scripts/test-idle-performance.mjs` 检查静置时的持续动画和布局开销。会议 UI 使用现有轮询，跳转只在本窗口处理一次。

### 协调组 Room 的活动读取与下派（2026-12-27）

在 macOS 27.3.1 arm64、Python 3.12.1、tmux 3.8 上实测 Happiest Tied helper 25。`python3 scripts/test-coordinator-pty.py` 在临时 HOME 的 PTY 中运行安装后的 `exchange.approval.py --as MEMBER coord … --json`。`groups` 返回目录，`show --group ID` 返回脱敏摘要，`tail --group ID --member ID --lines 20` 返回请求号。隔离 tmux 的实测见 `python3 scripts/test-coordinator.py`。第一次请求后，Mac 在下一次中转中代读，发送者再次执行同一条命令取结果。默认 200 行，最多 500 行、60000 字节，每成员每分钟一次。白板只记来源、时间、成员和行数。每组的 `council.terminal=false` 拒绝读取，Mac 移除授权后清除挂起结果，无法同步时旧授权最多留存 30 秒。规则脱敏无法保证识别所有自定义格式。

同一 PTY 验证了 `assign --group ID --title T --accept A --body B`、`open-room --group ID --goal G`、`propose-end --group ID --why W` 和 `propose-group --name N --members codex:Dev claude:Audit --why W`。每次只产生一张 confirm 卡，未接受时没有下派。新组沿用协调组首个会话的机器、目录和空间，成员使用 `codex:角色`、`claude:角色` 或 `agy:角色`。经协调组确认的解散自 helper 26 起先保留只读 Room 归档，再执行 disable。普通手动解散的行为不变。Mac 用组、轮次、卡片号及原文摘要绑定本机接受操作，返回的动作还须匹配批准的参数。新建会话的回执不确定时，先检查会话，不自动再次启动。

- `node --test scripts/coordinator.test.mjs scripts/council-relay.test.mjs` 覆盖无对接人、离线恢复、成员变更、撤权、只发变化项、普通发送授权不变和新建组回执丢失。
- `cargo test --lib council_install_and_preview_in_isolated_home` 通过真实 Machine 入口核对只有本机逐卡接受的请求能送出。`cargo test --lib coordinator_resumes_without_attaching_or_writing -- --ignored` 在子进程独立 HOME 和 TMUX_TMPDIR 中使用模拟 Claude，重复续接只启动一次，PTY 输入保持为空，tmux 无客户端附着。


### 协调组确认解散与归档（2026-12-27）

- macOS 27.3.1 arm64、Python 3.12.1、tmux 3.8。`python3 scripts/test-coordinator-pty.py` 用独立 HOME 和 PTY 实测 helper 26 的 `coord guide --json` 及全部 7 条业务命令。guide 给出 `[来源: 组名 · 成员 · 时间]`、`[source: group name · member · time]` 与 `[redacted]` 的原样保留规则。
- 仅已批准的 `propose-end` 调用 `coord_dissolve`。目标机器读取当前轮与留存历史轮，在离开机器前做脱敏。Mac 将快照原子写入 `~/.local/share/happiest/room-archives/<UUID>.json`，设为只读并同步落盘。目标机器在成员锁内再次校验成员、轮次和未脱敏记录的版本摘要才执行 disable。记录超过 24 MiB、出现链接或校验失败则保留组，不能自动退回普通解散。快照存档只包含记录，不读取或打包交付文件本身。
- 从协调组 Room → 对应解散任务 → 查看只读归档，按轮次和页浏览。`coord_archive_view` 校验协调组、轮次、任务和动作 ID，配对手机通过 Mac 读。`cargo test --lib council_install_and_preview_in_isolated_home` 实测变更拦截、重试回执、物理删除源目录后的历史轮/线程/决策卡读取、错任务拒绝和文件只读权限。`node scripts/test-meeting-room-ui.mjs` 通过真实 Room 任务入口检查中英文、深浅主题及只读控件。


## Mac 菜单栏与窗口生命周期 · 2026-12-29

接入前核对了本机锁定版本的 tauri-runtime-wry 事件循环。TaoWindowEvent::Destroyed 移除最后一扇原生窗口后请求退出，lib.rs 的 ExitRequested 只持久化窗口，不调用 prevent_exit。windows::handle_window_destroyed 单独统计工作台，web_preview::window_destroyed 允许独立网页继续存在。因此关闭最后一扇窗口随应用退出。只剩网页窗口时需标注工作台快照可能过期。菜单栏本身不能延长应用寿命。本结论来自源码路径核对，未关闭用户窗口。

0.4.61 使用 AppKit NSStatusItem 和 NSMenu，经现有 Swift 静态库接入。模板图与强调色计数分开绘制。Rust 为每个工作台注册独立 Channel，选一个发布者，关闭时交接。菜单动作投递给最近聚焦的工作台，只有独立网页时重开工作台，订阅后再投递。前端只取已有数据，不复制终端输出。无看板开始时间时，时长从发布者首次观察到该状态起算。500 ms 合并窗口，最短发送间隔 1 秒，哈希相同时仍检查序列化内容，Rust 按发布者和内容二次去重。

验证入口
- `node --test scripts/menu-bar.test.mjs`，在 src-tauri 下执行 `cargo test --lib menu_bar`。覆盖快照、路由、100 次输入、交接及旧发布者拒绝。
- 设置 HAPPIEST_TEST_ARTIFACTS 为绝对目录并运行 `node scripts/test-space-workspaces.mjs --menu-bar`。从真实工作台的隔离数据取中英快照，通过模拟 Tauri Channel 验证定位与开关。
- 在仓库根目录运行 `swiftc src-tauri/src/menu_bar.swift scripts/menu-bar-preview.swift -o "$HAPPIEST_TEST_ARTIFACTS/preview"`，再运行 `"$HAPPIEST_TEST_ARTIFACTS/preview" "$HAPPIEST_TEST_ARTIFACTS"`。复用真实 NSMenu 条目与模板图，离屏绘制示意图，余量使用样例。禁止激活应用，未安装真实系统状态项。实机前台焦点与系统菜单定位需在隔离桌面另验。
- `node scripts/test-idle-performance.mjs` 逐场景统计 menu_update，静置要求零次。

0.4.62 菜单栏使用 NSStatusBarButton 的普通标题以跟随系统前景色。NSMenu 中只有不可操作的信息区使用 MenuInfo 自绘，带无障碍静态文字标签。可点击行保持系统菜单项及键盘导航。预览脚本直接复用 MenuInfo.paint，覆盖紧凑、空闲、混合计数、离线及所有不可点击行。工作概览切回会话需先同步挂载侧栏，再调用 openTodos，隔离回归从概览检查实际展开的时间线。

T-11 将菜单栏常显区域改成单张 16pt 高、宽度随计数变化的模板图。NSStatusBarButton 使用 imageOnly，避免不同语言占用不同宽度。scripts/menu-bar-preview.swift 以 4 运行、3 待处理为基准，校验相较 0.4.63 离屏内容宽度至少缩减 25%，同时覆盖空闲、关闭数字、单项、多项和多位数。宽度不含系统为状态项添加的外边距。

### 文件下载与保存位置（0.4.68，曾为本地 0.4.66，2026-12-30）

目录、会话产出和预览共用 FileDownload。窗口内按机器 ID 和文件路径共享进度，Rust 的 Downloads 在所有窗口之间防止重复下载。不同源文件可并行。remote_download 用 Tauri Channel 发送 bytes、total 和 complete，相邻事件至少相隔 100 ms。读取不等待进度回调的节流间隔，完成事件在写入成功后发出。总大小未知时展示已接收字节数。

- macOS 继续走 remote_files::download_destination 的系统另存为对话框。选定位置后在同目录创建临时文件，按 64 KiB 分块读写，校验长度并同步，最后用 persist 原子替换。完成后可在 Finder 中显示文件。
- Android 手机和 HD 复用同一系统文档选择器。核对 tauri-plugin-dialog 2.8.4 的 DialogPlugin.kt，ACTION_CREATE_DOCUMENT 返回 content URI，用户可选系统「下载」或其他可访问的文档位置。先在应用缓存完整接收，最后才写入文档。取消接收会释放临时文件。文档提供方可能在选择位置时就创建空文件，应用不会擅自删除目标 URI。最终复制阶段不可取消，提供方写入失败时无法保证原子替换。
- 直连复用现有 SFTP，本机沿用本机文件后端。经 Mac 读取使用已配对连接和会话文件访问校验，按帧读取，无需另开服务。取消或长度不符时丢弃暂存文件。
- 在仓库根目录运行 node scripts/test-space-workspaces.mjs --downloads 复核界面，运行 python3 scripts/test-download-sftp.py 复核隔离 SSH（需 asyncssh）。在 src-tauri 运行 cargo test --lib file_download -- --nocapture 和 TMUX_TMPDIR="$(mktemp -d /tmp/hp-dl.XXXXXX)" cargo test --lib paired_phone_drives_a_mac_session_without_ssh -- --ignored。使用独立 tmux 和回环地址。界面测试使用模拟系统响应，原生保存窗口、Finder 和 Android 文档提供方仍需设备验证。

### 全局项目画布 · T-18（0.4.69）

- 只使用工作区已有的 projectList 和 buildGraph。全局布局键 happiest.projects.world.v1 通过 workspaceStorage 按工作区隔离，未加入共享键。旧文档的文件、便签、隐藏项、连线和交接记录按项目 ID 投影，旧卡片坐标不参与树布局。跨窗口写入前比较原始值，冲突时重读布局，保留检查器草稿。
- world.ts 为每棵树按叶序排位，分类和根节点在对应区间居中。树间优先放置用户固定的锚点，再按包围盒避让。拖动叶子持久化相对偏移。world-stage.tsx 在相机移动时直接更新变换，越出缓存区时重新裁剪，175 ms 后保存视口。详情才挂载机器、余量或终端组件。
- 交接按目标项目校验接收者，按每份材料的原项目复核所有者、版本与归档状态。项目和节点组成引用键，避免同名便签混淆。确认、跨机器复制、重复点击与回执判断继续走 delivery.ts。
- 在主目录运行 node --test scripts/project-canvas.test.mjs、node scripts/test-space-workspaces.mjs --world、node scripts/test-space-workspaces.mjs --project-canvas。无头场景使用隔离存储和模拟终端。--world 额外生成 50 个项目，每个含 15 个材料节点，使用 PerformanceObserver 检查连续 120 帧合成滚轮事件中的长任务。最长同步事件处理耗时不等于整帧耗时。结果只代表该 Chromium 场景，未覆盖 Mac WebKit 或 Android 真机的触控板和 GPU 性能。未引入新 CLI 参数。

### 全局画布缩放 · T-19（0.4.70）

`src/projects/world.ts` 中的 farRoots 只投影根节点的副本。原始坐标继续用于保存、撤销和定位，远景小地图和边界限制使用投影坐标。中景按 0.89 / z 补偿文字，不放大整棵树。大纲与画布共用 projectTrees，搜索使用完整首行，在显示层限制宽度。

用 `node --test scripts/project-canvas.test.mjs` 核对边界值、50 个项目的间距与原始坐标。用 `HAPPIEST_TEST_ARTIFACTS="$PWD/dist-mobile/reviews/canvas-t19" node scripts/test-space-workspaces.mjs --world` 核对实际屏幕字号（计算字号乘变换比例）、徽标文案、搜索、交互和大图。检查四种语言主题组合的截图。性能读数记录同步事件处理与浏览器长任务，不能推导真机刷新率。
