# Happiest 0.1.78 性能验证

## 本机基线

更新前在正在运行的 Happiest 上用 `top` 每隔两秒采样。舍弃初始化样本后，五个样本的 WebContent CPU 中位数为 **54.7%**，范围 **18.5–94.7%**，内存约 **1.7–1.8 GB**。WindowServer 是系统级共享进程，同期 CPU 中位数为 **47.1%**。五秒 WebContent 栈采样中，主要热点在 WebKit 的渲染更新、布局、绘制和 ResizeObserver。实际工作区及会话数据未用于测试脚本。见 [系统采样](macos-live-before.txt) 和 [调用栈](macos-webcontent-before.txt)。

## 前后对照

| 场景 | 改前 | 改后 |
|---|---:|---:|
| 同一测试列表的 80 条运行或等待会话，前台连续动画数 | 80 | 1 |
| 同一测试列表模拟失焦，连续运行动画数 | 80 | 0 |
| 欢迎页静置 7.5 秒后，每秒 WebGL 绘制调用 | 122 | 0 |
| 继续移动指针后 0.5 秒内的 WebGL 绘制调用 | 60 | 26 |

Chromium 使用同一份测试数据和当时的两个源码版本。调用次数只描述测试环境中的渲染行为。调度器测试也确认，隐藏时停止轮询，恢复可见时立即刷新一次。见 [结构化结果](fixture-results.json)。

用独立的 WKWebView 做了可见、暂停动效、最小化三段短采样。这个简化页面的持续负载很低，进程在最小化后也可能不再出现在采样中，因此未用其 CPU 数值推断真实工作区的降幅。尚未验证真实工作区的前台 CPU 是否低于 5%，也尚未完成 24 小时内存曲线对比。见 [原生采样](webkit-comparison.txt) 和 [阶段时间](webkit-phases.txt)。

## 回归验证

- Rust 单测 29 项通过。xterm 使用一个实例，终端切换缓存仍有 8 个快照和单快照大小限制。
- 自动化验证覆盖终端输入和会话切换、可滚动列表、网页打开与恢复、文件预览和 Tied 设置。安卓普通和 HD 的文件预览在浏览器设备模拟中通过。
- 进程回收以脚本测试确认。只有脱离父进程、匹配 Happiest 专用 socket、且没有活跃 tmux pane 使用的 Codex app-server 会收到终止信号。该测试使用模拟进程表和信号，未操作工作区中的会话。

## 测量文件

| 文件 | 作用 |
|---|---|
| [performance-fixture.cjs](performance-fixture.cjs) | 对比动画、WebGL 绘制调用和调度器。使用分别监听 1497 和 1498 的前后版本 Vite 服务，参数为改动前的 `src` 目录 |
| [run-webkit-fixture.py](run-webkit-fixture.py) | 编译并运行原生测试壳。参数为前后版本的两份 `style.css` |
| [webkit-fixture.swift](webkit-fixture.swift) | 创建隔离 WKWebView，并记录测试阶段 |
| [macos-live-before.txt](macos-live-before.txt)、[macos-webcontent-before.txt](macos-webcontent-before.txt) | 原版进程的系统与栈采样 |
| [fixture-results.json](fixture-results.json)、[webkit-comparison.txt](webkit-comparison.txt)、[webkit-phases.txt](webkit-phases.txt) | 测试产出的数据 |

应用源码中没有常驻的性能测量代码。
