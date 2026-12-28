# T-18 · 新成员已创建，初始任务未填入

2026-12-27 · 0.4.10 原逻辑复现，0.4.11 共享工作树修复。T-16 已关闭。负责人冻结 0.4.10 快照后授权实施，版本与双端构建由负责人统一处理。

## 结论

旧流程在创建会话并将成员加入空间后，**提前结束了审批请求**。此时还没有确认 CLI 是否可写，甚至可能尚未连接终端。一旦挂接、就绪检查或填入失败，收件箱已无原请求，用户看到新成员，却看不到应填入的任务和失败原因。旧卡片若还在，重新批准还会再创建一个成员。

已在隔离工作台和真实 helper 分别复现这条链路。未访问用户终端，无法判断用户当时遇到的是哪种原生拒绝或网络错误。修复保留此后的审批状态，不能从已删除的旧请求推断或补发原任务。

## 复现与证据

从工作台侧栏打开真实 Tied 收件箱，编辑正文为含中文和图片路径的任务，点击「批准并开会话」。浏览器运行应用的 React 组件、空间、终端和投递逻辑。只在 Tauri 调用边界注入创建、机器会话列表、挂接和写入结果。另在临时目录运行实际 Python helper，核对磁盘里的请求及成员。证据目录为 [investigation-tied-create-delivery](../../dist-mobile/reviews/ui-audit-2026-12-26/investigation-tied-create-delivery/)，下列日志均相对此目录。

| 旧版场景 | 实测结果 | 证据 |
| --- | --- | --- |
| 原生明确拒绝 / 回执丢失 | 先创建，再 `request_finish`，再刷新得到 idle、收件箱为空、挂接同一可写终端。明确拒绝返回 5 次 false，丢回执抛错 1 次。两者明确成功均为 0，卡片、编辑稿和其错误提示消失 | `early/run.log`、`matrix/run.log` |
| 待确认、已退出、挂接失败、结束请求回执丢失 | 待确认仍尝试填入。其余三例未调用原生填入就丢卡。Antigravity 在持续 running 的夹具中约 60.4 秒后才首次尝试 | `matrix/run.log` |
| 同一轮双击、过期卡片重试、创建回执丢失 | 观察到两次创建调用。前端 React busy 状态来不及挡住同一轮点击，机器也未将创建和请求绑定 | `matrix/run.log` |
| 直接调用原 helper | join 后 3 名成员、1 条请求。尚未填入就执行 finish 后变成 0 条请求。再次 join 达到 4 名。2400 字正文加来源行后为 2471 字，超过原生上限 | `helper/run.log`、`spawn-before/run.log` |
| 目录创建结果待核对时复制 | 已复制到夹具剪贴板，未绑定成员的卡片没有结果提示。新增断言先失败，改用公共状态位置后通过 | `ui-copy-red/run.log`、`ui-final/run.log` |

旧路径见 `src/tied-spawn.tsx` 的 `approveSpawn` 原第 98–110 行与 `src-tauri/src/ssh/tied-exchange.py` 的 `request_finish` 原第 1259–1260 行。收件箱正常刷新使过早删除对用户可见。`src/work-log.ts` 仅在进入填入阶段后可能保留本地记录，不能恢复创建请求与目标的关联。

## 处理规则与实现位置

