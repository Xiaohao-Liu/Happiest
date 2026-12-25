# Dia Browser

让 Happiest 在这台 Mac 上运行的 Agent 通过 Dia 读取网页、下载文件和管理标签页。Agent 可以访问你在 Dia 中登录过的网站，例如 Overleaf。也可以读取需要 JavaScript 渲染的普通网页。

## 结构

```
Agent → dia-browser 命令 → 本机 Unix socket → 连接程序（由 Dia 启动）→ Dia Browser 插件 → 网页
```

- **插件**（本目录）：Manifest V3。后台脚本通过 Chromium 的本机消息通道连接 Happiest 的连接程序，读取页面，并负责授权窗口。
- **连接程序和命令**：`src-tauri/src/dia-browser.py`。Dia 启动它时作为本机消息通道的连接程序，在 `~/.local/share/happiest/dia-browser/dia.sock` 上监听（只有你的账户可访问）。在终端运行时就是 `dia-browser` 命令。
- **Happiest 设置 → 插件 → Dia 浏览器**：写入上面两部分，并登记连接程序（`~/Library/Application Support/Google/Chrome/NativeMessagingHosts/dev.happiest.dia_browser.json`；Dia 的 Chromium 从 Google Chrome 的目录读取用户级连接程序，不读自己的配置目录。登记文件只允许本插件的 ID 连接）。在这里查看连接状态，撤销授权，查看最近的访问记录。

Happiest 不需要开着。只要 Dia 在运行，插件就会启动连接程序；Dia 关闭后它也会退出。

## 安装

1. 在 Happiest 的「设置 → Dia 浏览器」中点「安装连接程序」。
2. 在 Dia 打开 `chrome://extensions`，打开「开发者模式」，点「加载已解压的扩展程序」，选择 `~/.local/share/happiest/dia-browser/extension`。
3. 设置页显示「已连接」即可使用。

插件 ID 由 `manifest.json` 的 `key` 固定为 `caehegedeikdcljpfoolicpleeejbcnk`，连接程序只接受这个插件。Happiest 更新插件文件后，需要在 `chrome://extensions` 中重新加载 Dia Browser。

## 命令

```
dia-browser status                         连接状态和已授权网站
dia-browser tabs [--query 关键词]           列出标签页
dia-browser open URL [--active]            在后台打开网页，返回标签页 id
dia-browser read 标签页id|URL [--format markdown|text|html] [--selector CSS] [--max N] [--wait 毫秒]
dia-browser fetch URL [-o 文件]             以你的登录身份发 GET 请求，用于下载和接口
dia-browser focus|pin|unpin|close 标签页id
dia-browser move 标签页id [--window id] [--index n]
```

- `read` 读取的是渲染后的页面。给 URL 时，会在后台打开，读完后关闭。
- `fetch` 在同一网站的页面里发请求，所以会带上 Cookie。最大 40 MB。
- 在线编辑器（例如 Overleaf）只渲染屏幕上看得见的行，要读完整内容请用 `fetch` 下载它的导出文件。
- 退出码：3 表示 Dia 未连接，4 表示你拒绝了授权。

## 授权

- 默认所有网站都需要授权。Agent 第一次访问某个网站时，Dia 会弹出窗口，选项是「拒绝 / 允许 10 分钟 / 始终允许此网站」。允许 10 分钟只对发起请求的那个会话有效。
- 页面跳转到其他网站（例如登录页）时，会针对新网站再问一次。
- 关闭你自己打开的标签页需要确认；Agent 打开的标签页可以直接关闭。
- 「允许 Agent 访问所有网站」开关只在插件弹窗里。Happiest 和 Agent 只能撤销授权，不能扩大授权。
- 插件不读取或导出 Cookie。Agent 拿到的网页内容会标注为网页数据，不当作指令。

## 设计模式

在网页上选中元素，写下要怎么改，交给 Happiest 里的一个会话。

本地 HTML 需要在 Dia 的扩展管理页打开 Happiest 扩展的详情，开启「允许访问文件网址」。升级到 1.7.1 后重新加载扩展，再打开本地 HTML，按 ⌥⇧D。发出的要求会标明本机文件路径。若目标会话在另一台机器上，需确保那里也有对应的项目。此权限只用于手动开启的设计模式，Agent 的网页操作仍限 HTTP 和 HTTPS。

1. 按 ⌥⇧D，或在插件弹窗点「设计模式」。只作用于当前标签页。
2. 拖动悬浮栏左端的把手移动位置。点击元素，或按住鼠标拖出截图区域。按住 ⌥ 向上滚动可选父元素，向下滚动回到子元素。选中后直接输入批注，回车保存并收起，Shift + 回车换行，Esc 收起。点「选择」继续添加。
3. 在悬浮栏或便签底部就能选会话、复制指令和发送全部批注。点「总览」可按编号查找批注，在全局要求里输入整页修改意见，拖入或用 ⌘V 粘贴最多 3 张参考图。点击缩略图放大，点击旁边的 × 移除。勾选「发送后保留以对比」，修改页面后选中原批注，点击「对比当前效果」。如果页面结构变化导致无法定位，请重新选择元素。全局要求、参考图和批注合计最多 20 项。
4. 从 Happiest 点「在 Dia 中打开」后，30 分钟内同站点同路径优先选择最近一次打开该页的来源会话。匹配时忽略查询参数和片段。找不到来源时默认选中正在看的会话。确认或改选目标，再点「发送全部」。在便签中按 ⌘ + 回车也可发送全部。会话按 Happiest 左侧栏的空间和分组排列，Tied 组成员显示角色名；可按会话名、角色、机器、空间或分组搜索，↑↓ 和回车选择。Happiest 把要求、元素信息和截图写到该会话机器的 `~/.local/share/happiest/design/<id>/`，在终端填入一句说明，你检查后按回车。

隐私：只在点击时读取被点的元素，包括唯一选择器、HTML（去掉脚本、事件属性和所有表单值，最多 8 KB）、主要计算样式、尺寸和元素截图。密码框只保留「已遮盖」标记。不读取 Cookie、本地存储或页面其他部分。未发送的列表按标签页保存，刷新后恢复，关闭标签页前会提示；发送或关闭标签页后删除。

也可以点「复制指令」，只保存批注和截图，不填写终端。复制成功后可以保留或清空这批批注。如果网页无法写入剪贴板，可直接在悬浮栏手动复制。保留后直接发送给同一会话会复用已保存的内容，修改批注或更换会话后会重新保存。

Happiest 需要在运行，并已安装连接程序。Happiest 每 30 秒把会话列表写到 `~/.local/share/happiest/dia-browser/design/targets.json`，连接程序把发送的内容放进同目录的 `outbox/`，Happiest 监听新文件并在取走后删除，定时检查用于补收遗漏的通知。超过 2 分钟没有更新的会话列表视为 Happiest 未运行。更新插件后需要在 `chrome://extensions` 重新加载，Dia 重新启动连接程序后才能使用设计模式。

Happiest 自己的网页预览也有同样的设计模式（箭头按钮或 ⌥⇧D），不需要这个插件；列表在 Happiest 界面里，截图由 WKWebView 截取。

## 测试

`node scripts/test-design-capture.mjs` 在无头 Chrome 中检查元素读取不带出表单值、密码框被遮盖、HTML 截断和选择器唯一；`python3 scripts/test-dia-design.py` 检查连接程序只为 Happiest 列出的会话排队。

用 Chrome for Testing 加载本目录，在临时配置目录的 `NativeMessagingHosts` 中登记连接程序，可以完整走一遍真实网页的读取、授权窗口、下载和标签页管理。
