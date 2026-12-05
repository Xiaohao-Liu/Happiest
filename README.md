# Happiest

Happiest 从 Mac 管理本地和远端的 Claude Code、Codex 与 Antigravity CLI 会话。远端走 SSH，本机直接使用系统伪终端，持久会话都由 tmux 管理。连接同一台机器、使用同一 SSH 用户的客户端共享远端会话列表，可以接回同一个运行中的 Agent。原型使用 Tauri、React、xterm.js、russh 和 tmux。

界面布局、组件和明暗主题规则见 [界面设计规范](DESIGN.md)。

## 使用

1. 启动后，「机器」区自动加入本机并检测已安装的 CLI。本机可直接新建会话，无需开启 macOS 远程登录。机器需启用 SSH，本地与远端的持久会话均需要 tmux。
2. 打开 Happiest，在「设置 → 机器」点击「新增机器」，填入机器的地址、端口和 SSH 用户，选择密码或 OpenSSH 私钥。首次连接时核对主机指纹。若勾选「记住到 macOS 钥匙串」，以后点击机器条目即可连接。若机器缺少 tmux，工作区会显示可复制的安装命令和「重新检测」入口。 新增远端机器并验证主机指纹后，应用以 SSH 用户身份通过官方安装器安装缺失的 Codex、Claude Code 和 Antigravity CLI。首次登录仍由 CLI 引导。安装失败可进入「机器概览」或机器详情重试。 [Codex CLI 安装](https://learn.chatgpt.com/docs/cli) · [Claude Code 安装](https://code.claude.com/docs/en/quickstart)
3. 在左侧点击已有会话，或选择「新建会话」。当前已打开某个会话时，点击「新建会话」默认继承该会话的机器、项目目录与标签，并直接进入新建页；未选中会话且目标为本机时，默认打开「继续已有会话」，可以按 CLI、标题或目录查找。点击一条历史会话即传入原会话 ID，Happiest 已打开的同一条会话可直接接回。切换到「新建会话」可启动空白对话。项目目录留空使用主目录。
4. 在「设置 → 通用」调节终端字号，默认 12 px。Mac 上也可用 ⌘−、⌘+、⌘0。
5. 点「分离会话」或关闭客户端后，进程继续在 tmux 内运行。重新连接后从左侧会话列表打开。若另一端仍在使用，先进入只读，再按「接管终端」切换输入权。
6. 若要结束远端进程，点终端右上角的「退出会话」，在确认框中再次选择「退出会话」。

Mac 上点终端右上角的「继续历史会话」，或按 ⌃⌘R，填入 `/resume` 后按回车。模型、推理强度和权限模式可在 CLI 内调整。

Antigravity 使用 Google 的 `agy`。在「新建会话」中选择 Antigravity，首次运行按 CLI 提示登录并确认工作区。机器详情的「安装缺失的 CLI」可安装 `agy`。在 Mac 的「继续已有会话」中，每个工作区显示缓存里最近的一条 Antigravity 会话。完整列表可在它自己的终端内输入 `/resume`。Happiest 启动 Antigravity 时会添加用于状态上报的独立 Hook，已有 Hook 会保留。 [Antigravity CLI 安装](https://antigravity.google/docs/getting-started?tab=cli) · [Antigravity Hooks](https://antigravity.google/docs/hooks)

在「新建会话」里点带有「安装」标记的 Agent，即可给当前所选机器安装这一个 CLI。安装结束后可以在同一窗口启动会话。目录分组、历史会话和终端标题会缩写长路径，悬停可查看完整路径。

点终端右上角的「添加文件」，可将 Mac 上选中的文件放到当前会话的工作目录。目标里有同名文件时会先确认覆盖。添加后可复制完整路径，或点「插入路径」把路径放进当前输入框，继续编辑后再提交。

左侧会合并已连接机器的会话，每条会话都带所属机器的标签。已记住凭据且指纹已验证的机器会在启动时尝试连接。会话名称优先显示远端终端标题，缺少标题时使用 Agent 和项目目录。会话行右侧「⋯」提供置顶、编辑名称和标签、移到空间、复制目录、复制 Agent 会话 ID 和结束并移除，也可在「设置 → 会话」里统一管理。置顶区域位于列表顶部，标签筛选也适用于置顶会话。列表状态灯用绿点脉冲表示运行中、蓝点闪烁表示 Agent 正在等你确认权限或回答问题、黄点表示空闲、灰点表示尚未收到状态、红点表示不可用。待确认的会话会排在左下角活动栏最前面，所在空间的圆点也会显示蓝环。悬停状态灯可查看状态来源。

远端命令会读取登录 shell 的 `PATH`，所以通过 nvm、fnm、volta 或 bun 安装、只在 `.zshrc` 中配置路径的 CLI 也能找到。状态追踪依赖机器上的 `python3`，缺少时机器概览会给出安装命令。

新版创建的 Claude Code 会话用会话级钩子跟踪任务。提交后保持运行中，响应结束和 API 错误会更新状态。支持后台任务字段的版本会为正在进行的后台任务保留绿灯，空闲通知可清除该状态。钩子使用机器上的 Python 3。 [Claude Code Hooks](https://code.claude.com/docs/en/hooks)

新版创建的 Codex 会话仍显示原生 TUI。Happiest 通过 SSH 转发到该会话的私有 Unix 套接字，从 Codex App Server 检查当前轮次和 CLI 报告的后台终端。此路径需要支持 Unix 套接字模式的 Codex 和允许 Unix 套接字转发的 SSH 服务。 [Codex App Server](https://learn.chatgpt.com/docs/app-server)

旧会话和未能取得 CLI 状态的会话用近 16 秒的 tmux 活动估计。当前运行的会话继续可用，无需重启。

在「设置 → 会话」分别选择当前空间的分组方式和标签筛选。切换空间会恢复该空间上次的选择。点击组标题即可折叠或展开，折叠状态会保存在本机。主题、会话名称和自定义标签保存在本机。

在机器详情中可以「移除机器」：Happiest 会移除这台机器的条目、已保存的 SSH 凭据、端口转发，以及它在空间、最近使用、置顶和 Tied 组中的会话记录，并同步到其他设备。机器上的会话和文件不受影响，重新添加后仍在运行的会话会重新出现。

已连接机器后，可以在「设置 → 机器」打开「临时终端」。它使用机器的默认登录 shell，无需 tmux。退出、切换到另一终端或关闭窗口会断开临时终端。Happiest 不记录临时终端的输出，也不在会话列表中保留条目。远端 shell 自己的历史设置仍然生效。

左侧栏缩到约 210 px 时自动采用紧凑排列。分栏布局中，左栏、终端和右侧详情的最小宽度分别为 148、300 和 240 px。机器详情的「修改名称」可设置本机的显示名称，留空时使用主机地址。连接、钥匙串和会话归属仍按原 SSH 端点识别。

置顶区域（置顶会话与置顶分组）和其他会话或分组之间自动显示分隔线。「结束并移除」会结束 tmux 会话，并从所有已同步设备的侧栏、空间、最近使用和置顶中移除该条目。CLI 原生历史仍会保留，本机可通过「历史会话」恢复，远端可用 `claude --resume` 或 `codex resume` 继续。升级时会清理旧归档，离线机器的会话在重新连接后处理。切换会话时，应用会先显示内存中最近的终端快照，重新接入后替换成实时画面。

设置中的机器区可折叠，展开后最多显示三行，其余条目可在区内滚动。标题旁的「机器概览」显示每台机器的连接、CLI、会话和硬件摘要。点具体机器可查看会话统计、CPU、内存和 GPU 详情，并通过「文件」浏览目录。每块 GPU 使用独立卡片显示利用率条、显存和可读取的温度。装有 `nvidia-smi` 的机器可显示每块 NVIDIA GPU 的利用率、显存和温度。macOS 会显示系统报告的 GPU 型号及可读的 GPU 核心数。

终端右上角的详情按钮可打开文件浏览或查看从会话开始后更新的文件。「文件」从会话目录打开，可返回上一级或输入路径，浏览当前机器账号有权限访问的目录。宽屏默认将会话详情固定到右侧，也可在「设置 → 通用」修改。产出页在会话目录内按修改时间筛选，目录中其他进程的改动也可能出现。文件支持下载，HTML、PDF、Markdown、常见图片和文本支持应用内预览。HTML 在隔离视图中显示，外链资源和脚本停用。预览上限为 24 MiB，文本类文件上限为 2 MiB。

点击终端中的文件链接，会在会话详情直接预览相应机器上的文件。HTTP 和 HTTPS 链接会交给系统浏览器。文件预览标题栏可切换全屏，按 Esc 返回。

机器详情和会话详情的「文件」页都可以上传单个文件、新建文件夹、重命名和删除。删除以及同名文件覆盖需要确认。文件夹需清空后才能删除。

打开远程机器详情的「端口转发」，填入机器服务端口和可选名称。本机端口可以留空，由系统自动分配。转发在本机 127.0.0.1 监听，通过 SSH 访问机器的 127.0.0.1，需要 SSH 服务允许本地 TCP 转发。关闭详情后转发继续运行，点「停止」或关闭应用可结束转发。终端里的远端 localhost 链接会提示绑定或复用转发，然后保留原路径和参数在浏览器打开。

## 空间

已有会话默认进入默认空间。点侧栏顶部的空间标签，或在会话侧栏左右滑动，可切换空间。横滑时相邻空间会随手势进入视野，滑动距离足够后松手即可切换。侧栏工具栏也可打开临时终端和机器概览。新会话进入当前空间。从会话菜单选「移到空间」即可移动条目，正在打开的会话会跟随移动。切换空间时，会话进程继续运行，Mac 会尝试接回切入空间上次打开且仍可达的会话。

在「设置 → 会话」创建、重命名和删除空间，也可跨空间搜索、置顶或结束并移除会话。删除空间会把其中的会话移到默认空间。空间和归属保存在当前设备。其他空间的 Agent 完成或会话结束时，应用会集中显示提示，空间标签保留未读标记。

## 设置与完成提示

在「设置 → 通用」可调整主题、终端字号、手机布局、新会话默认 Agent、宽屏详情、默认保存 SSH 凭据和完成提示。Claude 的 Stop 钩子与 Codex 的最新轮次状态可触发回复完成提示。旧版会话若只有原生运行状态，则以回到空闲提示。打开其他会话时，可从会话条目上的提示点查看更新。

## Android 普通版与 HD 版

- 普通版打开后先显示机器和会话，点会话进入终端，左上角可返回列表。软键盘和常用终端按键位于底部。
- HD 版在同一窗口显示机器会话侧栏和终端。Android 普通版和 HD 版的会话详情使用弹窗。两版可同时安装，也可在应用内切换布局。
- Android 自动发现同一 IPv4 子网内运行 Happiest 的 Mac。「附近的 Mac」会出现在机器列表，点条目会打开「设置 → 局域网同步」并预填地址，再扫 Mac 上的二维码即可。
- 在 Mac 的「设置 → 局域网同步」生成二维码，手机用 Happiest 扫码。两端共享 SSH 机器、机器名称和最近打开的会话记录。**Mac 本机的会话不走 SSH**：扫码即授权这部手机通过配对连接直接列出、新建、打开、输入和结束 Mac 上的 Claude Code 与 Codex 会话，Mac 无需开启「远程登录」。请只把二维码给信任的设备。
- 0.1.10 及更早版本配对的手机没有终端授权。升级后请在 Mac 上重新生成二维码，在手机「设置 → 局域网同步」重新扫码，原配对和置顶会保留。
- 公网配对时，在 Mac 打开「允许公网连接」开关再生成二维码。在 Android 的「设置 → 局域网同步」输入公网 IPv4 及可选同步端口，再扫码。公网地址需要可达 Mac 的 TCP 47728，非默认外部端口可写为 `IP:端口`。同步和 Mac 本机终端共用这个端口。同步不可达时显示离线并保留已同步的记录。
- 已配对的 Android 可在同一设置页点击「更换连接地址」。输入新的地址并扫描同一台 Mac 生成的二维码即可切换，留空可切回局域网。切换前的配对在新地址认证成功后更新。
- Mac 与 Android 双向同步置顶和取消置顶。离线时本机仍可修改，复联后同步。切换同一台 Mac 的地址时，会话继续出现在原先的置顶分组中。
- 手机首次使用同步来的其他机器时，输入密码或 OpenSSH 私钥并核对主机指纹。默认勾选「在此手机保存 SSH 凭据」，登录成功后保存。再次打开应用即可直接点会话。Android 用系统 Keystore 加密本地记录，iOS 使用本机钥匙串。可从「机器详情 → 连接选项 → 移除凭据」删除已保存的登录。
- 其他机器由手机通过自己的 SSH 连接查询实时会话、打开终端和读写文件。Mac 本机会话的文件浏览、上传和端口转发仍在 Mac 上操作。若其他设备正在使用相同 tmux 会话，手机先以只读方式打开，可以主动接管。
- 打开 Mac 终端期间，手机与 Mac 每 15 秒互发心跳。手机休眠或断网超过 45 秒，Mac 会自动释放它的终端连接，不会把会话误判为仍被手机占用。
- 手机在前台、Mac 可达时约每 8 秒同步一次。切回前台或恢复网络会立即尝试同步。已同步的记录保存在设备上，Mac 离线时仍可直连其他机器。关闭 Mac 同步只会停止后续记录交换。
- Mac 的「设置 → 局域网同步」列出每台已配对手机的最近连接时间和地址，可单独「移除」某台设备。同一地址连续多次配对或校验失败后会被暂时拒绝。
- 配对经二维码携带的证书校验 Mac 身份。二维码一次有效，120 秒后过期。密码和私钥不进入同步数据，Mac 终端数据只在已授权的加密配对连接上传输。终端支持本地惯性滚动。Android 优先使用 WebGL 渲染，全屏 CLI 滑动会合并远端请求，等待响应时仍可收发终端数据。

### 从 Mac 发送 Android 更新

首次手动安装 v0.1.1 或更新的 APK 后，打开已配对的手机应用，Mac 的「设置 → 局域网同步」会显示手机机型、普通版或 HD 版、版本与在线状态。点击该设备的「发送更新」，选择同版本类型、版本号更高的 APK。手机在「设置 → 局域网同步」中下载更新，再点「安装更新」进入 Android 系统确认。首次可按系统提示允许 Happiest 安装应用。安装包需要与手机现有应用使用同一签名。 [Android 安装权限](https://developer.android.com/reference/android/content/pm/PackageManager#canRequestPackageInstalls())

更新包只提供给所选设备，双方经已配对的 TLS 连接传输。手机校验包大小和 SHA-256，再核对应用标识、版本和签名。Mac 在手机重新上报版本后显示「已安装」。待发送的包由此次运行的 Mac 应用保管，退出 Mac 应用后可重新选择文件发送。

## 构建 Mac

需要 Node.js（满足 Vite 7 的版本要求）、Rust stable 和 Apple Command Line Tools。

```sh
npm ci
npm run tauri -- build --debug --bundles app
```

应用会生成在 `src-tauri/target/debug/bundle/macos/Happiest.app`。本地开发可运行 `npm run tauri -- dev`。

## 构建 Android

安装 Android SDK、NDK、JDK 17 和 Rust 的 `aarch64-linux-android` 目标，并配置 `JAVA_HOME`、`ANDROID_HOME` 和 `NDK_HOME`。使用以下命令依次构建两个 arm64 调试 APK。 [Tauri Android 环境](https://v2.tauri.app/start/prerequisites/#android)

```sh
npm ci
node scripts/android-build.mjs phone
node scripts/android-build.mjs hd
```

APK 分别生成在 `dist-mobile/Happiest-Android-arm64.apk` 和 `dist-mobile/Happiest-HD-Android-arm64.apk`。iPhone 界面与扫码接入共用移动代码，iOS 发行仍需 Xcode 和签名。

## 验证

Mac 钥匙串测试使用临时条目，测试结束后移除。Codex 验证需要专用 SSH 测试账户或测试机、测试私钥、已登录的 Codex 和空项目目录。它会启动一个真实 Codex 会话，通过两个独立 SSH 连接完成两轮对话，检查第二端能否取回第一轮上下文，以及 tmux pane 中的进程 ID 是否相同。

```sh
npm run build
cargo test --manifest-path src-tauri/Cargo.toml --lib macos_keychain_round_trip -- --ignored

HAPPIEST_TEST_HOST=127.0.0.1 \
HAPPIEST_TEST_PORT=22 \
HAPPIEST_TEST_USER=your-ssh-user \
HAPPIEST_TEST_SSH_KEY=/path/to/test-private-key \
HAPPIEST_TEST_HOST_KEY=SHA256:your-verified-fingerprint \
HAPPIEST_TEST_CWD=/path/to/empty-test-project \
cargo test --manifest-path src-tauri/Cargo.toml --lib codex_context_survives_client_handoff -- --ignored
```

Mac 上已通过钥匙串读写与双 SSH 接力测试。局域网同步可用 `cargo test --manifest-path src-tauri/Cargo.toml --lib paired_devices_exchange_records_and_gain_mac_terminal_access` 验证一次性配对、双向合并与终端授权。手机经配对连接操作 Mac 会话可用 `TMUX_TMPDIR=$(mktemp -d) cargo test --manifest-path src-tauri/Cargo.toml --lib paired_phone_drives_a_mac_session_without_ssh -- --ignored` 验证；`silent_phone_is_released_from_the_mac_session` 验证心跳超时，约需 45 秒。跨平台架构见 [开发文档](DEVELOPMENT.md)。
