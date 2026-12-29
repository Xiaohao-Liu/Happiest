# 0.4.28 · 原生侧栏合成与空间切换

2026-12-28 · T-14 · macOS 27.3.1 arm64 · A-8 后的验证轮。应用代码和默认关闭的开关保持原样。

**结论**　已验证的交互没有出现重新附着或提前切换。静态合成可保留，暂缓扩大到菜单。下一步建议先测长列表恢复时的实窗开销，再决定是否复用原生行。当前数据不能证明打开原生层会加快切换。

## 合成对照

左为同页撤回原生层后的网页，右为网页底图叠加本次快照经 Rust/AppKit 渲染的透明层。两侧 1280 × 900 pt、2×，按列表区域裁剪。离屏位图从 Generic RGB 转为 sRGB 后合成。网页来自无头 Chromium，静态合成不覆盖 WKWebView 与 AppKit 同帧交接。

|场景|浅色|深色|观察|
|---|---|---|---|
|普通分组|[左网页右合成](../../dist-mobile/reviews/native-a8/light-groups-pair.png)|[左网页右合成](../../dist-mobile/reviews/native-a8/dark-groups-pair.png)|目录省略、计数和选中行可辨，次要文字偏重|
|窄栏|[左网页右合成](../../dist-mobile/reviews/native-a8/light-rail-pair.png)|[左网页右合成](../../dist-mobile/reviews/native-a8/dark-rail-pair.png)|箭头、图标和选中竖条保留|
|Tied 展开|[左网页右合成](../../dist-mobile/reviews/native-a8/light-tied-pair.png)|[左网页右合成](../../dist-mobile/reviews/native-a8/dark-tied-pair.png)|连线与信息栏保留，选中圆角轮廓有细微差异|
|Tied 折叠|[左网页右合成](../../dist-mobile/reviews/native-a8/light-folded-pair.png)|[左网页右合成](../../dist-mobile/reviews/native-a8/dark-folded-pair.png)|角色与机器名仍会省略，短行对字重差异最敏感|
|归档|[左网页右合成](../../dist-mobile/reviews/native-a8/light-archive-pair.png)|[左网页右合成](../../dist-mobile/reviews/native-a8/dark-archive-pair.png)|时间字号可辨，原生字重观感更粗|
|滚动后|[左网页右合成](../../dist-mobile/reviews/native-a8/light-scroll-pair.png)|[左网页右合成](../../dist-mobile/reviews/native-a8/dark-scroll-pair.png)|60 条中本次快照提交 18 行|

12 组的 RGB 通道平均绝对差为 2.37–9.39（满量程 255），均低于只保留底图时的差异。按图标框内相对底图的通道差超过 45 的部分加权，76 个 Agent 图标的中心偏差最大 0.70 pt，脚本门槛 1 pt。另对 162 个文字框逐一检查，底图内部没有高对比的文字残留，合成后均检测到文字像素。把原生层透明度强制置零，首个分组 Prototype 如期报缺失。以上检查可发现缺层或位置漂移，不能证明逐字相同。

## 交互与耗时

工作台使用种子数据、模拟 IPC 回执及手势入口，无头 Chromium 禁用 GPU。关、开、开、关各一轮，每轮 4 次预热后记 30 次已连接空间间往返。手势预览时原终端仍可见，松手后目标均切换，连接集合不变，额外附着和断开均为 0。开启时每轮含预热 34 次非空提交。

|指标（ms，中位数 / p95）|关闭|开启|
|---|---:|---:|
|松手至首个检测到目标工作台的帧回调|13.6 / 17.7|13.5 / 16.5|
|松手至再下一帧回调|16.9 / 24.9|16.7 / 24.9|
|长列表滚动帧回调间隔|8.4 / 9.5|8.3 / 9.3|

每轮对 1641 px 滚动范围往返三次，取 178 个间隔。开启时滚动中没有非空原生提交，停止至网页重新交出文字分别为 112.9、111.1 ms，期间网页继续显示。此值含等待滚动稳定的时间。以上为 JS 观测，实际触控板、真实 IPC 和屏幕呈现延迟尚未测量。

另用 debug Rust 在主线程独立执行清空、JSON 解析、重建、离屏缓存绘制。每场景预热 4 次、测 30 次，PNG 编码不计时。普通分组、窄栏、归档及折叠组总耗时 p95 均低于 6 ms。展开组浅色 9.23 ms、深色 4.37 ms。18 行长列表浅色 12.99 ms、深色 11.22 ms，其中浅色重建 p95 为 5.15 ms，绘制 8.33 ms。离屏缓存分配也计入绘制，不能直接推算掉帧，不能与上表相加。建议在隔离显示环境对照 60/120 Hz、跨屏、连续反向滑动和动静态交接，再决定优化范围。

## 复现

在 macOS Retina 2× 环境运行，计时期间避免并行构建。检查使用隔离浏览器和无窗口 AppKit，未访问个人数据。

```sh
export D="$PWD/dist-mobile/reviews/native-a8"
HAPPIEST_TEST_ARTIFACTS="$D" node scripts/test-space-workspaces.mjs --sidebar-audit
SIDEBAR_AUDIT="$D" sh scripts/test-mac-sidebar.sh
node scripts/report-native-sidebar.mjs "$D" > "$D/summary.txt"
```

[统计](../../dist-mobile/reviews/native-a8/summary.txt) · [浏览器原始记录](../../dist-mobile/reviews/native-a8/browser.json) · [Rust 原始记录](../../dist-mobile/reviews/native-a8/rust.json)。原始 Rust 数组每行依次为重建与绘制毫秒数，统计数组为中位数、p95、最大值。

## 回归记录

规则检查、侧栏投影、空间快捷键、AppKit 及 WKWebView 挂载测试通过。完整工作台首次在 [Android 132 列只读镜像](../../dist-mobile/reviews/native-a8/initial.log) 等待适配时超时，独立执行同一段也曾超时。固定延迟 650 ms 取样 4 轮，400 px 时右边界 375 ≤ 389，357 px 时 326.38 ≤ 346。保留原断言、未更改产品和超时时间，[整套重跑](../../dist-mobile/reviews/native-a8/retry.log) 退出 0。此波动原因未定，未将重跑通过视为已修复。
