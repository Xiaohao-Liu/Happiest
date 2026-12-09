<p align="center">
  <img src="docs/images/hero.svg" alt="Happiest：一个侧栏，管理每台机器上的编程 Agent" width="100%">
</p>

<p align="center">
  <a href="README.md">English</a> · <b>简体中文</b>
</p>

<p align="center">
  <img alt="版本" src="https://img.shields.io/badge/version-0.2.8-8366e6?style=flat-square">
  <img alt="平台" src="https://img.shields.io/badge/platforms-macOS%20%7C%20Android-1f1d2b?style=flat-square">
  <img alt="Tauri 2" src="https://img.shields.io/badge/Tauri-2-24c8db?style=flat-square&logo=tauri&logoColor=white">
  <img alt="React 19" src="https://img.shields.io/badge/React-19-61dafb?style=flat-square&logo=react&logoColor=black">
  <img alt="Rust" src="https://img.shields.io/badge/Rust-stable-b7410e?style=flat-square&logo=rust&logoColor=white">
</p>

**Happiest** 在一个侧栏里管理本机和所有 SSH 可达机器上的 **Claude Code**、**Codex** 与 **Antigravity** CLI 会话。会话运行在 **tmux** 里，关掉应用也会继续运行；使用同一 SSH 用户的任何客户端（包括手机）都能接回同一个 Agent。多个 Agent 还可以组成 **Tied 组**一起工作：它们互相提出任务，每一项都由你批准，再由一个小看板记录谁在做什么。

<p align="center">
  <img src="docs/images/overview-zh.png" alt="Happiest 主窗口：左侧 Tied 组实时显示成员状态，右侧是 Claude Code 终端" width="100%">
</p>

## ✨ 亮点

| | |
|---|---|
| 🖥️ **一个侧栏，所有机器**：本机会话使用系统伪终端，其他机器走 SSH；按空间、标签或目录分组，状态灯实时更新。 | 🔁 **会话不会丢**：分离或退出应用后，Agent 继续在 tmux 里运行；可以从 Mac 或手机接回，需要时接管输入。 |
| 🤝 **Tied 协作**：同组 Agent 互相提出完整的任务，每一项都要你批准后才会填入目标终端。 | 📋 **Monitor 与看板**：事件触发的 Monitor 为每个成员整理状态：运行中、后台任务、待确认、待你决定、待做和已完成。 |
| 🌐 **远程主机**：让 Tied 组通过 SSH 使用更多服务器（GPU 机、数据机），远程主机上不需要安装任何东西。 | 📱 **Android 与局域网同步**：扫码配对后，手机可以直接打开 Mac 上的会话，并同步机器、空间、置顶和最近会话。 |
| 🧭 **Dia 浏览器**：Agent 经你授权后，通过 Dia 用你的登录状态读取网页、下载文件。 | |

## 🧭 工作方式

```mermaid
flowchart LR
  subgraph 客户端
    Mac["💻 Happiest for Mac"]
    Phone["📱 Happiest for Android"]
  end
  Mac <-->|"局域网同步 · TLS · 扫码配对"| Phone
  Mac -->|"系统伪终端"| Local[("本机<br/>tmux")]
  Mac -->|"SSH"| Machine[("机器<br/>tmux")]
  Phone -->|"SSH"| Machine
  Phone -.->|"经已配对的 Mac"| Local
  subgraph Tied["机器上的 Tied 组"]
    A["Claude Code"] <-->|"由你批准的任务"| B["Codex"]
  end
  Machine --- Tied
  Tied -->|"ssh"| Hosts[("远程主机")]
```

- **机器**是在 Happiest 中注册的设备：本机、通过 SSH 新增的机器，以及手机看到的已配对 Mac。
- 每个**会话**是一个 tmux 会话里的一个 Agent CLI。Happiest 通过 CLI Hook（Claude Code、Antigravity）或 Codex App Server 获取它的状态。
- 机器上除了 tmux 和 Agent 本身，没有任何常驻进程；辅助脚本只在有事件时运行一次。

