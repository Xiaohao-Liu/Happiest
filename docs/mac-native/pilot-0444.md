# 0.4.44 横滑落定后的滚动恢复

## 变化

Mac 原生会话列表试用保留已有横移动画。src/mac-sidebar.ts 跟踪实际选定的空间，预览不改变该记录。只有切换到不同空间后、第一次绘制前，列表本身的 translate 正常结束且手势已退出，才把本次绘制等待缩短到 16 ms。取消后返回同一空间、普通尺寸通知和其他刷新仍使用 100 ms。后续变更可撤销未执行的绘制。

在 src/main.tsx 和 src/desktop.css 中限定 Mac 原生列表试用、非图标窄栏的滚动容器使用 overflow-anchor: none，空间滚动位置仍由已有的 useRetainedSpaceScroll 管理。这样 Tied 信息行重新出现时浏览器不会再次挪动列表。保留组内操作和菜单原有事件通道。

## 回归

```sh
export D="$PWD/dist-mobile/reviews/native-0444"
mkdir -p "$D"
HAPPIEST_TEST_ARTIFACTS="$D" node scripts/test-space-workspaces.mjs --handoff-probe --product
HAPPIEST_TEST_ARTIFACTS="$D" node scripts/test-space-workspaces.mjs --webkit-offset
HAPPIEST_TEST_ARTIFACTS="$D" node scripts/test-space-workspaces.mjs --scroll-pilot
HAPPIEST_TEST_ARTIFACTS="$D/full" node scripts/test-space-workspaces.mjs
```

- Chromium 临时包记录产品实际定时表达式。旧版 before/web.log 的断言为 100 ≠ 16，旧版计时对照在夹具关闭锚定以排除位置干扰。最终 product.json 使用产品自身样式。两空间各 60 会话，12 次普通切换总计 12 次完整挂载，12 次快速换向合计 1 次，取消手势等待 100 ms 且保持 120 px。无额外连接、断开或终端调尺寸调用。
- 12 次普通切换中位数，松手到模拟桥接恢复标记从 229.6 ms 降至 148.8 ms，定时等待从 100.1 ms 降至 16.8 ms。目标终端激活由 15.7 ms 到 19.1 ms，单轮采样不能判断是否稳定变化。这些结果不含真实 IPC、AppKit 绘制和屏幕合成。
- Mac 系统 WKWebView 使用非持久存储、从未显示的窗口和模拟 Tauri。后台窗口会暂停定时器和动画，脚本驱动定时回调并完成有限动画，只检查布局和位置，不用于计时。before/anchor.json 中 3 次从 120 变为 108 px，另 3 次 240 px 保持正确。最终 webkit.json 的 6 次位置均正确，活动组和展开成员仍在投影中，旧通道不能改写位置。实体触控板和前台合成仍待体验。
