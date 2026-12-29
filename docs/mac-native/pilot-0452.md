# 0.4.52 · 侧栏滚动与静止统一常规字重

Mac 会话列表在 WebKit 和 AppKit 之间切换。0.4.51 修复了撤下原生层时的短暂叠字，但绘制文字时仍存在两条加粗路径。选中标题在 Rust 中固定使用半粗体，其余文字按 CSS 字重映射为 Medium、Demi 或 Bold。用户反馈松手后突然变粗，故这次直接去掉列表字重分级。

- src-tauri/src/mac_sidebar/view.rs 每次创建或复用 NSTextField 时设置同字号的 systemFontOfSize，移除按选中状态和网页权重加粗的分支。
- src/desktop.css 在 Mac 会话列表内将会话标题、角色、标签、分组、归档和窄栏文字设为 400。选中态保留底色、标记和窄栏指示。未改变空间名称、终端字体或 Android 样式。
- scripts/joint-sidebar.rs 在测试桥中递归检查未隐藏的原生文字控件，对每个 NSFont 与同字号常规系统字体进行比较。scripts/paired-layout.mjs 分别记录滚轮、横滑、恢复、宽窄栏变化和试用关闭时的字体。

## 证据

目录 dist-mobile/reviews/native-0452。0.4.51 的 red/roundtrip.json 中，横滑返回时一个窗口的 10 个原生文字控件中 8 个非常规，包含 Medium、Demi。新版 roundtrip.json 两窗滚轮恢复后分别有 136 个原生文字控件，全部为常规。横滑返回时两个窗口各采到 9 个，全部常规。control.json 和 roundtrip.json 的网页采样字重均为 400。宽窄列表首行保持，重复属性写入和延迟撤下回归仍通过。

```sh
export HAPPIEST_TEST_ARTIFACTS="$PWD/dist-mobile/reviews/native-0452"
mkdir -p "$HAPPIEST_TEST_ARTIFACTS"
node scripts/test-space-workspaces.mjs --webkit-offset --paired-layout --layout-roundtrip
node scripts/test-space-workspaces.mjs --webkit-offset --paired-layout --layout-control
```

原生控件数为视图树中采样的数量，包含滚动范围外已创建的控件。仅检查声明字重、字体对象与视图状态。未在前台逐帧比对字体抗锯齿、中文回退字形或真实屏幕合成效果。
