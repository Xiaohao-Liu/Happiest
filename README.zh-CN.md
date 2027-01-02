<p align="center">
  <img src="docs/images/readme-hero-zh.png" alt="Happiest：让 Agent 组队协作，每次交接由你决定" width="100%">
</p>
<p align="center"><a href="README.md">English</a> · <b>简体中文</b></p>
<p align="center">
  <img alt="平台：macOS 和 Android" src="https://img.shields.io/badge/macOS%20%2B%20Android-1f1d2b?style=flat-square">
  <img alt="由你批准的协作" src="https://img.shields.io/badge/collaboration-human%20approved-8366e6?style=flat-square">
</p>

**把 Claude Code、Codex 和 Antigravity 组织成你的团队。** 用 Tied 组分工，让组内成员交接任务，也让不同项目、不同机器上的团队协作。Happiest 统一中转协作任务，你审核内容、决定交给谁，再让工作继续。

用 Space 自定义工作空间，用插件接入浏览器、论文和日程；离开电脑后，在手机上接回同一个会话。

![Happiest 工作台：Tied 组、成员状态、Space 和原生 Agent 终端](docs/images/readme-workspace-zh.png)

| 核心能力 | 你可以做什么 |
| --- | --- |
| **[项目画布](docs/project-canvas.md)** | 直接打开 Tied 组，或跨 Space 关联会话。固定文件、批注结果，核对资料后把指令填入指定 Agent 的终端。 |
| **Tied 组内与跨组协作** | 混合不同 Agent，连接跨项目、跨机器的团队，让 Happiest 传递任务。 |
| **Tied 自动准入** | Mac 默认将任务填入空闲终端，可按组关闭并逐条审核。按回车提交。 |
| **插件与工作流** | 按需启用 Dia 浏览器、Overleaf、Todos，也可以继续开发适合自己的插件。 |
| **Space 工作空间** | 自定义名称、配色和外观，组织会话、Tied 组与网页，流畅切换工作。 |
| **手机电脑同步** | Mac 与 Android 扫码配对，同步工作空间和会话记录，从手机接回终端。 |
| **[远程工作区](docs/remote-workspace.md)** | 在 Linux 或 WSL2 运行 Happiest Server，Mac 和 Android 经 Tailscale 直接连接。Mac 关机后主机继续维护连接和调度。 |

### 连接远程工作区

在 Linux 上用实际监听地址运行 `./happiest-server serve --listen 100.90.1.7 --name workstation`。另开终端，用 Mac 可达的地址运行 `./happiest-server pair --address workstation:46987 --role owner`。进入 **设置 → 工作区**，粘贴配对码并核对指纹。给手机单独生成配对码时可用 `--role control --qr`。

迁移到空主机时，先在本地选择「预览迁移」。是否复制已保存的登录凭据由你决定。打开远程工作区核对后，可选择保留原件，或另行确认清除本地副本。备份、项目文件、钥匙串和 Mac 本机进程均保留。详见[部署、权限和迁移恢复说明](docs/remote-workspace.md)。

## Tied：打通 Agent、项目与机器

一个团队里，Claude Code 可以负责审查，Codex 负责编码，Antigravity 负责研究。它们保留各自的原生 CLI，通过同一种任务交接方式协作。

**组内分工，组间协作。** 同一个 Tied 组组织同一机器、同一 Space 的会话；组间桥接把不同 Space、项目和机器上的团队接起来。无需统一 Agent，也无需把所有项目搬到同一台机器。

```mermaid
flowchart LR
  subgraph A["Payments 组 · Mac · checkout-service"]
    Claude["Claude Code · Reviewer"]
    Codex["Codex · Builder"]
  end
  subgraph B["Perf Lab 组 · Linux · 压测"]
    Agy["Antigravity · Lead（对接人）"]
    Analyst["Codex · Analyst"]
  end
  Claude --> H["Happiest 中转"]
  Codex --> H
  Agy --> H
  Analyst --> H
  H -->|Auto Mode| Terminal
  H -->|手动| Review{"你审核任务"}
  Review -->|批准| Terminal["填入目标成员或对接人的终端"]
  Terminal --> Enter["你按回车，开始执行"]
  Review -->|拒绝| Stop["不投递"]
```

<table>
  <tr>
    <td width="50%"><img src="docs/images/readme-tied-zh.png" alt="Tied 协作画布：角色与允许发送任务的连线"></td>
    <td width="50%"><img src="docs/images/readme-bridge-zh.png" alt="跨组设置：公开组名、对接人和允许发送到的目标组"></td>
  </tr>
  <tr>
    <td><b>组内：</b>指定角色和允许发送任务的连线。</td>
    <td><b>跨组：</b>指定对接人，只向允许的目标组发送。</td>
  </tr>
</table>

