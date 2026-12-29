# A-49 · 0.4.50 多窗口与布局交叉验证

结论：未发现两个窗口间的滚动干扰。发现同一窗口从窄栏恢复宽栏时回到列表顶部，关闭原生试用仍可复现。建议先保持首个可见会话的相对位置，再推进标题栏。

## 布局跳动

两个窗口各用一个长列表。分隔条按方向键收窄，窄栏滚到 510 px，再按一次向右键。下表记录每个状态的首个可见会话键末四位，包含部分可见行。

| 试用 | 窗口 | 窄栏 97 px | 首次恢复普通行 127 px | 继续拉宽至 271 px |
|---|---|---|---|---|
| 关 | 两个 | 510 / 0018 | 0 / 0001 | 0 / 0001 |
| 开 | 两个 | 510 / 0018 | 0 / 0001 | 0 / 0001 |

四次都在行布局切换时归零，此时原生滚动通道尚未重新登记。宽度和行高变化后总内容仍高 2413 px，可继续滚动。反方向从宽栏 370 到窄栏 360，首行 0014 变成 0013。这里确认了触发条件，尚未定位导致归零的具体 DOM 更新。src/retained-space.tsx 的 useRetainedSpaceScroll 主要恢复空间切换的像素位置，宽窄布局间行高不同，建议按可见行稳定键及相对偏移恢复，折叠或筛选后回退到相邻可见行。避免干扰主动选择、切换空间或旧滚动回调。

## 双窗隔离

同一进程的两个隐藏 NSWindow 各运行一个 WKWebView，加载同一 Rust 动态库。交替运行 27 步，逐次比对另一窗口的滚动位置、宽度、原生列表数量、窗格选择和连接 ID，27 次一致。覆盖单双窗格、宽窄栏、悬浮与重新固定。窄栏与悬浮栏实际命中 WKWebView，模拟点击分别选中 0013 和 0022。旧通道回放未改变位置及选中，终端区域未被侧栏滚动接管。

单独运行原生窗口路由用例，52 项通过，14 项放行。负对照故意全部放行，检出 38 项失败。多窗口同步 6 组与规则检查通过。应用源码摘要与 0.4.50 一致。

## 复现与证据

```sh
export HAPPIEST_TEST_ARTIFACTS="$PWD/dist-mobile/reviews/paired-a49"
mkdir -p "$HAPPIEST_TEST_ARTIFACTS"
node scripts/test-space-workspaces.mjs --webkit-offset --paired-layout
node scripts/test-space-workspaces.mjs --webkit-offset --paired-layout --layout-control
node scripts/test-space-workspaces.mjs --webkit-offset --paired-layout --layout-roundtrip
node scripts/test-multi-window-sync.mjs
npm run check:rules
```

paired.json 为交替操作和对端检查。control.json 与 roundtrip.json 分别记录关闭和开启试用时各步尺寸、偏移和可见行。两项只采集现状，退出 0 不代表位置保持。window.log 和 leak.log 按 [0.4.46](pilot-0446.md) 的双窗口脚本生成。

测试桥使用合成事件、独立非持久化网站存储和模拟终端。未验证真实前台焦点、同一存储下的 Tauri 广播时序、物理触控板或 SSH。未修改应用或打包。
