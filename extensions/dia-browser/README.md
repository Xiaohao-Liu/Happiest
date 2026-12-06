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

## 测试

用 Chrome for Testing 加载本目录，在临时配置目录的 `NativeMessagingHosts` 中登记连接程序，可以完整走一遍真实网页的读取、授权窗口、下载和标签页管理。