> 应用里的用词（机器、远程主机、待确认、已退出与离线、任务、批准等）以[术语表](DESIGN.md#术语表)为准。

## 🚀 快速开始

1. **打开 Happiest。** 本机会自动加入并检测已安装的 CLI。本机会话需要 tmux，不需要开启 macOS「远程登录」。
2. **新增机器**：在「设置 → 机器 → 新增机器」填写地址、端口和 SSH 用户，Mac 也可从 SSH 配置选择。核对主机指纹后，可以用密码、OpenSSH 私钥或交互认证登录。机器列表可关闭启动重连，连接前侧栏显示已缓存的会话。
3. **新建会话**：选择机器、Agent 和项目目录，或在「历史会话」中继续已有对话。
4. **随时分离。** 进程继续在 tmux 里运行，从侧栏重新打开即可；如果另一端正在使用，会先只读打开，可以「接管终端」。
5. **用完后**在会话的 ⋯ 菜单里「结束并移除」。CLI 自己的对话历史仍会保留，`claude --resume` 或 `codex resume` 仍然可用。

## 🤝 Tied：让 Agent 协作

- Tied 命令 team、status 和 send 默认显示简短结果及下一步。加 --json 可取得单行结构化结果。


<table>
  <tr>
    <td width="50%"><img src="docs/images/canvas-zh.png" alt="Tied 设置：带定向连线和远程主机的协作画布"></td>
    <td width="50%"><img src="docs/images/hosts-zh.png" alt="Tied 设置：远程主机的状态和首次密码配置"></td>
  </tr>
  <tr>
    <td><b>协作画布</b>：角色、自由或定向协作，以及组内的远程主机。</td>
    <td><b>远程主机</b>：检测连通性、确认主机指纹，输入一次密码即可配置免密登录。</td>
  </tr>
</table>

- **创建 Tied 组**：新建会话时关联同一台机器、同一空间里的已有会话。成员各自保留终端、名称和状态，侧栏会把它们连在一起并显示角色。
- **用任务协作，而不是聊天。** 成员用 `send` 提出一项完整的任务（目标、范围、验收标准），任务进入组内**收件箱**，由你**批准**（可先编辑）或**拒绝**。批准后任务**填入**目标终端，由你按回车提交。接收方不需要回报，发送方用 `status`、共享 worktree 或 git 自己检查结果。
- **定向协作**把画布变成有向无环图：箭头表示「可以向它提出任务」。
- **Monitor 与看板。** 启用后（可选 Claude Haiku 或 Codex Luna），Monitor 只在成员完成一轮时运行。当前所在的 Tied 组里，每个成员下方有一条信息栏，例如「运行 12分」「后台 @gpu-01」「待确认」「待你决定」「阻塞」，以及待做、已完成的数量和一句话主线；其他组可以打开同样内容的紧凑看板。
- **远程主机。** 从机器的 `~/.ssh/config` 选择，或手动添加。Agent 直接用 `ssh` 访问；长任务放在名称以 `tied-<角色>-` 开头的远程 tmux 会话里，看板会显示为后台任务。Happiest 不保存也不转交密码或密钥，你输入的密码只用于一次登录，把这台机器的公钥加到远程主机上。
- **协作说明**通过 CLI Hook 注入（Claude Code、Codex、Antigravity），每个成员都知道组内名册、可以向谁提出任务，以及可用的远程主机。

## 🗂️ 会话、空间与机器

- 在「设置 → 快捷键」可修改新建会话、空间和会话切换等快捷键。Mac 和 Android HD 可按空间记住单个或上下两个会话的排布。
- 右键或长按终端可复制最近的上下文。「通用」设置可关闭 OSC 52 剪贴板写入。


- **空间**用来区分项目。点侧栏顶部的空间标签或左右滑动切换；从 ⋯ 菜单把会话移到其他空间。每个空间记住自己的分组方式（按标签或目录）和筛选。
- **可折叠窄栏**：点击顶部按钮、按 `⌘\`（非 Mac 为 `Ctrl+\`），或把侧栏分隔线往左拖到最小宽度以下即可吸附为窄栏，向右拖出即可恢复。窄栏卡片用不同形状和颜色区分运行状态、醒目标出待确认与待检查任务，并展示 Agent 图标与短名称（或 Tied 角色）；Mac 悬停或右键、Android HD 长按弹出完整信息卡片与会话操作。
- **状态灯**：绿色脉冲为运行中，绿色空心环为后台任务，蓝色闪烁为「待确认」（CLI 在等你确认或选择），黄色为空闲，灰色为未知，红色为不可用。底部活动条在一行里统计运行中、后台和已完成的会话。
- **置顶、名称和标签**在各设备间同步。「结束并移除」会结束会话并在所有设备上移除；进程意外退出的会话会保留为「已退出」，可以继续。
- **机器概览**显示连接、CLI、会话、CPU、内存和每块 GPU 的使用情况（通过 `nvidia-smi`）。「移除机器」会在所有设备上移除这台机器、它的登录、端口转发和会话记录，机器上的会话和文件不受影响。
- **临时终端**在机器上打开一个普通登录 shell，不使用 tmux，也不保留记录。

<details>
<summary><b>更多会话细节</b></summary>

- 「新建会话」会继承当前会话的机器、目录和标签。本机上未选中会话时，会打开「继续已有会话」，可以按 CLI、标题或目录查找；打开历史条目会传入原会话 ID。
- 远程命令读取登录 shell 的 `PATH`，通过 nvm、fnm、volta 或 bun 安装的 CLI 也能找到。状态追踪需要机器上有 `python3`，缺少时机器概览会给出安装命令。
- Claude Code 会话通过会话级 Hook 上报状态；Codex 会话保持原生 TUI，Happiest 通过转发的 Unix 套接字从 Codex App Server 读取轮次和后台终端。旧会话以 tmux 近期活动估计状态。
- Antigravity 使用 Google 的 `agy`，Happiest 会添加自己的状态 Hook，并保留你已有的 Hook。
- 「添加文件」把 Mac 上的文件复制到会话目录（同名时先确认覆盖），并可把路径插入输入框。
- 终端字号默认 12 px，Mac 上可用 ⌘−、⌘+、⌘0 调整；⌃⌘R 会输入 `/resume` 继续对话。
- 切换会话时先显示上次的终端快照，接回后替换成实时画面。
</details>

## 📁 文件、端口与网页预览

- 详情面板的**文件**页可以浏览会话目录或任意有权限的路径，查看会话开始后改动过的文件，并预览 HTML（隔离显示）、PDF、Markdown、图片和文本。Markdown 引用的相对路径图片从文档所在的机器加载。支持上传、新建文件夹、重命名，删除前需要确认。
- **端口转发**把本设备的 `127.0.0.1` 通过 SSH 绑定到机器上的端口。远程终端里打印的 localhost 链接会提示复用或新建转发，再按原路径打开。
- **网页预览**可以在右侧面板或独立窗口中打开，也能收到侧栏，下次启动时会恢复。用指针按钮拾取元素后，可复制选择器、HTML 和关键样式，或填入当前 Agent 会话。双击独立窗口标题栏可最大化或恢复大小。
- 在「设置 → 通用」打开「拖入文件后插入路径」，拖入的文件上传后会把路径填到终端输入行。确认后由你按回车。

## 🧭 给 Agent 用的 Dia 浏览器

Mac 上的 Agent 可以通过你的 [Dia](https://www.diabrowser.com) 浏览器读取网页，并带上你的登录状态，比如 Overleaf、内部后台，以及任何你能打开的页面。Agent 运行 `dia-browser` 命令，由 Dia 里的一个小插件完成实际操作，两者通过 Chromium 的本机消息通道连接。Dia 关闭后不会留下任何常驻进程。

```bash
dia-browser tabs --query overleaf
dia-browser read https://www.overleaf.com/project          # 渲染后的页面，输出为 Markdown
dia-browser fetch https://example.com/export.zip -o export.zip
```

- **每个新网站都要你授权**：Dia 会弹出窗口，选项是「拒绝 / 允许 10 分钟 / 始终允许此网站」。页面跳转到其他网站时会再问一次。Agent 只能撤销授权，不能扩大授权。
- **Cookie 和密码始终留在 Dia 里。** Agent 拿到的网页内容会标注为网页数据，不当作指令。Agent 可以打开、切换、固定和移动标签页；关闭你自己的标签页需要你确认。
- 打开**设置 → 插件**，从列表安装「Dia 浏览器」。点击已安装的插件可查看连接状态和加载说明，然后在 `chrome://extensions` 加载 `~/.local/share/happiest/dia-browser/extension`。Tied 组成员会自动收到命令说明。详见 [extensions/dia-browser](extensions/dia-browser/README.md)。

## Skills 同步

在「设置 → Skills」管理 Mac 上的库。扫描已连接的机器可导入现有 Skill，勾选机器和 Agent 后分发。目标有修改时，可在状态表里选择拉回库或用库覆盖。配对手机可查看 Mac 的同步状态。

## Todos

在「设置 → 插件 → Todos」启用并选一个已有会话作为写入者。本机和 SSH 机器均可。窗口顶部跨空间显示当前或下一项的时间，悬停显示任务名称。可在浮窗底部向 Agent 发送简短行程指令，也可从浮窗或插件设置请求更新，也可设定 App 运行时的每日更新时间。写入者通过 `happiest-todos help` 查看格式，通过 `happiest-todos show --json` 查看完整内容。重写时沿用条目 ID 可保留完成状态。看板展示写入命令记录的完成状态。

动作可引用会话或 `tied:组/角色`。Mac 上可用 Claude Haiku 5.5 或 GPT-6 Luna 建议关联。Android 自动跟随已配对的 Mac，也可经 Mac 向已配置的写入会话发送指令。离线时可查看最后同步的计划。Todos 在 Mac 上管理。「今天 / 明天 / 两周」按日期查看计划，两周从今天起共 14 天。日期对应的内容由写入会话提供。

## 📱 Android 与局域网同步

- 手机可修改已配对 Mac 的名称和地址。新地址通过原配对身份校验后即重连。


<p align="center">
  <img src="docs/images/settings-zh.png" alt="设置：通用偏好，以及已配对手机的局域网同步" width="100%">
</p>

- **一个 App，两种布局**：同一个 APK 适用于手机和平板。普通布局先显示列表再进入终端，HD 布局并排显示侧栏和终端。大屏设备默认使用 HD 布局，随时可以在「设置 → 通用」切换。返回键会依次退出弹窗、详情和终端。
- **配对**：在 Mac 的「设置 → 局域网同步」生成一次性二维码（120 秒内有效），用手机扫描。机器、名称、空间、置顶和最近会话双向同步。
- **不经 SSH 打开 Mac 会话。** 扫码即授权这部手机通过已配对的加密连接，列出、新建、打开、输入和结束 Mac 上的 Claude Code 与 Codex 会话，不需要开启「远程登录」。请只把二维码给信任的设备。
- **公网连接**可选：生成二维码前打开「允许公网连接」，把 TCP 47728 端口转发到 Mac，在手机上填写公网 IPv4。
- **其他机器**由手机用自己保存的 SSH 登录直接连接，凭据保存在 Android Keystore（iOS 为钥匙串）中。
- **从 Mac 推送更新**：「发送更新」把版本更高的 APK 发给已配对的手机，手机校验大小、SHA-256、包名、版本和签名后再安装。

<details>
<summary><b>同步细节</b></summary>

- 手机在前台时约每 8 秒同步一次，回到前台或恢复网络时立即同步；Mac 离线时，已同步的记录仍保留在设备上。
- 打开 Mac 终端期间，手机和 Mac 每 15 秒互发心跳；超过 45 秒没有响应，Mac 会释放手机的终端连接。
- 同一地址连续多次配对失败会被暂时拒绝。密码和私钥不会进入同步数据。
- 0.1.10 及更早版本配对的手机没有终端授权，请在 Mac 上重新生成二维码并重新扫码，原配对和置顶会保留。
</details>

## 🔨 从源码构建

**macOS**：需要 Node.js（满足 Vite 7 的版本要求）、Rust stable 和 Apple Command Line Tools。

```sh
npm ci
npm run tauri -- build --debug --bundles app   # → src-tauri/target/debug/bundle/macos/Happiest.app
npm run tauri -- dev                           # 本地开发
```

**Android**：需要 Android SDK、NDK、**JDK 17** 和 Rust 的 `aarch64-linux-android` 目标，并设置 `JAVA_HOME`、`ANDROID_HOME`、`NDK_HOME`（[Tauri Android 环境](https://v2.tauri.app/start/prerequisites/#android)）。

```sh
npm ci
node scripts/android-build.mjs   # → dist-mobile/Happiest-Android-arm64.apk（手机和平板通用）
```

iPhone 与 Android 共用移动端代码，iOS 发行仍需要 Xcode 和签名。

## 🧪 测试

```sh
npm run build
cargo test --manifest-path src-tauri/Cargo.toml --lib
TMUX_TMPDIR=$(mktemp -d) cargo test --manifest-path src-tauri/Cargo.toml --lib \
  paired_phone_drives_a_mac_session_without_ssh -- --ignored
```

<details>
<summary><b>钥匙串与真实 SSH 测试</b></summary>

钥匙串测试会写入并删除一个临时条目。Codex 接力测试需要专用的 SSH 测试账户、测试私钥、已登录的 Codex 和一个空项目目录；它会通过两个 SSH 连接运行真实的 Codex 会话，检查第二个客户端能看到第一轮对话，并且是同一个 tmux pane。

```sh
cargo test --manifest-path src-tauri/Cargo.toml --lib macos_keychain_round_trip -- --ignored

HAPPIEST_TEST_HOST=127.0.0.1 HAPPIEST_TEST_PORT=22 HAPPIEST_TEST_USER=your-ssh-user \
HAPPIEST_TEST_SSH_KEY=/path/to/test-private-key \
HAPPIEST_TEST_HOST_KEY=SHA256:your-verified-fingerprint \
HAPPIEST_TEST_CWD=/path/to/empty-test-project \
cargo test --manifest-path src-tauri/Cargo.toml --lib codex_context_survives_client_handoff -- --ignored
```

`paired_devices_exchange_records_and_gain_mac_terminal_access` 验证一次性配对、双向合并和终端授权；`silent_phone_is_released_from_the_mac_session` 验证心跳超时，约需 45 秒。
</details>

## 📚 文档

| 文档 | 内容 |
|---|---|
| [DESIGN.md](DESIGN.md) | 界面规范、明暗主题，以及**术语表** |
| [DEVELOPMENT.md](DEVELOPMENT.md) | 应用架构、工程检查与 CLI 实测记录 |
| [PERFORMANCE.md](PERFORMANCE.md) | 性能分析记录 |
| [RELEASES.md](RELEASES.md) | 每个打包版本的改动 |

<p align="center"><sub>基于 Tauri、React、xterm.js、russh 和 tmux 构建。</sub></p>
