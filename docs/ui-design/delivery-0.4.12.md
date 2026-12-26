# 0.4.12 · 统一 UI 与悬浮面板底色交付

2026-12-27。A-6 已验收统一设计规范与代表稿；[0.4.10](delivery-0.4.10.md) 完成公共组件和 Room 整改，[0.4.11](delivery-0.4.11.md) 补齐成员创建与初始任务恢复。本批完成用户 T-22：终端和悬浮工作面板应使用中性黑白底色。

## 规范与结果

现有 React/CSS 主题继续作为技术路线。[统一主规范](unified-spec.md)、[交互契约](interaction-contract.md)、[82 项页面追踪](page-traceability.md) 和 [代表稿](catalogue.html) 记录共用控件、状态、布局、明暗、手机/HD 与验收边界。主规范 §12 明确侧栏与工作面板的底色关系。

此次确认工作区、标题和右栏直接引用侧栏背景变量，Room 和 Overleaf 文件树也有同样继承。四份 CSS 将工作面板改用中性画布与对话框底色：深色主体 `#1A1A1A`、浅色主体 `#FAFAFA`。Space 侧栏、外框间隙与强调色保持原设置。独立终端明暗仍使用原调色板；手机 WebGL 正文也保留原调色板。

- [实施、取色与复跑](floating-panel-surface-0.4.12.md)：原检查修前 40 项失败、修后 50 项通过，扩展矩阵 74/74；12 色 × 双主题 × 同/异终端明暗，涵盖分屏、详情、Room、Overleaf、网页、专注、全屏、手机与 HD。
- [独立审查](floating-panel-surface-review-0.4.12.md)：独立截图与真实前端复跑，检查最终像素及叠底，不只读取 CSS 变量。
- 完整工作台复跑通过 22 组，输出 106 张截图。首轮在只读终端镜像尺寸断言超时，源码未变的完整复跑通过；[首轮日志](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/workspaces/run.log) 与 [复跑日志](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/workspaces-repeat/run.log) 均保留。
- 实施侧另对完整 PNG 六个位置取色，48 组修复后组合通过。产品改动仅四份 CSS，没有修改终端连接、输入、拟合或滚动逻辑。

## 实际界面

修复前，红 Space 的侧栏和工作区共用背景：

![修复前：工作区受侧栏颜色影响](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/red/surface-dark-red.png)

修复后，侧栏保留红色，终端、标题和详情使用中性深色：

![修复后：中性工作面板](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/matrix/surface-dark-red.png)

浅色界面可以独立使用深色终端：

![浅色 Space 与独立深色终端](../../dist-mobile/reviews/ui-audit-2026-12-26/floating-panel-surface-0.4.12/matrix/surface-light-teal-opposite.png)

## 安装与核验

- [Mac 安装包](../../dist-mobile/releases/0.4.12/Happiest-macOS.zip)
- [Android ARM64 APK](../../dist-mobile/releases/0.4.12/Happiest-Android-arm64.apk)
- [校验和](../../dist-mobile/releases/0.4.12/SHA256SUMS) · [源码摘要](../../dist-mobile/releases/0.4.12/SOURCE-SHA256)

Mac ad-hoc app 与解压 ZIP 验证通过，个人签名副本独立保存在仓库外且验证通过。Android 为 0.4.12 / 4012，包名 `dev.happiest.prototype`，v2 升级签名 SHA-256 仍为 `4954f0d0c6ac38e815c89f7a60ad7d85038604fdacb6cbdf593d128e5092474b`。五处版本一致；打包前后应用源码摘要均为 `07eb696fc36c2b6724b53aec0982fcc9731cc154d556e31bee43b66a760abd71`。规则、TypeScript 和双端前端构建通过。[打包日志](../../dist-mobile/reviews/floating-panel-surface-0.4.12/packaging/) 保留平台核验。Android 原有 rust-objcopy/libLLVM 警告使库保持未剥离，构建和签名核验成功。

原生窗口合成、真实 Android 键盘和系统输入法仍保留设备实测边界，所有界面验证均在隔离后台环境进行。

房间决策卡 A-10 已授权 Git Sync 将本批追加到 [PR #34](https://github.com/Xiaohao-Liu/Happiest/pull/34)，仍待用户审阅合并；具体提交与远端结果见 [pr-result-0.4.12.md](pr-result-0.4.12.md)。
