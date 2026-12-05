# Happiest 性能优化方案

> 2026-12-03 · 目标：不影响交互顺畅度的前提下，降低空闲时的 CPU、内存和发热。

## 现状（诊断数据）

在调试版（`src-tauri/target/debug`）上测得，主窗口打开、无人操作时：

| 指标 | 数值 |
|---|---|
| `tauri://localhost` 的 WebKit WebContent 进程 CPU | 40~84%，持续 |
| 同一进程内存 | 1.2GB → 1.7GB，22 小时内持续上涨 |
| WindowServer CPU | ~45%（被页面绘制和 WebGL 带高） |
| Happiest 拉起的残留 `claude` / `codex` 进程 | 52 个，约 3.6GB，部分已挂 1~5 天 |

用 `sample` 抓 WebContent 5 秒的调用栈：

- 主线程约 40% 时间在忙，**几乎不是 JavaScript**。
- 绝大部分时间在 `RemoteLayerTreeDrawingArea::updateRendering` → `Page::updateRendering` → 布局 / 绘制 / 合成，由定时器驱动，**每一帧都在执行**。
- 热点函数：`RenderFlexibleBox::paintChildren`、`RenderLayer::paintLayer`、`hitTestLayer`、`computeCompositingRequirements`、`layoutOutOfFlowBox`（绝对定位元素）、`ResizeObserver::gatherObservations`、`KeyframeEffect`（CSS 动画）。
- 布局是从 `RenderView` 开始，经过多层 `simplifiedLayout` 一路往下递归的。说明一个很小的定位元素在动，也会让它所有的祖先跟着重新排版。

结论：**页面上无限循环的动画，加上缺少布局和绘制隔离，导致空闲时每帧都在重新布局和重绘整页。** 具体是哪几个动画，还需要按第 0 步验证。

## 可能的来源

| 来源 | 位置 | 问题 |
|---|---|---|
| 运行中会话的状态点脉冲 | `src/style.css:780`，`.session-status.running::after` | 每个运行中的会话一个；绝对定位的伪元素，无限循环 |
| 等待中会话的闪烁 | `src/style.css:793`，`.session-status.waiting` | 每个等待中的会话一个，无限循环 |
| 侧栏的旋转图标和滚动文字 | `src/style.css:332-338`，在 `src/sidebar-activity.tsx` 渲染 | 只要有会话在运行就一直动；滚动文字还挂着 ResizeObserver |
| 工作区指示器的旋转 | `src/style.css:243`，`.space-indicator svg` | 旋转的是 SVG 本身，WebKit 不一定交给 GPU |
| 关联图的连线流动 | `src/style.css:1572`，`.tied-graph-edge-line` | 动画 `stroke-dashoffset`，**只能靠 CPU 每帧重绘** |
| 云朵背景 | `src/clouds.ts`，WebGL 着色器 + `requestAnimationFrame` | 页面隐藏时会停，但只要可见就每帧渲染，加重 GPU 和 WindowServer |
| 多个独立的轮询定时器 | `main.tsx` 4 处（8 秒），`session-polling.ts`（5 秒），`port-forwards.tsx`（2.5 秒），`lan-sync.tsx`（8 秒），`nearby-macs.ts`（12 秒） | 每次轮询都可能让 3600 行的 `main.tsx` 整棵组件树重新渲染 |

另外，Rust 端的 `on_window_event`（`src-tauri/src/lib.rs:856`）只处理了 `Destroyed` 和 `DragDrop`。前端也没有根据窗口焦点、最小化、遮挡来降低开销。

## 第 0 步：先量，不改代码

1. **区分 CSS 动画占多少。** 打开「系统设置 → 辅助功能 → 显示 → 减弱动态效果」。上表大部分动画都包在 `prefers-reduced-motion: no-preference` 里，打开后 CPU 降掉的部分就是它们造成的。
2. **找出具体元素。** 在 Happiest 里右键「检查元素」打开 Web Inspector：
   - 在 Timelines 里录 10 秒，看 Layout & Rendering 的频率和耗时；
   - 打开 Paint Flashing 和 Layers，看哪些区域在持续重绘；
   - 隔几个小时各拍一次 JavaScript 堆快照，对比内存是怎么涨的。
3. **记录基线。** 在三种状态下各跑 60 秒，记下 WebContent 和 WindowServer 的 CPU，以及 WebContent 的内存：
   - 窗口在前台、不操作；
   - 窗口在后台（切到别的应用）；
   - 窗口最小化。

   命令：`top -l 30 -s 2 -stats pid,command,cpu,mem`

## 第一层：不影响交互，收益最大

