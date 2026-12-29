# A-33 WebKit 与 AppKit 联合验证

基线 0.4.44。仅修改测试脚本和文档，未改产品与版本。

## 覆盖范围

- 同一离屏窗口加载隔离工作台。两个空间各 60 个会话，含激活、展开未激活、折叠 Tied 组。WKWebView 使用非持久存储，禁止激活和前台显示。
- scripts/test-mac-sidebar.sh 在临时目录编译产品 view.rs、scroll.rs 和测试桥 scripts/joint-sidebar.rs。Swift 持有同一 WKWebView，主线程把真实页面生成的布局传入 Rust 的 mount、remove、suspend、update、markers。通过 NSClipView.scrollToPoint 和 reflectScrolledClipView 产生滚动回调，按投影编号送回原通道。
- 测试用 WKScriptMessageHandlerWithReply 代替 Tauri IPC，回调随测试回复交付。终端是夹具，横滑是注入的手势阶段。后台窗口由脚本驱动计时和结束有限动画。因此本次验证列表状态及交接，不能证明真实触控板、Tauri 排队、帧率或焦点行为。

## 结果

1. 正常切换 6 次，每次实际挂载的列表都有 61 个目标。先滚到中间位置再返回目标位置，以验证真实事件。相同位置重复上报被去重。预览时原生滚动视图为零，松手后恢复一个，两个空间分别保留 120 和 240 px。
2. 快速换向 12 次，预览期间目标终端保持 inert，未追加 attach、detach 或 terminal_resize。共一次完整挂载。暂扣第 9 个投影的 420 px 事件，逐次向旧通道回放，最终第 10 个投影仍保持 240 px。新通道再滚动到 360 px，WebKit 与 AppKit 一致，活动栏局部更新成功，投影号和位置不变。
3. 故意将最后一次旧事件发给新通道，断言如期报错 420 ≠ 240。事件来源必须保持原通道，不能用最新通道代收。
4. 同次运行含预热的 10 次完整挂载均成功。测试库在主线程反序列化快照和布局并挂载的耗时中位数约 34.5 ms，范围 24.9–55.3 ms。来自 debug 构建，测试同时有其他进程运行，不含 WebKit 发送与屏幕合成。建议分开测量数据转换、校验和 AppKit 控件构建再选优化点。

## 复现

```sh
export D="$PWD/dist-mobile/reviews/native-a33"
mkdir -p "$D"
HAPPIEST_TEST_ARTIFACTS="$D" node scripts/test-space-workspaces.mjs --webkit-offset --joint
# 负对照应退出 1，检查 420 !== 240
HAPPIEST_TEST_ARTIFACTS="$D" node scripts/test-space-workspaces.mjs --webkit-offset --joint --misroute
HAPPIEST_TEST_ARTIFACTS="$D" node scripts/test-space-workspaces.mjs --webkit-offset
npm run check:rules
```

同目录 joint.json、misroute.json、misroute.log、webkit.json 和 rules.log 分别保存联合检查、负对照、原有 WebKit 回归与规则检查证据。
