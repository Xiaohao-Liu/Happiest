# 0.4.34 · 普通会话状态原地刷新

2026-12-28 · T-24 · [试用开关和适用列表](pilot-0433.md)

## 体验检查

在 Mac 的「设置 → 通用 → 外观」中启用「原生会话列表（试用）」。选一个有滚动范围的普通列表，滚动到中段。让会话在运行、后台和待确认之间变化。核对滚动是否继续、悬停提示是否更新、点开的是不是指针下的会话。横滑预览其他空间后取消，核对位置和原有右键操作。

## 行为边界

- 仅处理状态点或等待图标的属性与节点变化。按行去重，对照原来的会话标识、按钮引用与位置。保留原列表的事件通道，更新内容只含所属列表的编号、行号、图标和提示。原生端不重新设置滚动位置。
- Rust 在工作台自己的 WKWebView 下核对列表编号、行号、重复项和图形边界。整批通过后才重绘对应行。若鼠标已经停在该行，同步更新提示；鼠标按下目标仍由原文档管理。
- 选中行变化、重排、主题、标签、未读标记和布局变化等仍可触发完整重建。遇到拒绝或异常时沿用原有回退。分组、Tied、归档、窄栏和 Android 范围未变。

## 隔离验证

- [接入前失败](../../dist-mobile/reviews/native-0434/red.log) · [工作台专项](../../dist-mobile/reviews/native-0434/web2.log)。60 行列表连续四次切换状态，每次只发送一行，保留同一通道及 375 点位置。覆盖等待图标替换、会话键变化、拒绝后重建、旧回调失效及横滑取消。
- [无窗口 AppKit](../../dist-mobile/reviews/native-0434/native2.log)。在产品 WKWebView 子视图上验证 NSScrollView 对象、滚动位置、悬停、按下目标、提示和回调。错误编号、越界行或重复行均整批拒绝。回放 13,230 个命中点并核对状态图形。[绘制样本](../../dist-mobile/reviews/native-0434/mounted.png)
- 通道测试采用模拟 IPC，原生测试使用离屏对象和模拟按下状态。没有实测物理触控板惯性、实际鼠标按压时序或 VoiceOver。未根据离屏测试推算帧率。

```sh
export D="$PWD/dist-mobile/reviews/native-0434"
mkdir -p "$D"
HAPPIEST_TEST_ARTIFACTS="$D" node scripts/test-space-workspaces.mjs --scroll-pilot
SIDEBAR_REPLAY="$PWD/dist-mobile/reviews/native-a12/light.json" SIDEBAR_PILOT="$D" sh scripts/test-mac-sidebar.sh
```
