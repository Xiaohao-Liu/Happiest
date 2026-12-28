# Room 交付物查看与安全预览 · 0.4.13

2026-12-27 · T-27 · Dev。关联 [交付索引](delivery-0.4.13.md)、[交互契约](interaction-contract.md#room-交付物查看补充t-262026-12-27)、[宽度测量](room-layout-width-0.4.13.md)、[原生校验](native-room-artifact-0.4.13.md) 和 [独立审查](room-artifacts-review-0.4.13.md)。

## 使用

1. Agent 完成任务时，用已有的 `task set T-n --status done --note 说明 --artifact /绝对路径 --artifact https://example.invalid/report` 登记交付位置。每个地址一个 `--artifact`。白板用 `note --text 说明 --artifact /绝对路径`。协作说明已加入该约定。
2. 从组的 Room 打开任务详情，或在白板查看笔记。每行突出文件名或域名，第二行保留地址上下文，右侧按钮单独复制地址。点行或聚焦后按 Enter 查看。弹窗列出机器、中转方式、任务编号或白板来源，展开可查看完整地址。Esc 先关预览。
3. 任务完成或当前 Room 关闭后仍可查阅。旧记录在组所在机器上查找，已退出的终端无需恢复。手机仅能经 Mac 访问该组时，点 Room 不再要求额外 SSH 登录。临时查看随焦点会话或空间改变收起，不改变常规按组保留的面板、草稿和宽度。
4. 仅使用登记字段。当前轮次的已关闭档案可查，重新开启 Room 后的历次 `room-archive` 不在本次范围。旧版本在落盘前已经淘汰的地址无法凭空恢复。记录指向当前文件，未复制或固定文件内容。

## 原因与改动

- **摘要丢条目。** 96 KiB 的组摘要在大房间只保留每任务最后三个地址，随后还可能去掉所有已完成任务和白板笔记。前端过去只读取 `room_view` 的留言。现在摘要含 `taskCount`，有缺口时加载最多 200 个完整任务标题索引。选中后取同轮次、同任务的完整记录。超长留言按传输上限保留最近部分并提示，登记地址优先保留。白板按字节游标向前翻页，每批最多 20 条。看不到完整记录时显式提示并可重试。
- **旧组升级。** Room helper 从 2 升到 3，exchange 仍为 20。沿用已保存的任务 JSON 和白板 JSONL。现有应用读取流程会更新旧 helper。超过 20 个不同地址时明确拒绝，保留之前的登记。任务详情、索引、白板分页及文件验证都要求匹配 `roomId`，避免重开后同号的 T-1 指错轮次。旧客户端缺少轮次参数会被拒绝，建议两端同步升级。
- **文件来源。** 使用原有首成员定位组所在机器，预览绑定组、轮次、任务或白板、首成员和机器。手机通过已配对且有终端访问权限的 MacFiles 通道请求。Mac 按自己的组与空间记录解析机器，逐项校验请求，离线和来源变更直接返回错误。文件必须在该机器相同轮次的该任务或白板上精确登记，再通过已有 `remote_files::preview` 做目录约束、普通文件检查和 24 MiB 上限检查。远程读取失败不回退本机。
- **只读与失败。** 文本上限 2 MiB。共用 PDF、图片、Markdown、代码渲染。Room 内 Markdown 不读取相邻文件、不加载远程图片，Mermaid 展示源码。HTML 只看源码。HTTP(S) 只在二次点击后交给系统浏览器，远程 localhost 留在地址页。拒绝未知协议、含凭据的网址、控制字符和上跳路径。目录和不支持的格式保留地址供复制。加载中可关闭，读取失败保留地址并可重试。切组、换轮次或移除记录后不显示迟到结果。
- **边界。** 本任务不创建文件、不编辑、不上传、不把路径自动发给 Agent。全工作台原有的文件浏览、HTML 及具备来源的 Markdown 继续走既有路径。

## 证据

以下目录相对仓库根目录。测试数据使用临时 HOME、合成工作区和后台浏览器。未连接用户的远程机器，未调用真实模型，未启动前台测试窗口。

`dist-mobile/reviews/ui-audit-2026-12-26/room-artifacts-0.4.13/`

| 入口 | 实测 | 记录 |
| --- | --- | --- |
| 升级与登记 | 旧版接受不合规地址且保留模拟旧 helper，2 项失败。缺少轮次仍能查任务另有 1 项失败。更新后完整 helper 套件 26/26，通过旧组升级、长留言、裁剪、关闭、白板翻页、未登记拒绝与容量检查 | `helper-red/run.log`、`detail-red/run.log`、`helper-final/run.log` |
| Agent CLI | 隔离 PTY 实跑 exchange 20 / Room 3，完成任务后两个地址按顺序保留，白板地址可查 | `agent-pty.log` |
| 工作台真实入口 | 旧界面仅显示 1/2 项任务。新版取回 2/2 项、8 个交付物，362 字符路径在四套布局中水平溢出均为 0。包括 6 项原有检查共 43/43 通过 | `ui-old/run.log`、`ui-all4/measurements.json`、`ui-all4/run.log` |
| 同号任务跨轮次 | 加 `--round` 全程复跑，44/44。旧 T-2 详情挂起，轮询切换新 Room 后再点新 T-2，释放旧响应。只显示新地址 `/current/round.md`，读取请求同时包含新轮次及 T-2 | [轮次截图](../../dist-mobile/reviews/ui-audit-2026-12-26/room-artifacts-0.4.13/ui-round/same-id-new-round.png)、[测量](../../dist-mobile/reviews/ui-audit-2026-12-26/room-artifacts-0.4.13/ui-round/measurements.json) |
| 手机配对回环 | 真实 MacFiles、安装的 helper 及本地 SFTP，无运行中的成员终端。错误成员、机器、轮次、任务、路径、越界链接、权限及离线均被拒绝。移除来源校验的对照由 Audit2 独立复现 | `native-final/run.log`、[红绿对照](native-room-artifact-0.4.13.md) |
| 现有交互 | Room 单测 14/14，原 Room UI 浅深色、手机、保留状态、重叠组和新轮次通过。另有负责人核对的 16 组长内容 | `room-unit/run.log`、`room-ui/run.log`、[宽度记录](room-layout-width-0.4.13.md) |
| 编译与 Rust | `npm run build` 含规则、TypeScript、Vite，退出 0。Rust 库 131 通过、35 忽略，另单独运行手机直连 Mac 集成及本次配对测试各 1 通过 | `build-final/run.log`、`cargo/run.log`、`native-final/run.log` |
| 完整工作台 | 02:17:23 至 02:18:56 独占运行，退出 0，22 段通过、106 张截图。涵盖 Room 唤醒、普通文件和端口转发、终端保留、切换空间、HD 文件覆盖、Android 返回与离线恢复。测试脚本及 5 个关键应用文件运行前后校验一致 | [完整日志](../../dist-mobile/reviews/ui-audit-2026-12-26/room-artifacts-0.4.13/workspace/run.log)、[前后校验](../../dist-mobile/reviews/ui-audit-2026-12-26/room-artifacts-0.4.13/workspace/check.txt) |

冻结版本已处理审查中的两项预览加固建议。组机器查找在 `tied-room-host.ts` 和 `tied-inboxes.ts` 检查首成员，主界面复用解析出的 anchor。helper 任务详情在 `tied-room.py` 的 `view` 中拒绝缺失或不同的轮次。旧组编辑与组迁移逻辑中的其他非空断言不参与本次文件读取。

### 截图

以下均为真实 App 的 headless 前端，机器和 IPC 数据由隔离 fixture 提供。PDF 使用实际 PDF.js worker。手机、HD 为 Android UA 与视口模拟，实体 Android、系统外部浏览器及剪贴板未在真机验收。

| 场景 | 记录 |
| --- | --- |
| Mac 中文深色，已关闭任务和完整地址 | [列表](../../dist-mobile/reviews/ui-audit-2026-12-26/room-artifacts-0.4.13/ui-all4/mac-zh-dark-task.png) · [离线后复制](../../dist-mobile/reviews/ui-audit-2026-12-26/room-artifacts-0.4.13/ui-all4/offline-copy.png) · [重试](../../dist-mobile/reviews/ui-audit-2026-12-26/room-artifacts-0.4.13/ui-all4/reconnect.png) |
| Mac 英文浅色 | [Markdown](../../dist-mobile/reviews/ui-audit-2026-12-26/room-artifacts-0.4.13/ui-all4/mac-en-light-markdown.png) · [PDF](../../dist-mobile/reviews/ui-audit-2026-12-26/room-artifacts-0.4.13/ui-all4/mac-en-light-pdf.png) |
| Android HD 英文深色，直连 Studio | [任务](../../dist-mobile/reviews/ui-audit-2026-12-26/room-artifacts-0.4.13/ui-all4/hd-en-dark-task.png) · [远程来源](../../dist-mobile/reviews/ui-audit-2026-12-26/room-artifacts-0.4.13/ui-all4/hd-en-dark-markdown.png) · [本地服务提示](../../dist-mobile/reviews/ui-audit-2026-12-26/room-artifacts-0.4.13/ui-all4/hd-en-dark-remote-loopback.png) |
| Android 手机中文浅色，仅 Mac 中转 | [任务](../../dist-mobile/reviews/ui-audit-2026-12-26/room-artifacts-0.4.13/ui-all4/phone-zh-light-task.png) · [经 Mac](../../dist-mobile/reviews/ui-audit-2026-12-26/room-artifacts-0.4.13/ui-all4/phone-zh-light-markdown.png) · [PDF](../../dist-mobile/reviews/ui-audit-2026-12-26/room-artifacts-0.4.13/ui-all4/phone-zh-light-pdf.png) |
| 安全、历史及切组 | [静态 HTML](../../dist-mobile/reviews/ui-audit-2026-12-26/room-artifacts-0.4.13/ui-all4/static-html.png) · [协议拒绝](../../dist-mobile/reviews/ui-audit-2026-12-26/room-artifacts-0.4.13/ui-all4/blocked-6.png) · [白板前页](../../dist-mobile/reviews/ui-audit-2026-12-26/room-artifacts-0.4.13/ui-all4/earlier-whiteboard.png) · [等待读取](../../dist-mobile/reviews/ui-audit-2026-12-26/room-artifacts-0.4.13/ui-all4/pending.png) · [切组](../../dist-mobile/reviews/ui-audit-2026-12-26/room-artifacts-0.4.13/ui-all4/changed-group.png) · [返回原组](../../dist-mobile/reviews/ui-audit-2026-12-26/room-artifacts-0.4.13/ui-all4/return-group.png) |

### 复跑

从仓库根目录运行，后台截图目录由 `HAPPIEST_TEST_ARTIFACTS` 指定。完整工作台用例请单独运行。

```sh
npm run build
node --test scripts/tied-room.test.mjs
python3 -B scripts/test-tied-room.py
HAPPIEST_TEST_ARTIFACTS="$(mktemp -d)" node scripts/audit-ui-interactions.mjs --artifacts --round
HAPPIEST_TEST_ARTIFACTS="$(mktemp -d)" node scripts/test-tied-room-ui.mjs --width
HAPPIEST_TEST_ARTIFACTS="$(mktemp -d)" node scripts/test-space-workspaces.mjs
cargo test --locked --offline --manifest-path src-tauri/Cargo.toml --lib
(
  unset TMUX TMUX_PANE
  export CARGO_HOME="$HOME/.cargo" RUSTUP_HOME="$HOME/.rustup"
  export HOME="$(mktemp -d /tmp/happiest-room-files.XXXXXX)"
  export TMUX_TMPDIR="$HOME"
  cargo test --locked --offline --manifest-path src-tauri/Cargo.toml --lib paired_room_preview_checks_registration_and_origin -- --ignored
)
```

