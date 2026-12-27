# Council Room P1 · 会议、决议与日程接入

2026-12-27 · 以当前 Mac 工作区为范围。会议使用 Tied helper 24 和独立的 council.py 修订 3。项目 Room 仍使用修订 6，Todos 文档仍为 v2。

## 1. 从总览进入

从 `src/council-meetings.ts` 引入 `councilCall`、`meetingRisks` 和类型。端点 `{machine, machineId, group, throughMac}` 指向全局协调组，手机使用 Mac 已发布的组 ID，`throughMac: true` 经 `tied_settings` 请求。不要在手机构造桥接或投递包。用户的全局视图独立于 Agent 的可见目录。

```ts
const { meetings } = await councilCall(endpoint, { op: "list" });
const draft = await councilCall(endpoint, {
  op: "start", groups: selectedGroupIds, topic, hours: 30,
  deadline: Math.floor(Date.now() / 1000) + 1800, rounds: 2, budget: 24
});
const detail = await councilCall(endpoint, { op: "show", id: draft.id });
// 用户看过完整名单、材料范围、地址与风险提示，再执行
const reviewed = await councilCall(endpoint, {
  op: "invite", id: detail.id, rev: detail.rev, version: detail.version,
  reviewed: true, riskConfirmed
});
```

所有时间戳以 Unix 秒表示。`rev` 是记录修订号，每次写入递增。`version` 是决议版本，初始为 0，提案和每次编辑递增。操作使用用户看到的三元组 `{id,rev,version}`。收到版本或授权错误时重新读取显示，禁止自动接受下一版。列表按更新倒序，详情用 `show` 单独读取。复用现有刷新节奏，在面板隐藏时停止刷新。

| op | 输入与效果 |
| --- | --- |
| list / show | 返回 `{meetings: MeetingRow[]}` 或 `Meeting`。`show` 可加 `cardVersion`，旧版本标为 `readOnly`，版本号对应所查卡片。 |
| start | 只生成预览。`groups` 传真实组 UUID，Agent 也可用唯一显示名。同名时必须使用 `team --json` 中的组 ID。上限 12 组。`hours` 是可用小时，最多两位小数。`deadline` 控制讨论，`expires` 控制决议，有效期默认到讨论截止后 24 小时。 |
| cancel / invite | 取消预览或确认邀请。确认前显示议题、名单、组与轮次、对接人、建议代表、在线状态、可共享材料、时间上限、回复截止和讨论预算。`meetingRisks` 复用现有桥接风险高亮。`reviewed` 必须为真，命中风险须另传 `riskConfirmed`。不将预览当成已投递。 |
| edit | 传一整份 `Proposal`，生成新版。可改分配与行动。旧版保留。 |
| accept | 仅确认当前决议，生成各组独立的行动草稿。低于最低投入时必须再传 `confirmBelow: true`。有风险内容还需 `riskConfirmed`。 |
| return / reject | 退回补充或拒绝。前者允许主持人重新提案，后者结束会议。两者都不写项目与日程。 |
| retry_action | 对用户选中的一项重试，传目标组 ID `group` 与组内行动 ID `action`。仅处理失败、待送达且未撤权的记录。旧助手不认识此操作时拒绝请求，不回退到批量 `retry`。 |

### 状态与界面

- `preview → collecting → decision → accepted`。`returned` 可再生成 `decision`。`cancelled / rejected / expired` 均为终态。只给活动会议绘制临时节点。结束后移除高亮，保留历史记录和已有行动。
- `projects` 以邀请时的显示名索引。同名时键为「显示名 · 组 ID」，提案中的 `allocations` 原样复用这些键。跳转使用 `group,machine,roomId`，不能用组名或角色替代。`lead` 是房间负责人，`liaison` 是对接人，`role` 是实际确认的代表角色。未确认前不要把负责人视为代表。`status` 区分 invited、represented、incomplete、submitted、absent、declined、offline、revoked。`submitted` 表示提交意见，不计为同意。`changed` 表示需重核日期、代表或共享依据。
- `rounds` 取 1 或 2，默认 2。`budget` 是最多可发出的逐组联系次数，默认 24。每份邀请、每次逐组补问各占一次。`stop` 为 budget、deadline 或 expired。到期后迟到的意见不能改变决定。讨论结束与决议失效是两个时间点。
- 卡片含 `ideal,minimum,total,reduction,below`、建议、备选、取舍、假设，以及逐组分配、对应意见和行动。前端可即时计算超额，helper 在保存时再拦截。低于最低时写明 `defer` 或 `reduce`，并由用户明确接受取舍。
- `deliveries` 按条显示 `pending → delivered → received → running → verified`。`deliveryUnconfirmed` 是投递结果未确认。`warning: reviewDelivered` 表示该组授权已撤，请用户核对已经或可能已送达的工作。`revoked` 不再投递。`todos` 仅列用户亲自处理的行动，尚未写入个人日程。

