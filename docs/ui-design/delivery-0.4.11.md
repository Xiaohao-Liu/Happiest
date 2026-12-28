# 0.4.11 · Tied 成员批准信息恢复交付

2026-12-27。承接用户 T-17「成员创建了，但批准信息未入 CLI」。统一 UI 和 Room 阶段已在 [0.4.10 交付](delivery-0.4.10.md) 与 [PR #34](https://github.com/Xiaohao-Liu/Happiest/pull/34) 中记录；本页是后续 0.4.11。

## 改动和证据

旧逻辑在创建成员后立即删掉审批请求，之后才尝试填入。一旦 CLI 尚未就绪、只读、挂接失败或回执丢失，初始任务和恢复入口就一起消失。

新流程分开保存创建和投递状态：批准内容先保留，成员只绑定一次；只有目标终端明确确认填入才清理请求。明确未写入可重试同一会话，结果不明先核对终端。已确认的 worktree 复用原路径；创建结果未知时停止重复创建。成员启动失败后提供显式恢复，原 tmux 终端还存在时原生预检拒绝替换。复制仅显示「已复制」，填入仍由用户按 Enter。

- [实施与真实入口红绿](tied-create-delivery-investigation.md)：65 项界面检查、18 项 Python 成员/加入/桥接检查、86 项 Node、131 项 Rust、完整工作台 22 组。
- [独立复核](tied-create-delivery-review.md)：并发、刷新、丢失回执、工作目录、启动失败与恢复。旧轮发现保留作审查记录，以末尾最终结论为准。
- [原生旧终端预检红绿](native-spawn-replacement-0.4.11.md)：真实 Machine/helper/tmux；禁用预检的独立源代码副本会错误返回 claimed:true，主树已拒绝且原稿未变。
- [Room 升级修正](room-helper-upgrade-0.4.11.md)：Room 助手 revision 2 安装到既有 revision-1 组，24 项通过；任务、决策、队列与 Room id 保留。

## 安装包

- Mac：[Happiest-macOS.zip](../../dist-mobile/releases/0.4.11/Happiest-macOS.zip)
- Android：[Happiest-Android-arm64.apk](../../dist-mobile/releases/0.4.11/Happiest-Android-arm64.apk)
- [校验和](../../dist-mobile/releases/0.4.11/SHA256SUMS)

Mac ad-hoc app 和解压 ZIP 验证通过，个人签名副本独立保留。Android 版本 4011、包名 dev.happiest.prototype、原 v2 签名均已验证。最终应用源码摘要 e01ca28a…在打包前后相同。真实远程 Agent、物理 Android/WebView、系统输入法和辅助功能仍为平台实测边界，测试未向用户真实 CLI 输入任务。

## 实际界面

![明确拒绝后保留原任务和重试入口](../../dist-mobile/reviews/ui-audit-2026-12-26/investigation-tied-create-delivery/ui-recovery/spawn-refused.png)

![回执不明时保留原稿并提示核对](../../dist-mobile/reviews/ui-audit-2026-12-26/investigation-tied-create-delivery/ui-recovery/spawn-lost.png)

0.4.10 已获 A-7 批准并创建 PR #34；0.4.11 经 A-9 授权，由 Git Sync 追加提交 `7020c6d94441adf366a5718a996a0ef4af91a0f5` 并更新 PR。PR 保持待合并，详见 [推送核对记录](pr-result-0.4.11.md)。
