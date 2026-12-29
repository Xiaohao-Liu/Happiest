# 0.4.45 每个工作台独立复用原生行和文本控件

沿用「设置 → 通用 → 外观 → 原生会话列表（试用）」。本次未改变默认开关、字体、手势、终端及 Android 界面。

## 生命周期

- 预览时，Rust 从滚动文档取出不可交互的 SidebarText，重置行透明度、绘制数据和待执行的脉冲，脱离视图树后由对应 WKWebView 通过私有 Objective-C 关联键持有。重复挂起不增加保留数量。
- 重新挂载先取走唯一的暂存对象，清空关联。新滚动文档拥有独立的回调和命中状态。布局和快照校验仍生效，完整更新后才加入窗口。短列表按新行数裁剪，文本框逐行更新。无效布局、关闭试用、退回普通投影或销毁 WebView 时不再保留旧平面。
- scripts/reuse-sidebar.py 仅计数并为对照组禁用复用。复用逻辑来自应用源码。历史 A-35 的隐藏视图原型已退出当前测试，数据留在原报告。

## 验证

```sh
export D="$PWD/dist-mobile/reviews/native-0445"
mkdir -p "$D"
HAPPIEST_TEST_ARTIFACTS="$D" node scripts/test-space-workspaces.mjs --scroll-pilot
SIDEBAR_PILOT="$D" sh scripts/test-mac-sidebar.sh
HAPPIEST_TEST_ARTIFACTS="$D" node scripts/test-space-workspaces.mjs --webkit-offset --joint --joint-reuse
HAPPIEST_TEST_ARTIFACTS="$D" node scripts/test-space-workspaces.mjs --webkit-offset --reuse-probe
HAPPIEST_TEST_ARTIFACTS="$D/full" node scripts/test-space-workspaces.mjs
```

- 旧流程先删除再挂起，red-entry.log 中同一工作台的平面、行和文字对象地址断言失败。新流程使用 0.4.43 的原有滚动夹具及本版重新生成的夹具复跑 AppKit 检查，两个独立 WKWebView 同时持有不同控件，三轮挂起、重新挂载与清理后各自对象身份及偏移正确。清理、拒绝布局和 WebView 销毁后，对象弱引用失效。见 pool.log 和 pool-final.log。
- 系统 WebKit 联合验证为 6 次常规、12 次快速换向。两空间恢复到 120 和 240 px，快速切换只有最后一次挂载且未新建行，旧事件不生效。新通道滚动至 360 px 后活动栏局部更新保留投影。见 joint-reuse.json。
- 这些测试在离屏窗口或无窗口视图上执行，使用测试桥与模拟终端，不能推算实际前台帧率、Tauri IPC 排队或进程内存占用。

完整工作台首次在 Android 模拟镜像的 mirrorFits 检查超时（first-full.log）。未改代码，打包结束后串行重跑全套退出码 0（full.log、retry/android-mirror-fit.png）。首次超时原因未确定。

## 同批次对照

192 次稳态样本，每格 32 次。下表为挂起与重新挂载两个主线程调用耗时之和的中位数，单位 ms。包括测试桥结构转换，不包含两次调用之间的动画或等待。见 summary.json、reuse.json。

| 空间会话数 | 强制重建 | 产品复用 | 变化 |
|---|---:|---:|---:|
| 20 ↔ 20 | 11.24 | 8.51 | −24% |
| 60 ↔ 60 | 26.25 | 19.21 | −27% |
| 60 ↔ 20 | 20.36 | 19.53 | −4% |

60 会话的 32 次稳态挂载累计新建行从 2048 降至 0，文本框从 4368 降至 16。长短交替时，缩短会移除多余控件，下次增长时需补齐，因此耗时改善较小。对照全新控件逐项核对文本、字号、颜色、对齐、坐标、选中、图标及活动状态，拒绝无效布局后不残留滚动层或暂存对象。显式清理后跟踪的弱引用存活数为零。