## 2. Agent 命令

继续使用各组自己的 `exchange.approval.py --as MEMBER --json`，追加下列命令。实际输入中的 ID 替换为本次会议 UUID。JSON 是单个命令参数。Agent 无批准、编辑决议或写入日程的会议命令。

```sh
council guide
council list
council start --data '{"topic":"下周时间分配","groups":["@FusionA","@KBL"],"hours":20,"deadline":1900000000,"rounds":2,"budget":24}'
council show --id ID
council represent --id ID --data '{"member":"本组会话ID"}'
council decline --id ID
council submit --id ID --data '{"deliverable":"核查表","due":"2027-01-12","ideal":18,"minimum":14,"impact":"逾期将错过评审","needs":"审图","evidence":[]}'
council follow --id ID --data '{"question":"若保留最低范围，还能延期哪些内容？"}'
council propose --id ID --data '{"recommendation":"保留核查和评审","alternative":"延期评审","tradeoff":"暂缓润色","assumptions":["机器可用"],"allocations":{"FusionA":{"hours":15,"reason":"保留核查","actions":[{"id":"a1","task":"T-1","text":"核查图表","personal":true}]},"KBL":{"hours":5,"reason":"只做评审","actions":[{"id":"a1","text":"评审阶段结果"}]}}}'
council receipt --id ID --data '{"version":1,"action":"a1","status":"received"}'
```

- 先用 `team` 核对授权目录。主持人须在协调组内。列表或组织架构发起时由协调组对接人主持。协调组和受邀组均须设置对接人，且 `external.liaison` 仍指向本组成员。未设置时 `council start` 提示「该组没有对接人」。Agent 发起时由该会话主持。只有主持会话可读该会议的跨组意见和提案。
- 每个项目的对接人用 `represent` 确认一位代表。省略 member 时使用当前负责人，未指定负责人时使用对接人。普通成员不能自行加入。代表可声明 `fixed:true` 表示已有独立时段。仅允许引用本次明确共享的 `allowedEvidence`，不得粘贴原始文件。缺字段返回 `missing`，不可按零处理。
- 主持人只可在总需求冲突时补问一次，跳过已固定时段的组。每组只看自己的问题、意见和行动。建议中的组集合必须恰好等于有有效意见的参与组。同组行动 ID 唯一，跨组可重用。每组最多 8 条，总计 32 条。有当前轮次时原任务默认 T-1，组级行动须省略任务编号。
- 只有原组代表或对接人可依次提交 received、running、verified。下一次上下文 Hook 提供查看入口，会议不向忙碌终端粘贴内容，不改项目任务，不接管原 Room 调度，不额外启动常驻进程。

## 3. 写入与权限

会议和项目接收记录各自在组目录 `council/<meetingId>/record.json`。在现有成员锁内检查与原子替换。项目只接收自己的内容。活动标记用于复用原有 `bridge_sync` 周期，授权改变时重核历史。正常在线时在下一次授权同步后撤销，失联时授权租期不超过 30 秒。角色权限由 helper 的 CLI 和应用操作边界实施，与现有 Tied 一样，运行环境信任同一系统账户下的本地文件。

在 Tied 设置 → 对外启用全局协调组时默认选择「全部 Tied 组」。可收窄至受信任组、指定空间或逐组，也可关闭。已保存的选择保持原值。Mac 只为协调范围内、双方都有有效对接人的组生成 `councilAccess`。中转以 `councilLiaison` 单独核对会议收发人。范围内缺少对接人的组只在协调端的 `councilMissing` 中记录 ID 与显示名，用于拒绝无效邀请和避免同名误投，不进入 Agent 目录。普通跨组任务仍需公开名、「允许发送到」和原有审批。会议无需公开名，依次用公开名、首个标签、首位成员会话名称和 Tied。Agent 只能看到裁剪后的目录，同名组补充组 ID。共享摘要仍单独校验双方身份。

用户确认预览后逐组投递。进行中或暂停的组绑定当前轮次。尚未开任务、最近一轮已结束的组绑定组本身，`roomId` 为空字符串，`lead`、`due` 为空值。行动草稿只写入该组会议记录，不开房间、不建任务、不重写历史。后来开启任务时，原草稿和回执仍按原会议、收发人及组授权校验，不赋予访问新一轮的权限。反过来，已绑定轮次的邀请不能降级成组级邀请。

Mac 在收窄范围或关闭协调时立即停止向被撤权组中转。曾接收授权的组即使没有普通桥接也会收到空配置，离线时重连补发。旧时间戳的配置被拒绝。冷启动尚未读到房间时，只保留身份一致的既有绑定并标离线，不新授权、不投递。离线、缺席和已提交意见都不算同意。原有普通 Tied 任务队列继续独立工作。反向只允许原邀请的结构化回复，不增加项目向协调组发送普通任务的权限。`council_import / council_ack` 属于 Mac 内部中转接口。未增加云端汇总或外部调用。

