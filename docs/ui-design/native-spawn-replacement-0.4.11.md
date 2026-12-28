# 原生重建预检：真实 tmux 与 helper

2026-12-27 · macOS ARM64 · Happiest 0.4.11。

新增 `ssh::tests::spawn_guard_tests::spawn_replacement_refuses_a_live_previous_terminal`，通过真实 `Machine::tied_exchange` 建组、创建成员请求、claim、join，再从成员清单移除原成员，同时保留同 id 的隔离 tmux 活窗格。

- 原终端仍存在：`request_claim` 必须拒绝，批准请求文件逐字节不变。
- 停止原终端：用户明确指定旧成员的重建 claim 才能成功。
- 测试不启动真实模型。仅用一次性 HOME、XDG_DATA_HOME、TMUX_TMPDIR，测试本身要求 `/tmp/happiest-spawn-native.*` 和独立授权标记，默认忽略。

主源码实现通过测试（1/1）。失败对照在独立源码副本里只禁用“原终端仍存在”预检，不改工作树或已验证安装包；相同用例失败于 `a live old terminal must refuse replacement`，实际收到了 `claimed: true`。这证明预检保护了真实 helper 会允许的重建，不只是模拟返回值或静态断言。

本地证据：`dist-mobile/reviews/tied-create-delivery-0.4.11/verification/happiest-0411-spawn-native-{green,red}.log`。主源码冻结 hash `e01ca28a…` 与最终两端构建一致。完整摘要和校验文件位于 `dist-mobile/releases/0.4.11/`。
