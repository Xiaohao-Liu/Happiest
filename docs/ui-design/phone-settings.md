# 手机设置

在工作台或终端点「… → 设置」。目录分为偏好设置、连接与同步、更多。首页直接显示当前主题、终端字号、会话数、机器数、Mac 配对和更新状态。远程工作区隐藏本机的局域网同步入口。

<p>
  <img width="250" alt="手机设置首页按三组列出可用设置和当前状态" src="phone-settings/index-390.png" />
  <img width="250" alt="通用设置里的外观与会话偏好" src="phone-settings/general-390.png" />
  <img width="250" alt="机器选项中的启动重连与通知静音开关" src="phone-settings/machine-options-390.png" />
</p>

输入「圆角」「紧凑」「后台同步」或 `Very Happy` 可以直达对应控件。搜索支持两种界面语言和全角英文。选中搜索结果只定位、短暂标出设置项。使用输入法选词时按回车不会跳页。

- 手机按层进入详情。点左上角返回、按系统返回或 Esc 回到原位置，保留搜索和焦点。再次返回清除搜索。点右上角关闭直接回工作台。
- 窗口宽度达到 840 个 CSS 像素时，左边保留目录，右边显示详情。切换横竖屏保留已选页面。高度很小时，搜索框和关闭按钮共用一行。
- 点机器旁的 ⓘ 查看详情。点「…」核对地址、设置启动重连和通知静音。只有原来有权限的设备会显示重连选项。展开「机器组设置」可以管理成员。
- 在「局域网同步」里编辑 Mac。输入显示名称后按下一步进入地址栏，保存被拒绝时保留草稿。取消配对需要再次确认，返回和「保留配对」都保留连接。

<details>
<summary>查看 HD 双栏布局</summary>

![宽屏左侧显示目录，右侧显示通用设置](phone-settings/index-970.png)

</details>

## 验证记录

2027-01-02 的未打包改动。沿用原来的设置存储、设备权限和终端连接。验证使用合成数据，未连接个人账号、实体手机或实际配对的 Mac。

旧界面在 390 像素宽的手机上需要横向滚动才能找到全部分类。改动期间的回归用例还复现了机器按钮命中区重叠、横屏菜单遮挡、单次点按解绑、从附近设备退出后残留地址和按回车过早提交。各项都加入了入口测试。

在仓库根目录执行以下检查。首个命令从工作台与终端的真实菜单打开设置，覆盖小屏、中英文、深浅主题、HD 缩放、输入法、返回层级、错误重试、触控目标和终端输入隔离。可设置 `HAPPIEST_TEST_BROWSER` 指向 Chromium，设置 `HAPPIEST_TEST_ARTIFACTS` 指定截图目录。

```sh
node scripts/test-space-workspaces.mjs --phone-settings
node scripts/test-space-workspaces.mjs --list-fit
node scripts/test-space-workspaces.mjs --workspace
node scripts/test-space-workspaces.mjs
node scripts/audit-ui-interactions.mjs --shared
node scripts/audit-ui-overflow.mjs --check
npm run build
npm run server:check
node --test scripts/*.test.mjs
```

Android 15 模拟器另用系统 WebView 加载同一份工作台入口与测试数据，检查系统键盘、状态栏、返回、横竖屏和系统字号放大。该验证使用独立测试宿主。发布前仍可在签名应用里复核实体机刘海、手势导航、TalkBack 和实际配对。

布局与交互参考 Android 的[无障碍规范](https://developer.android.com/design/ui/mobile/guides/foundations/accessibility)、[列表与详情布局](https://developer.android.com/develop/ui/compose/layouts/adaptive/list-detail)和[导航原则](https://developer.android.com/guide/navigation/principles)。
