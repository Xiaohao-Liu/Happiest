# 0.4.13 · Room 交付物查看与长内容布局

2026-12-27，用户追加任务 T-26。T-1 的统一设计与 0.4.12 已经 A-12 最终验收；本页记录后续新增的交付物查看需求。

## 目标

Agent 用任务/白板的 artifact 字段向 Happiest 登记交付位置。任务完成后，可在 Room 找到并查看交付物；长路径与完成消息留在面板宽度内。文件按登记组的机器读取，预览只读；缺失、离线和读取失败保留地址并提供恢复反馈。

## 实施与证据

- [长内容布局红绿](room-layout-width-0.4.13.md)：旧布局在真实组件中产生 4592 px 横向溢出；集成后桌面/HD/手机/短屏 × 中英 × 深浅共 16 组通过，原有 Room 开闭/草稿/tab/宽度保留也通过。
- [交付物功能实施](room-artifacts-0.4.13.md)：完整索引、任务详情和白板分页保留登记文件；按组机器读取，只读预览支持 PDF、Markdown、图片和文本，错误地址、失败恢复与复制均有检查。
- [独立审查](room-artifacts-review-0.4.13.md)：核对完整记录、机器来源、手机中转、组与轮次隔离及长内容布局；以报告最终结论为准。
- [原生来源校验红绿](native-room-artifact-0.4.13.md)：真实配对 MacFiles/helper/文件读取；隔离副本移除来源校验后伪造 anchor 触发失败，主树通过。
- [交互契约补充](interaction-contract.md#room-交付物查看补充t-262026-12-27)。

## 实际界面

已完成任务列出文件名和路径，并提供查看与复制入口：

![Room 已完成任务的交付物](../../dist-mobile/reviews/ui-audit-2026-12-26/room-artifacts-0.4.13/ui-all4/mac-zh-dark-task.png)

Markdown 在 Room 的只读预览中显示：

![Markdown 交付物预览](../../dist-mobile/reviews/ui-audit-2026-12-26/room-artifacts-0.4.13/ui-all4/mac-zh-dark-markdown.png)

手机经 Mac 读取组所在机器的 PDF：

![手机 PDF 预览](../../dist-mobile/reviews/ui-audit-2026-12-26/room-artifacts-0.4.13/ui-all4/phone-zh-light-pdf.png)

## 验证

已通过：44 项真实 App 检查（含基础交互与同号任务跨轮次迟到回复）、16 组布局矩阵与原 Room 流程、26 项 Python、86 项 Node、131 项默认 Rust，以及隔离的配对 Room 文件读取和配对手机原生测试。完整工作台 22 组、106 张截图通过，详细最终结果和日志见实施与独立审查报告。负责人另从最终主树独立复跑全部 44 项，退出 0：[日志](../../dist-mobile/reviews/room-artifacts-0.4.13/root-artifacts-final/run.log)。测试未向用户真实 CLI 输入内容。

## 本地安装包

- [Mac 安装包](../../dist-mobile/releases/0.4.13/Happiest-macOS.zip)
- [Android ARM64 APK](../../dist-mobile/releases/0.4.13/Happiest-Android-arm64.apk)
- [SHA-256 校验和](../../dist-mobile/releases/0.4.13/SHA256SUMS) · [应用源码摘要](../../dist-mobile/releases/0.4.13/SOURCE-SHA256)

Mac ad-hoc app 与解压 ZIP、仓库外个人签名副本均验证通过。Android 包名 `dev.happiest.prototype`，版本 `0.4.13 / 4013`，原 v2 签名保持。五处版本一致，源码摘要 `b8d20275468069a74d20a736fa9eeccec069ef27fd3d77c20952c752a64d6927` 在打包前后相同。最新与归档 APK 字节相同。[平台日志](../../dist-mobile/reviews/room-artifacts-0.4.13/packaging/) 已保留。Android 原有 rust-objcopy/libLLVM 警告使库保持未剥离，构建和签名校验成功。

房间决策卡 A-13 已授权 Git Sync 将本批追加到 [PR #34](https://github.com/Xiaohao-Liu/Happiest/pull/34)，保持待合并。实际提交状态以 PR 页面为准。

## 范围边界

当前 Room 的完整任务交付物与 closed 只读档案属于本轮；旧 room-archive 轮次浏览、自动从任意会话文本猜测文件地址、编辑/上传和自动外发不在本次新增功能内。设备原生合成、软键盘和系统输入法依旧保留真机实测边界。
