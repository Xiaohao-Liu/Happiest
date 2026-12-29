# 0.4.41 · 协作标记

2026-12-28 · T-36 · [上一版激活组](pilot-0440.md)

## 试用

Mac「设置 → 通用 → 外观」打开「原生会话列表（试用）」，在长列表中查看有远程主机的 Tied 组。

- 展开和折叠时都显示远程主机可用数。比如两台中一台连接需要处理，显示琥珀色 1。悬停查看逐台状态，点击仍按组行的规则折叠或展开。
- 成员有未读活动时，标题旁保留剪贴板标记。折叠后显示汇总标记。查看成员仍调用原有已读逻辑。
- 激活组的「待你决定」状态、时长与问题沿用看板数据。英文窄栏可能只容纳状态和计数，此时悬停读取问题。点击活动栏打开成员详情。

## 回归

[旧版失败](../../dist-mobile/reviews/native-0441/red.log) · [工作台专项](../../dist-mobile/reviews/native-0441/web4.log) · [AppKit 离屏](../../dist-mobile/reviews/native-0441/native3.log) · [完整工作台](../../dist-mobile/reviews/native-0441/integration.log)

60 条会话的模拟工作台，英文浅色及中文深色各检查未激活组、激活组和折叠组。异常与正常主机分别显示 1 和 2，颜色不同。切换到未读成员后标记清除，滚动位置仍为 24 点。AppKit 核对悬停与点击目标、问题提示以及拒绝越界图标。验证的是稳定布局，标记引起重排时仍会重建投影。实体触控板与 VoiceOver 尚未验证。

透明图层截图：[浅色活动栏](../../dist-mobile/reviews/native-0441/decision-light.png) · [深色活动栏](../../dist-mobile/reviews/native-0441/decision-dark.png) · [折叠组](../../dist-mobile/reviews/native-0441/host-fold-dark.png)

```sh
export D="$PWD/dist-mobile/reviews/native-0441"
mkdir -p "$D"
HAPPIEST_TEST_ARTIFACTS="$D" node scripts/test-space-workspaces.mjs --scroll-pilot
SIDEBAR_REPLAY="$PWD/dist-mobile/reviews/native-a12/light.json" SIDEBAR_PILOT="$D" sh scripts/test-mac-sidebar.sh
```
