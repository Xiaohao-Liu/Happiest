# Room 长交付物与任务消息宽度 · 0.4.13

2026-12-27，T-26，负责人 Audit2。用户截图中的任务交付路径和完成消息超出 Room 右缘。此处只处理布局；交付物打开与数据完整性见 [功能实施](room-artifacts-0.4.13.md)。

## 根因与修复

任务线程、消息列表和滚动容器均使用 CSS Grid，但隐式列的最小尺寸取自内容。单行交付路径、不可断开的验收文本和完成消息共同让整个线程按内容宽度展开。仅在路径上设置 `max-width:100%` 无法约束父网格，最终把页眉、消息与输入区一起撑开。

`src/tied-room.css` 将滚动容器、线程和消息列设为 `minmax(0,1fr)`，显式允许子项收缩。验收区与消息正文允许长词换行；系统消息的圆角适配多行文本，页眉在窄宽度下可换行。路径容器和现有文本展示保留约束，新交付物组件采用自己的样式。修复未修改状态、发送、终端或任务数据。

## 真实组件红绿

新增回归入口：

```sh
HAPPIEST_TEST_ARTIFACTS=dist-mobile/reviews/room-artifacts-0.4.13/width-green \
  node scripts/test-tied-room-ui.mjs --width-only
```

种子数据在挂载前包含长交付路径、长验收文本和长完成消息；运行真实 RoomPanel，通过任务列表进入详情。检查滚动容器、线程、验收、交付物、系统消息与输入区的实际边界与 scrollWidth。未向 DOM 注入样式，也未替换布局组件。

- [修复前](../../dist-mobile/reviews/room-artifacts-0.4.13/width-red/run.log)：首个桌面案例失败；426.19 px 的滚动区内，线程宽 4993.88 px，横向溢出 4592 px。
- [修复后](../../dist-mobile/reviews/room-artifacts-0.4.13/width-green/run.log)：8 组通过。桌面 1280×900、HD 760×900、手机 390×844、短屏 360×480，各含中文深色与英文浅色。测量结果逐组保存在截图同目录 JSON；允许 1 px 舍入误差，线程与消息均留在面板内。
- `npm run check:rules` 通过。交付物功能集成后还需重新运行本入口和原有 Room 流程，最终结果在功能报告及独立审查记录。

![修复后长路径仍在面板内](../../dist-mobile/reviews/room-artifacts-0.4.13/width-final/room-long-path-desktop-zh-dark.png)

![修复后完成消息换行](../../dist-mobile/reviews/room-artifacts-0.4.13/width-final/room-long-message-desktop-zh-dark.png)

![短屏内的完成消息](../../dist-mobile/reviews/room-artifacts-0.4.13/width-final/room-long-message-short-en-light.png)

本回归为后台 Chromium 的组件交互与像素边界检查，未验证原生系统输入法或设备软键盘。


## 功能集成后回归

真实 PDF worker 已接入原组件测试，不使用假导出。随后执行 `--width`（包含长内容与原 Room 流程），[最终日志](../../dist-mobile/reviews/room-artifacts-0.4.13/width-final/run.log) 退出码 0：

- 16 组长内容检查：四种视口 × 中文/英文 × 深/浅全部配对。每组 JSON 的面板横向溢出为 0，测量子项都在右界以内。
- 原有中文深色、英文浅色和手机 Room 流程通过，涵盖决策、任务输入、成员跳转、图表、开房表单与快捷键。
- 原有 A→B→A 的开闭意图、同一输入 DOM 与草稿、tab、组独立宽度、显式关闭、重叠成员与新轮次隔离通过。

组合首跑中，新增宽度段保留了手机 UA，误把后续桌面用例识别为手机，导致测试读取了不存在的桌面组属性。已在原流程前复原 Mac UA；该修正只在测试脚本，不改产品断言或行为。

最终截图：[桌面交付物](../../dist-mobile/reviews/room-artifacts-0.4.13/width-final/room-long-path-desktop-zh-dark.png) · [手机状态消息](../../dist-mobile/reviews/room-artifacts-0.4.13/width-final/room-long-message-phone-en-light.png) · [中文浅色](../../dist-mobile/reviews/room-artifacts-0.4.13/width-final/room-long-path-desktop-zh-light.png) · [英文深色](../../dist-mobile/reviews/room-artifacts-0.4.13/width-final/room-long-path-desktop-en-dark.png)。
