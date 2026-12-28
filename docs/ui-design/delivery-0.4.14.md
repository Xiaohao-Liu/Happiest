# 0.4.14 · 交付物复用文件预览

2026-12-27 · T-31。交付物现在与文件列表共用同一个 `FilePreviewPanel`，使用相同的文件标题、刷新、下载、外部打开和关闭布局，并保留地址复制与来源详情。

## 使用

在 Room 打开任务交付物，点文件名进入预览。工具栏可刷新文件内容、下载到当前设备，或交给当前设备的外部应用打开。手机经 Mac 中转时，请让手机与配对 Mac 同时使用 0.4.14。取消保存不会显示已下载；失败保留预览和地址，允许再次手动操作。手机经 Mac 读取文件时，也会把文件保存或打开在手机上。

![桌面共用文件预览工具栏](../../dist-mobile/reviews/room-artifacts-0.4.14/toolbar-final/mac-zh-dark-shared-file-toolbar.png)

![手机 PDF 与下载、外部打开控件](../../dist-mobile/reviews/room-artifacts-0.4.14/toolbar-final/phone-zh-light-pdf.png)

## 实现

- 从 `remote-details.tsx` 抽出 [公共预览组件](../../src/file-preview-panel.tsx)，保留既有文件编辑器与可用操作逻辑；Room 通过同一组件传入只读内容及经登记校验的操作。
- 下载、外部打开使用相同的保存对话框、原子文件保存和外部文件缓存流程。每次操作重新核对 Room、任务、登记地址和机器。手机中转仍由 Mac 按已同步组核对来源，错误的机器、成员、轮次、任务、路径和越界符号链接会被拒绝。
- 下载采用分块流，不受 24 MiB 预览上限约束；真实配对测试验证 25,231,367 字节的合成文件超过该上限仍可下载。取消保存时不启动中转传输。帧大小不符、提前断流或超时会失败，本地文件系统目标在完整接收前不替换。
- Android 使用系统选择器返回的 `content://` 文档位置。先在缓存接收完整文件，再写所选文档；外部打开通过 FileProvider 仅授予缓存文件读取权限。相关 Fs 与 FileOpen 插件和 FileProvider 配置已核对存在于 APK。
- 同一预览的下载和外开共用单次操作锁，避免快速重复点击。操作完成前不接受 Esc 关闭；针对 Android 禁用返回按钮后焦点退到 body 的情况，补齐按键捕获。切组或关闭后的迟到结果不会在新的文件上报成功。

## 验证

| 检查 | 结果 |
| --- | --- |
| 原界面红测 | 4 套布局均缺少共用工具栏，4 项失败；[日志](../../dist-mobile/reviews/room-artifacts-0.4.14/verification/toolbar-red.log) |
| 真实前端 | 72/72，通过中暗/英浅/HD/手机、登记来源、下载、取消、失败、双击、忙时 Esc、刷新、PDF、白板、切组及同号新轮次；[日志](../../dist-mobile/reviews/room-artifacts-0.4.14/verification/toolbar-final.log) |
| 布局与 Room 保留 | 16 组宽度矩阵与原 Room 流程通过；[日志](../../dist-mobile/reviews/room-artifacts-0.4.14/verification/room-ui.log) |
| 完整工作台 | 22 组通过，106 图；[日志](../../dist-mobile/reviews/room-artifacts-0.4.14/verification/workspace.log) |
| Node / Rust | 86 Node、133 默认 Rust 通过；[Node](../../dist-mobile/reviews/room-artifacts-0.4.14/verification/node.log) · [Rust](../../dist-mobile/reviews/room-artifacts-0.4.14/verification/rust-final.log) |
| 原生配对传输 | 实际 helper、MacFiles 与 SFTP，预览上限以上文件下载、身份/地址拒绝通过；[日志](../../dist-mobile/reviews/room-artifacts-0.4.14/verification/native-room-download.log) |
| 保存红绿 | 隔离源码副本去掉帧大小检查、用饱和减法保持对照运行后，异常大小内容被错误接受，真实保存入口测试失败；主树 2 项流检查通过；[红](../../dist-mobile/reviews/room-artifacts-0.4.14/verification/stream-red.log) · [绿](../../dist-mobile/reviews/room-artifacts-0.4.14/verification/stream-green.log) |

Android 首次构建暴露平台错误类型转换差异，修正后双端重新构建。测试均在后台、隔离数据或临时 HOME 下执行，没有向用户 CLI 输入内容，也未在用户桌面启动测试文件查看器。系统保存选择器、外部应用和 Android 文档提供器的真机交互仍需设备验收；前端操作回执在 fixture 中模拟，真实传输与原子保存另以原生测试覆盖。

## 安装包

- [Mac 安装包](../../dist-mobile/releases/0.4.14/Happiest-macOS.zip)
- [Android ARM64 APK](../../dist-mobile/releases/0.4.14/Happiest-Android-arm64.apk)
- [SHA-256 校验和](../../dist-mobile/releases/0.4.14/SHA256SUMS) · [源码摘要](../../dist-mobile/releases/0.4.14/SOURCE-SHA256)

Mac app 与解压 ZIP 的 ad-hoc 签名、仓库外个人签名副本均通过验证。APK 为 `dev.happiest.prototype`，版本 `0.4.14 / 4014`，v2 升级签名保持。五处版本一致；源码摘要 `8307692035a85bec772dce07877c8a937170bf8b631bcbc84e78523a83bc6f6b` 在最终打包前后相同。原有 Android rust-objcopy/libLLVM 剥离警告仍在，APK 构建及签名校验成功。

本批本地交付已验证，房间决策卡 A-14 已授权 Git Sync 将此批追加到 [PR #34](https://github.com/Xiaohao-Liu/Happiest/pull/34)，更新说明并保持待合并。开发会话不执行 Git 写入；实际远端结果由 Git Sync 单独记录。
