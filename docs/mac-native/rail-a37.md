# A-37 · 自适应窄侧栏的滚动交接

0.4.45 · T-46 · 仅离屏验证。结论是几何映射可用，现有宽栏事件处理不能直接套用。

## 结果

- 系统 WebKit 在 1280 × 900 隐藏窗口加载真实工作台组件，每个空间 60 个模拟会话。用键盘缩小侧栏，分别采集浅色、深色各 8 组布局。每次按 DOM 按钮矩形创建隔离的 Rust HappiestListScroll 与 NSView 命中区，滚动原生裁切视图后将实际偏移写回 DOM。用 AppKit hitTest 和 WebKit elementFromPoint 独立比较可见按钮中心。
- 两个主题各 109 个采样点全部一致，包含普通会话、折叠 Tied 组、设置与收起按钮。列表底部均为 2529 px。将 WebKit 探针向下错开 54 px，每组都能检测到错位。采样包含重复位置，未覆盖所有边缘像素。
- 在 480 px 位置，悬浮卡片左缘距会话右缘 8 px，顶部偏差 0.16 px。再滚动 32 px 未固定卡片关闭。右键打开折叠组卡片、关闭、展开和收起、普通会话点击选中、dragstart 写入对应会话键均通过。
- 每个主题模拟横滑四次，目标位置依次为 0、480、240、480 px。使用应用窗口事件入口。窄栏阶段原生列表挂载次数始终为 0，符合当前产品行为。
- npm run check:rules 通过。应用源码摘要与 0.4.45 一致，未打包。

## 下一步

src/main.tsx 的窄栏有独立折叠和设置按钮。src/mac-sidebar-scroll.ts 排除了窄栏及可拖拽元素。当前宽栏的原生视图接管鼠标，无法直接沿用 DOM 的拖拽和悬浮事件。建议在隔离窗口试验只转发纵向滚轮到 AppKit，保留 WebKit 命中与横滑接收，检查同步延迟、重复滚动、旧事件及弹卡时的退出。若同一事件触发两次或位置过期，应保持原有滚动。

本轮验证两个独立视图的坐标和交互基线。原生测试文档仅有命中区，未覆盖实际叠层合成、真实滚轮惯性、拖放落点、硬件触控板及帧率。

## 复现

```sh
export HAPPIEST_TEST_ARTIFACTS="$PWD/dist-mobile/reviews/rail-a37"
node scripts/test-space-workspaces.mjs --webkit-offset --rail-probe
```

证据为该目录的 rail-light.json、rail-dark.json 和 probe.log。
