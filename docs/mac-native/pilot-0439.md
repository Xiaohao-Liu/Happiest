# 0.4.39 · 未激活的展开 Tied 组

2026-12-28 · T-34 · [上阶段隔离验证](expanded-scroll-a24.md)

## 试用

Mac「设置 → 通用 → 外观」打开「原生会话列表（试用）」，默认关闭。在有滚动条的列表中展开 Tied 组，当前终端先保留在组外。

1. 上下滚动，观察连线、成员、角色和状态点。点组信息行折叠，点链接图标打开 Tied 设置。
2. Room 打开房间面板，旁边的看板图标打开组摘要。成员行右端仍是该成员的操作菜单。
3. 点击成员激活组，滚动位置交给原列表，显示主线和活动栏。再选组外会话，布局稳定后可恢复原生滚动。

## 实现边界

AppKit 根据成员行实际中心绘制分支。组内连续成员数、按钮与图标边界、设置交点和 Room 与看板间隔必须通过 Rust 校验。DOM 保留原操作，事件仅在当前投影有效，组按钮核对受控区域，成员核对会话键。每次激活都会使旧通道失效，防止旧行号落到另一个成员。

存在激活的展开组、远程主机标记、无法完整投影的行或不支持的交互时，原列表继续滚动。折叠组沿用 0.4.38。Android 不启用 AppKit。未做实窗触控板惯性或 VoiceOver 验证。

## 验证

- [修复前失败](../../dist-mobile/reviews/native-0439/red.log) · [工作台专项](../../dist-mobile/reviews/native-0439/web3.log)。60 条会话，双人组点击主笔后停在 24 点。向旧通道发送滚至 210 点并选审校的事件，位置和成员不变。独立测试打开 Room、设置、看板及收起组。三人组无角色成员可选。
- [AppKit 离屏测试](../../dist-mobile/reviews/native-0439/native2.log)。双人组 8 个命中点，三人组 10 个，错误成员数或重叠按钮拒绝挂载。透明图层截图：[浅色](../../dist-mobile/reviews/native-0439/expanded-light.png) · [深色](../../dist-mobile/reviews/native-0439/expanded-dark.png) · [三人](../../dist-mobile/reviews/native-0439/expanded-three.png)。
- [完整工作台日志](../../dist-mobile/reviews/native-0439/integration.log) · [Rust 单测](../../dist-mobile/reviews/native-0439/rust.log) · [签名与包校验](../../dist-mobile/reviews/native-0439/package.log)。

```sh
export D="$PWD/dist-mobile/reviews/native-0439"
mkdir -p "$D"
HAPPIEST_TEST_ARTIFACTS="$D" node scripts/test-space-workspaces.mjs --scroll-pilot
SIDEBAR_REPLAY="$PWD/dist-mobile/reviews/native-a12/light.json" SIDEBAR_PILOT="$D" sh scripts/test-mac-sidebar.sh
```
