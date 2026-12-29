# A-45 · 拖放会话到上下窗格

0.4.48 试用开启。建议下一版先修正切换双窗格时的鼠标交接，保留现有 WebKit 拖放和终端逻辑。只改测试及本文档。产品源码摘要与 0.4.48 一致，npm run check:rules 通过。

## 入口问题

离屏窗口先打开固定宽栏、选择一个 Tied 成员，待 AppKit 列表接管后切到上下双窗格。三次独立启动在 600 ms 后都看到会话按钮 draggable=true，但 WebKit 列表不透明度为 0，AppKit 仍有 61 行的可见列表，首个成员行中心命中 HappiestListDocument。首次直接等待释放也超时。此时不能用脚本直接触发 dragstart 来证明用户能起拖。

- src/main.tsx 根据 splitTerminals 设置 draggable。src/mac-sidebar-scroll.ts 已经排除可拖动列表，但 src/mac-sidebar.ts 的属性监听遗漏 draggable，布局尺寸未变时没有及时重新检查。原生文档处理点击，未提供会话拖放。
- 对照组仅在测试打包时把 draggable 加入属性监听。三次启动均直接命中 WKWebView，原生列表数 0，不透明度 1。无需改变窗口尺寸。下一版还需覆盖退出分栏重新挂载、连续切换和首帧时序。

## 拖放路径

现版普通宽栏先人工派发一次 resize 才继续测，窄栏和悬浮侧栏分别通过调整宽度和隐藏再滑出完成交接。候选版三条路径均未注入 resize。所有实际起拖采样均命中 WKWebView。每条路径均执行以下五项，两套数据的结果一致。

| 交互 | 结果 |
|---|---|
| 取消拖放 | 焦点和排布不变，无连接变动 |
| 替换为另一空间的会话键 | 未打开，原窗格保留 |
| 放入下窗格 | 下方聚焦，新增一次 attach，上方草稿和终端节点保留 |
| 放入上窗格 | 上方聚焦，新增一次 attach，下方草稿和终端节点保留 |
| 把上方已打开的会话移到下方 | 上方清空，下方持有该会话，detach 和 attach 各一次 |

每步采样 scrollTop 均为 240。窄栏和悬浮栏拖动时暂停滚动通道，旧回调无效，结束并重新显示后恢复注册。悬浮栏移出并收起后仍可在目标窗格完成模拟投放。单窗格忽略投放。每轮只记录两段预置草稿，无回车或额外输入。

## 复现与边界

```sh
export HAPPIEST_TEST_ARTIFACTS="$PWD/dist-mobile/reviews/drop-a45"
mkdir -p "$HAPPIEST_TEST_ARTIFACTS"
node scripts/test-space-workspaces.mjs --webkit-offset --drop-probe
node scripts/test-space-workspaces.mjs --webkit-offset --drop-probe --drop-candidate
```

两次退出码均为 0。第一条是诊断采样，允许记录遮挡后继续测。第二条强制要求直接释放。证据在上述目录 first.log、probe.log、candidate.log 和 {drop,candidate}-{wide,rail,float}.json。

隐藏 WKWebView 加载工作台，Rust 原生列表实际参与 AppKit hitTest。拖放使用合成 DragEvent 和 DataTransfer，终端为真实 xterm 配合模拟连接和回显。尚未验证系统拖放手势、真实 SSH/tmux 重新附着后被移动会话的输入行，或所有时序下的首帧。
