# Room 交付物原生来源校验红绿 · 0.4.13

2026-12-27，Audit2，T-26/T-27。验证真实配对 MacFiles 入口，不使用假预览函数，也不向用户终端发内容。

## 绿色：生产实现

真实入口测试 `lan::host::room_preview_tests::paired_room_preview_checks_registration_and_origin` 在独立 `/tmp/happiest-room-files.*` HOME 与 TMUX_TMPDIR 下运行。测试建立本地 Machine、安装真实 helper、登记文件和任务、关闭 Room，再通过回环配对连接读取。

- helper 降至 revision 2 时暂拒绝预览，执行现有 read 升至 3 后再次读取成功。
- Room 已关闭且无运行终端，登记的中文/空格路径仍返回预期 `safe` 字节。
- 未授权终端访问的已配对设备被拒绝。
- 错误 anchor、机器、Room id、任务、未登记路径、目录外符号链接、file 协议、未知组与离线机器均被拒绝。

主工作树同一测试 **1/1 通过，退出码 0**：[日志](../../dist-mobile/reviews/room-artifacts-0.4.13/native/green.log)。

## 红色：仅隔离源码副本禁用来源检查

将工作树源文件复制到 `/tmp/happiest-room-artifact-red-source.c30vs1mv`，只把 `HostShared::artifact_machine` 中 anchor/session/机器的一致性条件替换为 `false`；保留组查找、helper 登记与文件读取机制。主树未修改，测试 HOME 和 TMUX_TMPDIR 仍为另一独立目录。

运行完全相同的真实入口测试：伪造 anchor 为同组另一成员时，原应拒绝的请求错误读取成功，测试在 `room_preview_tests.rs` 的 patch 拒绝断言失败。**1 项失败，退出码 101**：[日志](../../dist-mobile/reviews/room-artifacts-0.4.13/native/red.log)。日志明确进入测试后断言失败；不是编译失败。

随后从主树重新编译并运行绿色测试，原校验仍通过。共享 Cargo target 仅用于编译缓存，两个源码目录与运行 HOME 分离；最终安装包会再次从主树构建。

## 边界

这是配对传输、实际 helper、注册记录与本地文件读取的组合验证。错误的远程机器标识被拒绝且不会退回本机，但没有连接用户真实 SSH 主机。UI 文件预览、手机 WebView 与设备软键盘另见 [功能实施](room-artifacts-0.4.13.md) 和 [独立复核](room-artifacts-review-0.4.13.md)。
