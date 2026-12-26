# Room 助手升级链修正

2026-12-27 · 0.4.11。

已有组只会在 `room.py` 首行版本低于 `ROOM_REVISION` 时安装新实现。0.4.10 加入了过期唤醒租约隔离，但 Room 标记仍是 1，已有 revision-1 组不会替换该文件。0.4.11 将 Room 助手标记和内部 `REVISION`、Rust 与 exchange 的 `ROOM_REVISION` 同步为 2。Room 数据 JSON 版本仍为 1；升级只替换助手程序。

`scripts/test-tied-room.py` 新增真实 app `upgrade` 入口回归：先打开 Room，保留待办任务、待审决策与队列；再放入带 sentinel 的 revision-1 助手。旧实现失败于“revision-1 Room was not upgraded”，修复后会安装 revision 2、移除 sentinel，并逐字保留任务和决策文件、原队列事件及 Room id。全套 24 项通过。

- 红测：`/tmp/happiest-room-revision-red.log`
- 修复后全套：`/tmp/happiest-0411-room-python.log`

运行在隔离 HOME，不改用户现有组或向真实终端发输入。该修正包含在 0.4.11 本地交付，不改动已冻结的 0.4.10 PR #34。