### 1. 窗口不活跃时暂停所有动画
- 新增一个统一的页面活跃状态，比如 `src/activity-state.ts`，综合以下信号：
  - `getCurrentWindow().onFocusChanged`
  - `document.visibilityState`
  - 窗口是否最小化或隐藏（如果需要，可以在 Rust 端补一个 macOS 的窗口遮挡事件）
- 不活跃时，给根节点加 `data-idle`：
  ```css
  [data-idle] *, [data-idle] *::before, [data-idle] *::after { animation-play-state: paused !important; }
  ```
- `clouds.ts` 也接入这个状态：不活跃时渲染一帧静态画面，然后停止 `requestAnimationFrame`。
- **对体验的影响**：状态点的颜色还在，运行、等待、结束一眼还能分清，只是不动。切回窗口的瞬间恢复动画，操作时感觉不到区别。

### 2. 把动画的影响范围限制在局部
- 侧栏、会话列表、终端区域这些大块加 `contain: layout style`，阻断从根节点一路往下的重新排版。
- 会话行加 `contain: layout`。脉冲用 `transform` 放大，不受这个影响，不会被裁掉。
- 长列表（会话列表、`running-sessions-list`）加 `content-visibility: auto` 和 `contain-intrinsic-size`，屏幕外的行不参与布局和绘制。
- **对体验的影响**：没有视觉变化。

### 3. 把只能靠 CPU 重绘的动画改成能交给 GPU 的
- `.tied-graph-edge-line`：平时显示静态虚线，只在选中或悬停时流动；或者改成对遮罩层做 `transform` 平移。
- `.space-indicator svg` 和 `.running-sessions-spinner`：旋转放到外层的 HTML `span` 上，加 `will-change: transform`。
- `.session-status.running::after`：保持只动画 `transform` 和 `opacity`，加 `will-change: transform, opacity`，确认它在单独的合成层上。
- **对体验的影响**：看起来基本一样。

### 4. 减少同时在动的元素
- 列表里每一行的状态点改成静态。只保留当前选中会话的状态点，以及侧栏顶部的汇总图标做动画。
- **对体验的影响**：「哪些在运行」的信息还在，页面更安静。

## 第二层：轮询和重复渲染

### 5. 合并成一个轮询调度器
- 所有 `setInterval` 改成通过同一个调度器注册，频率随活跃状态调整：

  | 状态 | 频率 |
  |---|---|
  | 前台 | 维持现在 |
  | 后台 | 降到原来的 1/4 ~ 1/6（例如 5 秒 → 30 秒） |
  | 不可见 | 只保留必要的轮询 |

- 窗口重新可见或获得焦点时立刻刷新一次，保证你切回来时数据不是旧的。

### 6. 数据没变就不重新渲染
- 轮询结果先和上一次比较（版本号或哈希），没变就不调用 `setState`。
- 会话行、工作区项这类组件用 `React.memo`；把 `main.tsx` 里高频变化的状态拆到子组件里，缩小每次重新渲染的范围。
- 进一步：Rust 端在会话状态变化时主动 `app.emit` 推送给前端，逐步替换轮询。

## 第三层：内存和残留进程

### 7. 内存持续上涨（先量再改）
- 用第 0 步的两份堆快照对比，确认是什么在涨。常见的原因和改法：
  - **每个会话都留着一个 xterm 终端**（带 `addon-webgl` 和很长的滚动缓冲）：不活跃的终端用 `addon-serialize` 存成快照后 `dispose()`，切回来时再恢复。同一时间只让一个终端用 WebGL。
  - **滚动缓冲太长**：设置合理的 `scrollback` 上限。
  - **Markdown 反复重新渲染**：用 `useMemo` 或 `React.memo` 缓存。

### 8. 回收残留的会话进程
- Rust 端记录每个会话启动的子进程 ID。在以下时机清理：
  - 会话结束时；
  - 应用退出时（`RunEvent::Exit`）；
  - 应用启动时：清掉上次遗留的 `/tmp/happiest-codex.*` socket 和对应进程。
- 超过一定时间无人连接的 app-server，自动回收。

## 实施顺序和验收

| 阶段 | 内容 | 验收 |
|---|---|---|
| 1 | 第 0 步 | 有基线数据，确认主要来源 |
| 2 | 第 1~4 条 | 前台空闲 WebContent < 5% CPU；后台 ≈ 0 |
| 3 | 第 5~6 条 | 轮询期间没有成片重绘（Paint Flashing 确认） |
| 4 | 第 7~8 条 | 24 小时内内存不再持续上涨；不再有残留的会话进程 |

每个阶段改完，都在第 0 步的三种状态下各跑 60 秒 `top` 做前后对比；同时手动检查终端输入、切换会话、滚动，确认体感上没有退化。
