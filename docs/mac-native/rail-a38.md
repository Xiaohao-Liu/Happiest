# A-38 · 只处理窄栏纵向滚动的离屏试验

0.4.45 · T-47 · 测试代码，未接入应用。

## 结果与复现

```sh
export HAPPIEST_TEST_ARTIFACTS="$PWD/dist-mobile/reviews/rail-a38"
node scripts/test-space-workspaces.mjs --webkit-offset --rail-probe --wheel-trial
```

- 对照加 `--direct-wheel`。本机离屏环境直接调用 scrollWheel 后立即读取，32 px 事件前后均为 480 px，原先等待浮卡关闭的断言超时。见 first.log、direct.log。没有证据表明前台窗口也会如此。
- 测试通过 Swift 在进程内构造精确滚轮 NSEvent，按批次用 Rust 创建 HappiestListScroll，留在 WebKit 命中树外。Rust 根据事件增量更新 NSClipView 并回传绝对位置。测试桥按序号和空间代次回写 DOM。两种主题各 13 个事件，完整轨迹见 rail-light.json、rail-dark.json。
- 每个主题 7 个纵向事件。480 → 512 → 480，连续 8、10、14 px 后为 512，回滚至 480 后打开悬浮卡片，再滚动 32 px，卡片关闭。Command 和模拟区域外事件均放行。4 个横向事件各带 3 px 纵向分量，纵向位置不变，转交空间预览，恢复位置为 0、480、240、480 px。
- 手动重放相同序号、前一次回调和切换前的延迟回调，检查测试桥拒收。WebKit 普通会话拖拽键、点击选中、折叠组右键卡片、展开和收起、两主题共 218 个中心命中点继续检查。

## 接入边界

测试没有向系统投递事件，没有真实鼠标拖放。区域命中由夹具指定，横滑阶段由夹具发送，水平增量来自 NSEvent。测试桥的延迟不能代表 Tauri。当前 src-tauri/src/trackpad.rs 中窗口监听器仍会把原始事件传给 WebKit。因此仅在该监听器额外滚动一次有重复滚动风险。试验只证明单路处理的位移与页面交互可兼容，未证明生产事件链只消费一次。

建议先在隐藏窗口补测监听器分流，按手势锁定归属，覆盖方向改变、惯性、边界、多窗口和卡片覆盖。必须仅在可用视口内且已接管纵向事件时阻止默认处理。保留键盘与辅助功能路径，未接管时交给 WebKit。
