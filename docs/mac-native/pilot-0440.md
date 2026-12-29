# 0.4.40 · 激活的展开 Tied 组

2026-12-28 · T-35 · [未激活组](pilot-0439.md)

## 试用

Mac「设置 → 通用 → 外观」打开「原生会话列表（试用）」，默认关闭。选择长列表中一个展开组的成员。

- 展开过渡结束后，组背板、成员、连接线、Room、Monitor 图标、主线和活动栏随列表一起滚动。主线存在时点击可打开看板。
- 成员第一行选择终端，右端打开菜单。第二行显示状态、时长、摘要和待做或完成计数，悬停恢复不透明，点击打开成员详情。
- 关闭浮窗后焦点回到触发按钮，键盘仍可继续操作。焦点离开侧栏且布局稳定后恢复原生滚动。

## 交接与限制

AppKit 在成员行之后附加独立文字层，原会话行索引不随主线和信息栏改变。每个信息按钮归属到同一个投影中的组或成员。切换时废弃原通道，不响应旧行号。房间、设置、折叠、菜单仍使用原有处理函数。活动栏未完整显示、带「待你决定」特殊状态点、远程主机标记、超出原生容量或几何校验不通过时，由原列表继续滚动。Android 维持当前实现。

## 验证

- [旧版本断言失败](../../dist-mobile/reviews/native-0440/red.log) · [工作台回归](../../dist-mobile/reviews/native-0440/web3.log)。模拟 IPC，检查展开后重新接管、24 点位置、拒绝旧回调、主线与成员浮窗、焦点归还、切换成员、状态计数和 Monitor 提示。
- [AppKit 回放](../../dist-mobile/reviews/native-0440/native2.log)。双人组深浅色各 10 个命中点，三人组 13 个。重叠布局与缺少活动栏均拒绝挂载。透明绘制层图片需要叠在对应主题背景查看。[浅色](../../dist-mobile/reviews/native-0440/active-light.png) · [深色](../../dist-mobile/reviews/native-0440/active-dark.png) · [三人组](../../dist-mobile/reviews/native-0440/active-three.png)。
- [完整工作台](../../dist-mobile/reviews/native-0440/integration.log) · [Rust](../../dist-mobile/reviews/native-0440/rust.log) · [安装包](../../dist-mobile/reviews/native-0440/package.log)。离屏测试未覆盖实体触控板惯性和 VoiceOver。

```sh
export D="$PWD/dist-mobile/reviews/native-0440"
mkdir -p "$D"
HAPPIEST_TEST_ARTIFACTS="$D" node scripts/test-space-workspaces.mjs --scroll-pilot
SIDEBAR_REPLAY="$PWD/dist-mobile/reviews/native-a12/light.json" SIDEBAR_PILOT="$D" sh scripts/test-mac-sidebar.sh
```