跨组只传递完成任务所需的内容：目标、已知条件、交付物位置和验收标准。对方通过组名和对接人角色接收任务，不必公开整组的成员、机器信息或对话历史。代码和数据用仓库分支、产出路径等引用交接。

Happiest 在 Mac 上负责跨组中转，跨机器时 Mac 需要保持在线。组与组不需要互相交换登录凭据，远程机器也不需要安装 Happiest 常驻服务。

## Agent 提议，你来审核

新组和已有组默认开启 Tied 自动准入。需要逐条审核时，在 Tied 设置的协作页关闭并保存。Mac 工作台可见且 Tied 设置已关闭时，任务会自动填入空闲且无草稿的 CLI。点击侧栏「已填入」查看草稿，**按回车提交**。跨组任务需双方都开启自动准入。触发风险提示的跨组文本和增减成员请求仍需人工审核。

![Tied 收件箱：查看跨组任务的来源、目标、正文，再编辑、批准或拒绝](docs/images/readme-approval-zh.png)

协作状态集中在侧栏和看板：谁在运行、谁在等你确认、谁完成了工作。启用 Monitor 后，还能查看一句话主线和各成员的待做、已完成条目。接收方不需要自动回复另一条消息，交付结果由你或发起方检查。

这里的审核覆盖协作任务投递和插件提供的授权、修改审批；终端内的命令权限仍由对应 Agent CLI 的设置控制。

## 并行开工，逐行审阅

- **并行 worktree。** 在 git 仓库里新建会话时打开「在新 worktree 中工作」，Happiest 在仓库旁建 `<仓库>.worktrees/<名称>`，分支为 `happiest/<名称>`，并复制 `.worktreeinclude` 列出的被忽略文件，会话上显示分支。结束会话时，只有没有改动会丢失才默认删除 worktree，否则要确认两次。不会替你提交、推送或合并。
- **审阅 AI 改动。** 终端标题栏显示改动的文件数和行数。打开审阅面板，在行号上拖选（或按 `c`）写批注，一次发送全部批注：每条带 `文件:行号` 和原代码，填入 Agent 的终端，由你按回车提交。
- **Agent 可以请求帮手。** 在 Tied 组中，你可以允许某个成员请求开新成员（`spawn`），或结束它开过的成员（`retire`）。请求进入收件箱，批准前可以修改角色、Agent、worktree 和初始任务。
- **⌘T 一键跳转。** 需要你处理的会话排在最前。输入即可找到会话、空间、Tied 组、机器、worktree、插件和设置页；按 Tab 按机器或空间筛选，没有结果时直接用输入的文字新建会话。

## 用插件定制工作流

在「设置 → 插件」按需启用和管理功能，把浏览器、论文、日程放进同一个工作台。

![插件管理：按需启用 Dia 浏览器、Overleaf 和 Todos](docs/images/readme-plugins-zh.png)

| 插件 | 工作方式 |
| --- | --- |
| **Dia 浏览器** | Agent 借助你的 Dia 登录状态读取网页、下载文件、管理标签页。新网站由你授权，Cookie 留在浏览器里。**设计模式**（⌥⇧D）下点选网页元素、写下要求，连同截图交给会话；不读取任何表单内容。 |
| **Very Happy** | 在 Mac 或 Android 的「设置 → 插件 → Very Happy」使用同一账号登录 veryhappy.dev，通过账号下已有的 daemon 打开 Web 终端、连接 tmux，或从 Happiest 机器列表创建 Agent 并使用 Tied。手机可独立刷新账号机器列表；各设备通过系统安全存储保存自己的凭证。 |
| **Overleaf** | 手动为会话开启项目权限，上方 Agent、下方 TeX 文件编辑、右侧 PDF。在 [PDF 设计模式](docs/overleaf-paper-review.md) 选段或框图、关联证据，在原文旁逐条追问、选择方案并编辑修改请求。审批后可重新编译、对照并下载 PDF。 |
| **Todos** | 选择一个 Agent 会话维护计划，顶部浮岛显示当前或下一项，点击具体动作跳转到相关会话或 Tied 组。 |

**Very Happy 提示网络访问受限时**，连接获准的网络或 VPN，在「网络访问」点「验证访问」。如已获发本设备的访问凭证，可在这里填写。使用 Google 登录时，可复制授权链接到已登录的浏览器个人资料，核对指纹后批准。

![Overleaf 工作流：Agent CLI、TeX 文件树与编辑器、PDF 同时可见](docs/images/readme-overleaf-zh.png)

插件由同一套设置入口管理，各自提供所需的权限和交互。要接入自己的工作流，可以参考现有插件源码扩展 Happiest：[插件列表组件](src/plugin-settings.tsx)、[Dia 浏览器](extensions/dia-browser/README.md)、[Overleaf 工作区](src/overleaf-workspace.tsx)。

## Space：按你的工作方式组织

