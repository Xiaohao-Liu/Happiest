# 0.4.42 · Tied 活动栏原地刷新

2026-12-28 · T-37 · [协作标记](pilot-0441.md)

## 试用

在 Mac 设置 → 通用 → 外观开启「原生会话列表（试用）」，打开长列表中的 Tied 成员。将鼠标停在第二行，观察时间、摘要或数量变化时的提示和滚动位置。点击仍打开该成员详情。主线入口与成员活动栏各自更新。未启用试用时、Android 上以及键盘焦点位于列表内时均沿用原交互。

## 处理规则

- 同一轮 DOM 变化按目标行合并。只读取相关按钮的新文字与布局；隐藏在非激活组内的计时变化不单独调用原生命令。
- 原生层验证投影编号、行号唯一性、成员与组的不同用途、活动栏外框、文字边界和总量。先校验整批，然后在已有控件上更新文字、状态和相应区域的提示。
- 内容内部允许改变宽度，例如状态标签变短后摘要占用余下空间。按钮移动、成员更换、折叠或整列高度变化时，继续完整测量。局部更新被拒绝时也走完整流程。

## 验证

[修复前复现](../../dist-mobile/reviews/native-0442/red.log) · [工作台专项](../../dist-mobile/reviews/native-0442/web3.log) · [AppKit 回放](../../dist-mobile/reviews/native-0442/native2.log) · [工作台全量](../../dist-mobile/reviews/native-0442/integration.log)

在 60 条会话的隔离工作台中，用 DOM 变化模拟同一次摘要、时长、计数更新。旧版替换通信通道，新版只发送一条局部更新。记录的紧凑 JSON 字节数如下，不含协议封装，不代表整机性能或帧率。

| 主题 | 完整列表 | 单行更新 |
| --- | ---: | ---: |
| 浅色 | 39,820 | 631 |
| 深色 | 40,233 | 636 |

离屏回放核对同一 NSScrollView、原文字控件、24 点偏移、悬停提示、按压状态。过期投影、重复行号、错误行位置和越界文字均拒绝。工作台检查隐藏时钟、同批更新主线与成员、弹层回焦和成员切换。未覆盖实体触控板、VoiceOver 和实窗帧率。

```sh
export D="$PWD/dist-mobile/reviews/native-0442"
mkdir -p "$D"
HAPPIEST_TEST_ARTIFACTS="$D" node scripts/test-space-workspaces.mjs --scroll-pilot
SIDEBAR_REPLAY="$PWD/dist-mobile/reviews/native-a12/light.json" SIDEBAR_PILOT="$D" sh scripts/test-mac-sidebar.sh
wc -c "$D"/{active,strip}-{light,dark}.json
```
