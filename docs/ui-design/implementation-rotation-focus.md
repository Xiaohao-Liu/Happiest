# T-16 · 轮换 Agent 后恢复终端焦点

2026-12-27，Happiest 0.4.10。范围限于轮换成功时的焦点交接，版本及双端构建由 Audit2 统一处理。

## 原因

[T-15 的 14 次独立重放](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-terminal-fit/focus/run.log)中，第 4 号样本（从 0 计数）丢失焦点。631.6 ms 时 Paper 的 xterm 已可见，但轮换弹窗仍处于模态，浏览器忽略了对背后输入区的聚焦。633.5 ms 弹窗卸载，活动元素仍是 BODY。旧代码在请求关闭前安排了下一帧的聚焦，React 可能在这帧之后才提交关闭。

## 处理

- [轮换表单](../../src/session-rotation.tsx#L104)等待填入成功和工作台操作返回，使用 `flushSync(close)` 提交卸载。随后同步核对原弹窗已移除、文档仍有焦点、当前焦点在 BODY，且没有其他模态窗口或展开菜单。只尝试聚焦一次，无延时和轮询。
- [工作台](../../src/main.tsx#L4378)在填入前记住窗格和挂接对象。提交后重新校验目标会话、挂接已就绪且允许输入、仍为同一窗格和挂接、未转入浏览模式。复用 [typeInTerminal](../../src/main.tsx#L2108) 校验当前空间、终端和可见性。
- 只在这次提交期间监听指针、键盘、输入、焦点变化和窗口失焦。新操作让本次自动聚焦失效，交接内容仍按原流程处理，成功或失败后清理监听。保留原有的创建、登记、填入、显式拒绝重试和失败草稿处理。确认填入后仍由用户按回车。
- 公共 Dialog、原工作台回归的断言及超时均未改动。

## 可复现检查

在仓库根运行 `node scripts/audit-ui-interactions.mjs --rotation`。可设置 `HAPPIEST_TEST_ARTIFACTS` 保存截图和 `measurements.json`。[专项场景](../../scripts/fixtures/audit-rotation-focus.mjs)使用真实工作台、轮换表单、模态对话框和 xterm。Tauri 调用由隔离数据模拟。先进入 Paper，在会话菜单选择 Switch agent，填写补充说明。暂缓返回填入成功的回执，验证此时弹窗仍在且提交按钮已禁用。回执放行后，记录每次 xterm 聚焦时的空间和弹窗状态，并检查最终焦点。

确定性用例先模拟一次失败并重试。在回执放行时令第一个新安排的帧回调优先于 React 的下次提交。浏览器仍然真实执行聚焦和弹窗的输入隔离。[修复前](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-rotation-focus/red/run.log)退出 1，早帧场景记录 `rotationOpen=true`、`modal=true`、`active=BODY`。这次旧版的普通时序也出现竞态。输入和第二弹窗场景均检测到旧版多余的聚焦尝试。切换空间和挂接断开两项已有保护。

## 结果

[同一批场景首次复测](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-rotation-focus/first/run.log)退出 0。随后补强测试，普通路径用 CDP 鼠标按下和释放提交，成功路径另核对侧栏选中会话和可写挂接。[最终审查](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-rotation-focus/green/measurements.json)退出 0，6 项基础检查和 6 项轮换检查全部通过。

| 场景 | 回执放行后终端聚焦次数 | 结果 |
| --- | ---: | --- |
| 早帧、失败后重试 | 1 | 轮换弹窗已移除，Paper 新终端聚焦。失败时保留草稿，两次填入尝试使用相同目标和内容，只创建一次 |
| [鼠标点击提交](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-rotation-focus/green/rotation-normal.png) | 1 | 弹窗已移除，Paper 新终端聚焦，一次创建、一次填入 |
| 暂缓回执时切到 Gamma | 0 | Gamma 保持当前空间 |
| 挂接收到关闭事件 | 0 | 没有聚焦断开的终端 |
| 用户已经敲键 | 0 | 放弃自动聚焦 |
| 打开第二个模态窗口 | 0 | 输入框保留焦点 |

所有场景均未自动发送回车。空间变更通过触发真实空间按钮的点击处理模拟并发导航，第二弹窗使用原生 `showModal()`。这些检查覆盖浏览器内的交互，未接触用户窗口、实际终端或在线账户，未验证原生 WebView 的系统焦点与软键盘。

- [原始独立脚本重放](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-rotation-focus/replay/run.log)与 T-15 使用相同脚本，修复后 14/14 聚焦 Paper。逐条检查每次都仅调用一次终端聚焦，调用时轮换模态已消失。
- [完整工作台回归](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-rotation-focus/workspaces/run.log)单独串行运行 `node scripts/test-space-workspaces.mjs`，退出 0，22 组 PASS。包括原轮换重试、桌面和手机、HD、终端网格与只读镜像。[前后摘要](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-rotation-focus/workspaces/check.txt)记录了入口脚本及两份应用源码保持一致。
- `npm run check:rules`、`tsc --noEmit`、[独立输出目录的前端构建](../../dist-mobile/reviews/ui-audit-2026-12-26/implementation-rotation-focus/build/run.log)均退出 0。Vite 提示 lucide-react 的 `use client` 指令被忽略，以及部分分块超过 500 kB。
