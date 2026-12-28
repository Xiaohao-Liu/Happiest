# 负责人会议 · 从邀请流程到协调组 Room

2026-12-27 · 以当前 Mac 工作区为范围。

## 1. 现在的负责人会议

负责人会议就是全局协调组自己的 Room，界面在 `src/meeting-room.tsx`，读取与下派由 Dev 的 coord 命令和 `src/coordinator.ts` 提供（见 `dist-mobile/reviews/coordinator-backend/verification.md`）。

- 入口：Rooms 顶栏、协调组卡片和手机底栏的「开启负责人会议」打开协调组的 Room 面板；没开轮次时面板只填议题和主持。开会不需要对接人、公开名、项目 Room 或邀请。
- 协调组只读范围内各组的最近终端输出、Room 任务与动态、Monitor 和 Todos，疑似密钥自动遮蔽，每次读取在白板留记录。开会时 Mac 刷新各组负责人，静默续接可恢复的会话，不发指令。
- 协调组向下的每个动作（派任务、让负责人开 Room、请求结束组、提议新组）是协调组 Room 里的一张决策卡，由用户逐张确认后 Mac 执行；回执写回会议任务，失败可单条重试（`coord_retry {id}`）。
- 待决定只数房间决策卡，会议的动作卡算在协调组 Room 里（`src/room-decisions.ts`）。组织架构不再画会议节点和会议连线。

已删除：邀请与邀请预览、代表确认、意见轮次和补问、对接人参会门槛、Rooms 多选与「邀请所选组」、「批量检查对接人」、会议弹窗和 5 步进度、组织架构里的会议节点与代表标记、「等我处理」里的会议待决定。

## 2. 旧会议记录（只读）

邀请流程留下的会议记录仍可查看，入口是 Rooms 协调组卡片上的「旧会议记录（N）」（`src/council-records.tsx`，`useCouncilRecords` 由 `useOverview` 挂载）。

- 前端只调用 `councilCall` 的三种操作：`list`、`show`，以及对单条失败行动的 `retry_action {id, rev, version, group, action}`。`src/council-meetings.ts` 的 `Operation` 类型只剩 `retry_action`。
- 详情分「决策卡」和「行动回执」两页。决策卡只读显示建议、备选、取舍、假设和各组分配；回执页保留单条重试、复制指令和「预览 Todos 变更」。旧流程停用时还没结束的会议标「未完成 · 已停用」并说明不会继续，不提供任何操作。
- Todos 条目和 Todos 浮岛里带会议来源的条目仍通过 `source(ref)` 打开对应记录；点「打开 X 房间 T-n」先重读会议、用 `resolveAction` 核对，再跳到原 Room 任务或组收件箱。
- 旧记录读一次，打开时再读，不轮询。旧记录不计入待决定。

Mac 在收窄范围或关闭协调时立即停止向被撤权组中转。曾接收授权的组即使没有普通桥接也会收到空配置，离线时重连补发。旧时间戳的配置被拒绝。冷启动尚未读到房间时，只保留身份一致的既有绑定并标离线，不新授权、不投递。离线、缺席和已提交意见都不算同意。原有普通 Tied 任务队列继续独立工作。反向只允许原邀请的结构化回复，不增加项目向协调组发送普通任务的权限。`council_import / council_ack` 属于 Mac 内部中转接口。未增加云端汇总或外部调用。

## 3. 旧会议的 Todos 草稿

`src/council-todos.ts` 导出 `scheduleAction`、`councilPlan` 和 `resolveAction`。使用 Todos 控制器的 `snapshot`、设置中的原始 `writerKey`、写入机器 ID 和 `throughMac`。手机保留 Mac 发布的原始键。日程条目以 `source` 保存机器、目标组、房间轮次、任务、协调组、会议、版本、行动、代表。`local` 由当前配对 Mac 解析。用户点击来源前先重读会议，再用 `resolveAction` 校验并按 `group,roomId,task` 导航。组级来源只允许 `roomId` 和 `task` 同为空字符串，仍校验组 ID、机器和会议版本。无权、失联或引用无效时保留日程，禁止回退同名目标。

1. 从 `meeting.todos` 取个人行动。`scheduleAction(snapshot, delivery, date, time, itemId)` 只修改副本。日期时间由用户或写入会话给出，不用分配时长虚构具体时段。改期保留原 ID。不要自动删除未勾选的旧事项。
2. 调 `councilPlan(writer,{op:"preview",base:snapshot.revision,proposed})`。展示 `diff.added / rescheduled / removed / edited / conflicts`。取消不调用保存。展示重叠时段、同条编辑或删除冲突。
3. 用户确认后用相同的 base、proposed 和 `op:"save",confirmed:true`。写入端核对当前已配置写入会话、机器、CLI 就绪与空输入。只写计划，不写终端。结果为 `stale` 时重新读取，不把失败标成已保存。
4. `op:"merge",original:snapshot.content,base:snapshot.revision,proposed` 以读入时的计划为基线，保留其他日期与其他条目的并发修改。同条冲突保留双方值，人工解决后按返回的最新 revision 再预览、确认。勾选保存在单独文件，不能生成项目验收回执。

```sh
happiest-todos show --json
happiest-todos preview proposed.json --json
happiest-todos write --base REVISION proposed.json --json
happiest-todos merge --base REVISION --original old-content.json proposed.json --json
```

已有计划更新必须带内容修订号，首次建立允许不传。`old-content.json` 是之前 show 的 `result.content`，不要传整个响应。相同内容重试返回 unchanged。旧脚本需要改用 `--base`。普通 CLI 仍按所在机器的系统账户运行，应用端指定写入会话限制只用于应用发起的保存。

## 4. helper 中旧会议命令的去留

由 Dev 在 T-7 之后处理（T-8 约定）。

- 删除：`tied-council.py` 应用侧的 `start`、`invite`、`cancel`、`edit`、`accept`、`return`、`reject`；Agent 侧的 `council start / represent / decline / submit / follow / propose`。`council guide` 改为一句话：负责人会议已改为协调组 Room，请用 coord 命令。
- 保留：`list`、`show`（只读）、`retry` / `retry_action`、`receipt`，以及 Mac 中转的 `council_import / council_ack`，让已经发出的旧行动仍能完成回执。

## 5. 测试

- `HAPPIEST_TEST_ARTIFACTS=dist-mobile/reviews/council-cleanup node scripts/test-council-ui.mjs`：真实的记录 hook 和对话框，会议 IPC 用固定数据且除 `retry_action` 外的写操作一律拒绝；Todos 在临时 HOME 执行 Python 工具。另检查 Rooms、组织架构、手机和协调设置里没有勾选框、邀请、对接人门槛和会议横幅。
- `node scripts/test-meeting-room-ui.mjs`：会议 Room 界面。
- `node --test scripts/council-relay.test.mjs`：Mac 中转接到临时 HOME 内的真实 helper。旧会议的审批与投递回归仍由 `python3 scripts/test-council.py` 和 `python3 scripts/test-council-pty.py` 覆盖，直到 Dev 删除对应命令。