1. **审批与创建**。`src/tied-spawn.tsx` 以同步锁拦截连续点击。`src/tied-spawn-delivery.ts` 先校验来源行和正文总长，再用 `request_claim` 保存用户批准的角色、Agent、正文、目录选项。`src-tauri/src/ssh/tied-exchange.py` 的 `checked_request`、`spawn_decision` 与 `bind_spawn` 在成员锁下校验身份、令牌、路线和人数。读取时不返回创建令牌。
2. **目录与成员**。新 worktree 在创建前占用请求，拿到路径后用 `request_worktree` 保存。结果不明时暂停重新创建，保留复制和核对入口。已确认路径可在启动失败后复用。`src-tauri/src/ssh.rs` 的 `create_with_tie` 先完成携带请求令牌的 join，再启动 CLI。join 绑定 `createdMember` 和请求者关系。前端注册在 `src/main.tsx` 的 `useTiedMemberRequests`，按会话去重并沿用原空间。
3. **创建回执不明**。只尝试撤销仍未绑定的令牌。若撤销在先，旧令牌无法 join，旧启动流程止于 join。若 join 在先，撤销和重复申请都失败，刷新取回原成员。独立复核两种次序均只增加一名成员，见 [T-20 复核第 7 节](tied-create-delivery-review.md)。启动报错时原生先查会话，仍活跃则复用，查不到确定结果则保留绑定。确认未启动且成员被移除时保留卡片，用户可「核对后重新创建」，机器端再次拒绝仍有原终端的替换。
4. **可写性**。首次检查等候最多约 10 秒，单次机器请求耗时另计。待确认、已退出、只读、浏览历史、焦点或挂接变化均不能继续写入。Antigravity 可在支持原生保护的通道上提前交给实际输入框检查。每次尝试前重新核对成员、路线和 CLI 状态。见 `src/main.tsx` 的 `stageIntoSession`、`src/tied-delivery.ts`、`src-tauri/src/lib.rs` 的 `terminal_stage_tied` 和 `src-tauri/src/ssh/agy_input.rs` 的 `stage_ready_tied`。
5. **填入与清理**。`request_stage` 固定目标、正文和本次回执。原生明确返回 false 才能在同一挂接上有限重试。确定未写入时释放填入预留，卡片可「重试填入」。原生抛错、超时或回执不明时保留待核对状态，禁止自动重投。只有明确成功才调用匹配目标和回执的 `request_finish`。若清理回执丢失，界面提示核对，不再填入。`src/tied-queue.ts` 将待核对请求与可执行请求区分。用户也能主动移除请求并保留成员。
6. **结果含义**。复制只显示「已复制」，保留卡片。填入表示目标终端接收草稿，按回车仍由用户完成。初始任务中的路径随正文原样保留。本次没有增加文件传输或自动执行机制。

## 回归与边界

| 检查 | 结果 | 日志 |
| --- | --- | --- |
| `node scripts/audit-ui-interactions.mjs --spawn --rotation --shared` | 65 项通过，其中新增成员审批 24 项，含两种复制反馈、目标断开、挂接后转忙、只读、非确定回执、启动失败复用目录及显式恢复 | `ui-final/run.log`、`ui-final/measurements.json` 及截图 |
| `node scripts/test-space-workspaces.mjs` | 22 组通过，106 张截图。之后仅移动复制反馈位置，已由上行最终组件测试复核 | `workspaces/run.log` |
| `python3 -B scripts/test-tied-{spawn,join,bridge}.py -v` 逐个运行 | 10 + 1 + 7 项通过，覆盖并发、撤销与 join 的两种次序、权限、拒绝、路线、过期令牌和缺失成员 | `python-final/run.log` |
| `node --test scripts/*.test.mjs` | 86 项通过 | `node-final/run.log` |
| `cargo test --locked --offline --manifest-path src-tauri/Cargo.toml --lib` | 131 项通过，33 项默认忽略。另在独立 tmux 下单跑 `agent_stages_to_the_pane_without_a_terminal_client -- --ignored` 通过 | `rust-final/run.log` |
| Audit2 补测 `spawn_replacement_refuses_a_live_previous_terminal` | 已核对独立原生测试通过。即使组内已无原成员，原 tmux 会话仍在时也拒绝重建，请求文件逐字节不变。停止原会话后，显式重建请求才获准 | `native-replacement/run.log` |
| `npm run build`，使用隔离输出目录 | 规则、TypeScript 和 Vite 均通过。存在依赖模块指令与大分块警告 | `build-final/run.log` |

重复验证时将 `HAPPIEST_TEST_ARTIFACTS` 指向独立目录，使用 headless Chromium，工作台全套串行运行。原生测试使用新的 `TMUX_TMPDIR`，清除继承的 `TMUX` 和 `TMUX_PANE`。实际 helper 和 tmux 探针与工作台夹具分层验证，未用用户账号在真实 Agent 中执行任务，未在用户桌面打开测试窗口。
