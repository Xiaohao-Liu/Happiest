# 0.4.51 · 宽窄栏定位和刷新字重

Mac 固定侧栏切换宽窄布局时，优先保留首个可见会话、折叠 Tied 组或分类标题的位置。相同会话在不同分组出现时通过所在组容器区分。布局切换前在 React getSnapshotBeforeUpdate 读取可见项及相对偏移，提交后恢复仍存在且可见的第一项。若首项被折叠或筛掉则尝试后续项，全部消失时沿用浏览器位置。处于顶部或切换空间时不干预。该逻辑只在宽窄模式改变时测量列表。

刷新期间的两个问题可以独立复现。原先相同标题的重复属性写入也能引起原生列表撤下重挂。WebKit 在原生层撤下前就重新显示文字，延迟回复时会同时显示两层。现在忽略值未变的属性通知，等撤下操作结束再恢复 WebKit 显示，拒绝时同样恢复。Mac 选中会话标题从 650 调为与 AppKit 半粗体对应的 600，窄栏会话标签同样对齐。普通标题仍为 500。

## 对照记录

两个隐藏 WKWebView、两个 NSWindow，分别运行试用开启与关闭路径。证据目录为 dist-mobile/reviews/native-0451。

| 观察项 | 0.4.50 | 0.4.51 |
|---|---|---|
| 开启试用时相同 title 重写 | 两个窗口均重挂 | 两个窗口均保留原通道 |
| 撤下操作注入 35 ms 延迟 | 两个窗口均出现原生列表可见同时 DOM 显示 | 两个窗口均未检测到重叠 |
| 窄栏滚到 510 后拉宽 | 首行 0018 变 0001，偏移 0 | 首行仍为 0018，试用开启 434，关闭 433 |

原版 red/roundtrip.json，新版 roundtrip.json、control.json。两个方向均断言首行一致。paired.json 记录 27 次窗口隔离对照，drop-*.json 覆盖双窗格滚动、拖放、点击、关闭试用及空间切换。测试检测实际视图和 DOM 状态，不涉及前台逐帧屏幕采集，无法保证所有显示器和系统字体下的像素完全一致。未对同时变更筛选条件和拖动分隔条的组合做独立实测。

```sh
export HAPPIEST_TEST_ARTIFACTS="$PWD/dist-mobile/reviews/native-0451"
mkdir -p "$HAPPIEST_TEST_ARTIFACTS"
node scripts/test-space-workspaces.mjs --webkit-offset --paired-layout --layout-roundtrip
node scripts/test-space-workspaces.mjs --webkit-offset --paired-layout --layout-control
node scripts/test-space-workspaces.mjs --webkit-offset --paired-layout
node scripts/test-space-workspaces.mjs --webkit-offset --drop-probe
```
