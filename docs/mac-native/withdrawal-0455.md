# 0.4.55 · 撤销 Mac 原生化试用

2026-12-29，T-75，按 A-56 的选择恢复网页工作台。0.4.22 至 0.4.54 的试验说明留作历史。当前交互以 DESIGN.md 为准。

## 移除与保留

| 范围 | 处理 |
| --- | --- |
| 侧栏绘制、菜单与滚动 | 移除原生文字、图标、状态覆盖层、复用池、NSMenu、原生滚动和窄栏事件分流。恢复网页选中态、字重、悬停、折叠和操作菜单。 |
| 标题栏与分隔条 | 移除动态安全区、透明标题按钮和 0.4.54 分隔条。保留系统三色按钮、网页标题栏、原有指针捕获、键盘与双击复位。 |
| 搜索 | 移除 T-74 未接入的原生搜索模块与离屏脚本，原有 ⌘T 网页搜索保留。 |
| 偏好 | 外观设置只读取密度与终端主题。首次写回不保留旧试用字段。旧值为 true 时无原生命令、无投影标记，原有终端主题不丢失。 |
| T-64 | 取色缓存仅供 mac-sidebar-scroll 使用。watchDialogs 的三个使用者是 mac-sidebar、mac-titlebar-toggle 与 mac-divider。它们随投影层移除，网页弹窗机制继续使用。 |
| 空间与性能 | 保留 RetainedSpaceViews、既有终端连接复用、空间预览和 SidebarRows 宽窄栏位置恢复。仅供原生投影接手的重复挂载抑制已随投影删除。 |
| 其他 | 保留 mac_panels、原有触控板与快捷键分发、T-11 Very Happy、T-28 Rooms 窄栏、移动布局和 site/。直接依赖恢复到 NSEvent、block2，删除额外的 objc2-foundation 直接依赖。 |

## 证据

根目录下 dist-mobile/reviews/t75/ 保留日志、轨迹及截图。before.log 在撤销前因旧偏好触发 AppKit 命令失败。legacy.log 在撤销后以默认设置与开启旧试用的设置各测 19 步，覆盖阈值切换、拖动取消、双击、键盘、左右栏及连接保留。旧偏好组另外保留独立亮色终端。divider-reset.png、divider-rail.png、space-preview-pill.png、toolbar-rail-tools.png 可用于外观对照。

完整工作台测试使用隔离数据和无头 Chromium，覆盖空间预览、终端复用、标题栏、窄栏、Room、Very Happy、Tied、手机与 HD。没有在用户桌面打开应用或对真实会话写入。未做真实触控板或手机手动验收。

```sh
export HAPPIEST_TEST_ARTIFACTS="$PWD/dist-mobile/reviews/t75"
node scripts/test-space-workspaces.mjs --divider-probe
node scripts/test-space-workspaces.mjs
node --test scripts/sidebar-activity.test.mjs scripts/session-polling.test.mjs
node scripts/test-space-shortcuts.mjs
node scripts/test-idle-performance.mjs --json "$HAPPIEST_TEST_ARTIFACTS/idle.json"
npm run check:rules
npm run build
(cd src-tauri && cargo test --lib)
```

## 结果

- 旧设置红绿回归、分隔条每组 19 步、完整工作台、活动条与轮询 4 项、空间快捷键、空闲性能 11 个场景、规则检查、前端构建均通过。cargo test --lib 140 通过、37 忽略。
- 检查打包后的 Mac 二进制，未发现试用分隔条、标题按钮、侧栏滚动和会话菜单命令，原有 mac_panel 仍在。Mac 临时签名和解压副本、个人签名版、Android dev.happiest.prototype / 4055 / arm64-v8a / 原证书 v2 签名通过。构建前后源码摘要一致，归档校验通过。详情见 package.log。
