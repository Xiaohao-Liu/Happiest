# 0.4.46 · 窄侧栏精确纵向滚动

沿用「设置 → 通用 → 外观 → 原生会话列表（试用）」，首次默认关闭。Mac 窗口缩至窄侧栏且会话超出可见范围时生效。安卓、宽栏和终端无交互变更。

## 实现

- src/mac-rail-wheel.ts 等待布局稳定 100 ms 后，按工作台串行登记可见区域、总高度、初始位置及事件通道。新通道拒绝旧空间和旧布局的回调，程序化滚动重新登记。原生行重绘不影响滚轮通道。
- src-tauri/src/mac_sidebar/rail.rs 为当前 NSWindow 保留一个不参与命中的 NSScrollView。src-tauri/src/trackpad.rs 在既有监听器内调用它。未匹配、非精确、起始位置在外或按下修饰键时沿用原处理。纵向手势归属锁定到结束及其惯性，按累计偏移限制边界，绝对位置通过 Tauri Channel 返回。无效布局或通道撤销时释放发送回调，已接管的手势尾部不再移动新列表。
- 未用坐标猜测事件属于哪个窗口。横向输入继续进入既有空间手势路径。会话行仍由 WebKit 接收点击、拖放、焦点与读屏。

## 验证

```sh
set -eu
D="$PWD/dist-mobile/reviews/native-0446"
mkdir -p "$D"
tmp=$(mktemp -d)
SIDEBAR_JOINT_LIB="$tmp/rail.dylib" sh scripts/test-mac-sidebar.sh
swiftc scripts/rail-window-probe.swift -o "$tmp/window"
"$tmp/window" "$tmp/rail.dylib" --product
if "$tmp/window" "$tmp/rail.dylib" --product --leak; then exit 1; fi
HAPPIEST_TEST_ARTIFACTS="$D" node scripts/test-space-workspaces.mjs --webkit-offset --rail-probe --rail-product
```

- window.log 中两个隐藏 NSWindow 调用产品的 install 和 consume，52 个合成事件全部通过，14 个交给原路径。包括方向翻转、惯性、顶底边界、修饰键、尺寸变化、覆盖、取消、重投影及撤销。leak.log 强制全部放行时捕获 38 个错误。
- rail.log 和 rail-light.json、rail-dark.json 使用系统 WKWebView 与真实页面，模拟 Tauri 通道。两个主题各 109 个按钮中心命中一致。检查 128 px 位置回写后通道不重建，程序化滚动后旧回调失效，拖拽与卡片暂停接管，连续四次横滑恢复到 0、480、240、480 px，旧通道不能写入 666 px。
- 真实事件必须来自 AppKit 绑定的窗口。离屏合成事件缺少窗口引用，测试按两个不重叠窗口的坐标注入对应实例。两段测试分别覆盖 Rust 分流与页面，没有测实体触控板、真实多窗口遮挡、Tauri 传输延迟和前台帧率。

完整工作台首次在 Android 只读镜像的 mirrorFits 检查超时（first-full.log）。打包结束后未修改应用，串行重跑全套退出码 0（full.log、retry/android-mirror-fit.png）。0.4.45 也有这一现象，原因尚未确定。

## 试用建议

开启试用并缩窄侧栏，在较长列表快速滚动，到边界后反向。再横滑切换空间并返回，检查位置。滚动后点选、悬停、拖动会话，确认目标不偏移。关闭开关即可恢复原滚动方式。