升级时先读取旧授权中的 `fallback` 与 `hostFallback`，再替换授权文件。同步先于脚本升级时拒绝使用旧脚本，等待读取收件箱完成升级。受影响的旧邀请标为 `revoked` 和 `needsLiaison`，界面提示「需要设置对接人」。停止收取意见和接收新行动，已送达的行动保留并提示核对。即便随后指定同一人，也需重新邀请。旧会议中明确指定且仍有效的其他组不受影响。

源端按版本冻结正文。收端按会议、版本、目标组、行动 ID 保存，重复投递只返回原状态，拒绝不同正文或旧版本。接收时核对组、机器、授权、代表、意见序号及截止。有绑定轮次时还核对原轮次和任务。决议一旦接受不再改版，后续更改应发起下一次会议。失联或撤权时不保证收端即时刷新，已送达的工作保留。此处不提供跨机器原子事务。

## 4. Todos 草稿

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

## 5. P1 界面与组织架构接入

`useCouncil(options)` 由 `useOverview` 挂载。总览头部的负责人会议入口可查历史和发起会议。「等我处理」显示待确认邀请和待决策的卡片。Rooms 多选通过 `meeting(rows)` 调用 `council.start(rows.map(row => ({id: row.id, roomId: meetingRound(row)})))`。其中 id 是组 ID。旧轮次或授权失效时需重新选择。双方已设对接人且在可联系范围内、在线、读取成功时，「空闲 · 未开任务」可在列表与组织架构中勾选。最近一轮已结束的组可从「全部」或「已结束」视图勾选，预览说明由谁代表参会，决议进入对应组收件箱，不新建任务。

列表、组织架构、手机缩进列表始终显示缺少对接人的组。点击「设置对接人后可参会」直达对应组的「对外」页，定位到对接人选择框。协调组缺少对接人时不能主持，协调组卡片和协调设置均提供「设置对接人后可主持会议」。离线、历史轮次等不可勾选原因在同一位置显示。

桌面入口常驻在搜索旁，手机入口固定在底部。发起时允许未勾选，在弹窗中再补齐。协调组和项目组的「对外」设置、Rooms 的「批量检查对接人」及发起弹窗共用对接人规则。直接选人会立即保存对接人，取消会议不会撤销这项设置。加入协调范围需要单独确认。逐组模式只追加目标组，受信任组模式明确提示将该组列为受信任组。指定空间模式改为逐组时，保留当前范围内所有组，包括尚未设置对接人的组，再加入目标组。后续新增的组需手动选择。超出 256 项时禁止转换。

组织架构可从同一 hook 读取 `council.meetings: MeetingRow[]`，按 `id` 选择，`council.open(id)` 打开。列表按更新时间降序，筛除了终态。待确认邀请只表示预览，实际参与从 collecting 开始。组级邀请按 `group` 关联，轮次邀请按 `group + roomId` 匹配。`role` 代表已确认的角色，多个同名角色时不能推断具体成员。`owner` 仅在用户应用视图提供。组织架构无需额外轮询。

会议面板在当前窗口用 Dialog 展示。默认回复期限在半小时后，讨论两轮、联系预算 24 次。关闭预览保留未发送的记录，「取消邀请」结束预览。邀请和决策分别核对风险。查看意见后返回决策卡，保留本次未提交的修改。决策版本变化须重新载入。日程另行预览和确认。合并请求同时返回用于合并的当前日程，下一轮核对绑定其 revision。保存前再读会议核对个人行动的授权。原工作台与 Todos 浮岛可从带来源的条目回查会议，回执先重新读取已接受版本，核对行动、组、代表、轮次与授权。轮次行动在同一窗口、同组同轮次的 Room 面板中定位指定任务。组级行动在 Tied 收件箱展示这次选择的已送达行动，内容来自会议记录，关闭后仍可由原回执再次定位。它不创建普通跨组任务。失败时可重试当前行动或复制带有核对提醒的指令。复制不会填入终端或投递。

`HAPPIEST_TEST_ARTIFACTS=/tmp/happiest-council-ui node scripts/test-council-ui.mjs` 运行真实 React 组件、总览和 Rooms 多选，会议 IPC 使用固定数据，Todos 在临时 HOME 执行 Python 工具。`node --test scripts/council-relay.test.mjs` 将 Mac 中转直接接到临时 HOME 内的两个真实 helper，覆盖无普通桥接、冷启动和离线撤权。会议的实际审批、重复投递和授权回归另用 `python3 scripts/test-council.py` 和 `python3 scripts/test-council-pty.py`。