把开发、研究、写作分别放进 Space。每个空间可以设置名称、配色、明暗外观、分组方式和标签筛选；会话、Tied 组与网页预览围绕当前工作展开。

![Space 设置：名称、独立外观、配色、分组与标签筛选](docs/images/readme-spaces-zh.png)

- **切换接着做。** 快捷键、空间导航和 Mac 触控板手势都能切换，保留各空间的会话与布局；终端先显示上次画面，再接回实时输出。
- **布局由你决定。** 单个终端或上下分屏，可调侧栏宽度；Mac 可以隐藏侧栏，移到左侧边缘临时展开，也支持多个窗口。
- **各窗口、各设备独立聚焦。** 共享空间和会话记录，但你正在看的 Space 不会把另一个窗口或手机切走。
- **产出就在旁边。** 查看文件、PDF、Markdown 和图片；通过 SSH 端口转发打开远程网页预览。Mac 上预览的箭头按钮（⌥⇧D）打开与 Dia 相同的设计模式：选中多个元素、各写一句要求，连同截图发给按空间、分组或 Tied 角色搜到的会话。

## 手机上，继续同一个会话

在 Mac「设置 → 局域网同步」生成二维码，用 Android 扫码配对。同步机器、Space、名称、标签、置顶与会话记录，从手机接回 Mac 上正在运行的会话。

<table>
  <tr>
    <td width="30%" align="center"><img src="docs/images/readme-phone-zh.png" alt="Android 手机上的空间、Tied 组与会话列表" width="260"></td>
    <td width="70%"><img src="docs/images/readme-sync-zh.png" alt="Mac 局域网同步设置与已配对手机、平板的在线状态"></td>
  </tr>
  <tr>
    <td><b>手机：</b>浏览团队，接回终端。</td>
    <td><b>电脑：</b>管理配对设备和同步连接。</td>
  </tr>
</table>

会话运行在 tmux 中，关掉 Happiest 窗口不会结束 Agent。手机经配对的加密连接访问 Mac，无需开启 macOS「远程登录」；其他机器可以用手机本地的 SSH 凭据直接连接。手机和平板共用一个 Android APK，提供普通与 HD 布局。

打开 Mac 会话和跨组中转需要 Mac 在线；直接连接 SSH 机器则需要手机能够访问那台机器。当前提供 macOS 和 Android 构建，iOS 发行仍需单独构建与签名。

## 开始使用

1. **添加机器和会话。** Mac 自动识别本机，其他机器通过 SSH 添加；选择已安装的 Claude Code、Codex 或 Antigravity 和项目目录。
2. **建立 Space。** 按项目或工作类型组织会话，选择外观与布局。
3. **组成 Tied 组。** 新建会话时关联已有会话，或将同一机器、同一 Space 的会话加入组，设置角色和发送连线。
4. **连接其他组。** 在 Tied「对外」设置中填写组名、选择对接人，勾选允许发送到的组；对方配置就绪后即可跨组交接。
5. **继续任务。** 检查已填入的任务，按回车提交。在收件箱处理需要审核的请求。

机器需要对应 Agent CLI、tmux 和用于状态追踪的 Python 3。本机会话不需要开启 SSH 服务。

## 从源码构建

macOS 需要 Node.js（满足项目 Vite 版本要求）、Rust stable 和 Apple Command Line Tools。

```sh
npm ci
npm run tauri -- dev
npm run tauri -- build --debug --bundles app
```

Mac App 输出到 `src-tauri/target/debug/bundle/macos/Happiest.app`。个人签名构建见 [DEVELOPMENT.md](DEVELOPMENT.md)。

Android 另需 Android SDK、NDK、JDK 17、Rust 的 `aarch64-linux-android` 目标，以及 `JAVA_HOME`、`ANDROID_HOME`、`NDK_HOME`。

```sh
node scripts/android-build.mjs
```

APK 输出到 `dist-mobile/Happiest-Android-arm64.apk`。

<details>
<summary>开发检查</summary>

```sh
npm run check:rules
npm run build
cargo test --manifest-path src-tauri/Cargo.toml --lib
```

真实 SSH、钥匙串和设备测试使用隔离环境，具体入口与条件见 [DEVELOPMENT.md](DEVELOPMENT.md)。

</details>

| 文档 | 内容 |
| --- | --- |
| [DESIGN.md](DESIGN.md) | 交互规范、主题与术语 |
| [DEVELOPMENT.md](DEVELOPMENT.md) | 架构、开发检查与 CLI 实测 |
| [RELEASES.md](RELEASES.md) | 版本改动、验证与构建产物 |
| [PERFORMANCE.md](PERFORMANCE.md) | 性能分析记录 |

<sub>截图来自当前应用界面，使用隔离的演示数据；协作流程图用于说明任务交接。基于 Tauri、React、xterm.js、russh 与 tmux 构建。</sub>
