# 0.4.49 · 双窗格拖放

Mac 原生会话列表试用。开启上下双窗格时，固定宽栏的会话按钮变为可拖动，AppKit 滚动视图应让出鼠标事件。回到单窗格后，列表符合原生滚动条件时按当前位置恢复。

## 修复

src/mac-sidebar.ts 的列表观察器增加 draggable。布局切换时可能只有此属性变化，列表尺寸与内容不变。现有 scrollLayout 检查可拖动行并退出原生滚动。无需模拟窗口变化，不修改会话分配、终端输入、连接缓存或 Android 行为。宽栏双窗格使用 WebKit 滚动，窄栏和悬浮栏沿用原有精确滚动通道。

## 验证

```sh
export HAPPIEST_TEST_ARTIFACTS="$PWD/dist-mobile/reviews/native-0449"
mkdir -p "$HAPPIEST_TEST_ARTIFACTS"
node scripts/test-space-workspaces.mjs --webkit-offset --drop-probe
```

- 本次移除 [A-45](drop-a45.md) 测试里的候选源码注入、人工 resize 和容错路径。直接测试应用源码。0.4.48 的 red.log 退出 1，首行中心命中 HappiestListDocument，原生列表有 61 项。修复后 probe.log 退出 0，三次进入双窗格时均命中 WKWebView，原生滚动视图为零，列表不透明度 1。
- drop-wide.json 记录三次返回单窗格再开启双窗格。原生与 WebKit 均保持 240 px，原终端节点、连接及模拟草稿保留。drop-rail.json 和 drop-float.json 另测窄栏、悬浮栏，拖动时暂停滚动通道，旧回调无效，恢复显示后重新注册。
- 三种侧栏分别验证取消、拒绝另一空间会话、放入下方、放入上方、跨窗格移动当前会话。取消及跨空间未改变连接；放入新会话时另一侧草稿保留。当前会话移至另一个窗格仍有一次 detach 和一次 attach。各轮只有两次预置输入，无回车。
- 离屏 WKWebView 和 Rust AppKit 进行命中测试，拖放为合成事件，xterm 使用测试连接回显。未测实体鼠标或真实 SSH 重连后的草稿。
