# 0.4.43 空间切换消除重复挂载

## 触发原因

[上轮试验](mixed-scroll-a29.md)发现，混合长列表切换后两次完整挂载间隔约 100 ms。用临时观察器日志复现时，空间列表高度最初为 2487 px。scrollLayout 打开 data-scroll-measure，令屏幕外的占位行也参加布局，高度变为 2505 px。第一次投影已包含这次变化。随后送达的 ResizeObserver 通知又清空投影、等待 100 ms 并重新挂载。对应日志为 trace.json，断言修复前以 2 !== 1 失败，见 red.log。产品中未保留日志埋点。

src/mac-sidebar.ts 只在首次开启完整测量且已得到有效投影时记下内容节点与边界。下一次尺寸通知只有该节点且位置、宽高完全相同才跳过一次。任何清空、拒绝或尺寸通知都消耗这条记录。视口变化、内容尺寸改变、节点替换以及其他刷新仍沿用原处理。没有改动事件通道、终端和动画定时器。

## 回归

在仓库根目录执行以下命令，所有工作台数据来自隔离夹具。

```sh
export D="$PWD/dist-mobile/reviews/native-0443"
mkdir -p "$D"
HAPPIEST_TEST_ARTIFACTS="$D" node scripts/test-space-workspaces.mjs --mixed-probe
SIDEBAR_MIXED="$D" sh scripts/test-mac-sidebar.sh
node scripts/test-mac-sidebar.mjs
HAPPIEST_TEST_ARTIFACTS="$D" node scripts/test-space-workspaces.mjs --scroll-pilot
```

| 原生桥接模拟 | 0.4.42 | 0.4.43 |
| --- | ---: | ---: |
| 12 次普通切换的完整挂载请求 | 24 | 12 |
| 连续 12 次快速换向的完整挂载请求合计 | 2 | 1 |
| 20 次文本更新的完整挂载请求 | 0 | 0 |
| 松手到目标终端激活中位数 | 15.1 ms | 13.9 ms |
| 松手到首次恢复原生滚动中位数 | 229.8 ms | 229.0 ms |

两个空间各 60 个会话。两种前端路径合计 48 次切换，未提前切换终端，无额外连接、断开或终端调整尺寸。人为增加列表高度 100 px 后，重新生成的布局包含增加的高度。原生 AppKit 无窗口回放的完整挂载中位 17.57 ms，局部更新中位 0.197 ms。

原始结果见 dist-mobile/reviews/native-0443/ 下的 dom.json、bridge.json、mixed.json 和 native.log。两轮均为单机采样，耗时小幅波动不能证明提速。已确认减少重复请求。真实 WKWebView 合成、触控板手感和 VoiceOver 仍需单独验证。
