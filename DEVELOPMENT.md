# Happiest 软件开发文档

## 工程检查与 CLI 实测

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

### 用户级 Skills（2026-12-09，macOS arm64）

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

2026-12-07，macOS ARM64，隔离 PTY 与临时工作目录。

| CLI | 版本 | 实测选项与结果 |
| --- | --- | --- |
| happiest-todos | 1 | 用临时 HOME 执行 `help`、`show`、`write FILE`、`write -`、`done`、`undone` 与 `--json`。重写保留同 ID 的勾选。 |
| Claude Code | 2.1.337 | `--print --safe-mode --no-session-persistence --model claude-haiku-5-5`，关闭工具和 MCP。经 stdin 提交 Todos 提示词，返回可校验的关联 JSON。 |
| Codex | 0.174.0 | `--no-daemon -a never exec --ephemeral --ignore-user-config --ignore-rules --skip-git-repo-check --sandbox read-only --model gpt-6-luna`。临时 Codex 目录引用现有 CLI 登录，关闭命令工具、应用、插件、Hooks、MCP 和网页搜索。stdin 输入产生关联 JSON，临时目录没有新增会话记录。 |

后端集成测试在隔离 tmux 与回环 OpenSSH 上各运行一次固定的测试 Agent。验证更新指令进入空提示框、写入后推送新快照，以及勾选变化返回。无界面 Chromium 使用合成数据验证界面层，包括切换空间、跳转到 Tied 成员及关闭浮窗。

2026-12-07，隔离 PTY 实测 `happiest-todos` v2 的多日写入、未来条目完成状态、v1 更新保留其他日期，以及 `show --json` 完整返回未来计划。
