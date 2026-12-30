# Happiest / 宣传页

开发者工具与科研工作台。主要操作是从 GitHub Releases 选择安装包。

## 设计方向

按官方 design-taste-frontend 的三档版本（Leonxlnx/taste-skill@3206dd4）和 Anthropic frontend-design 设计。VARIANCE 8，MOTION 4，DENSITY 4。主色为石墨 #101113、雾白 #f6f6f4、中灰 #b8babf、天蓝 #7aa7ff，浅色主题用深蓝 #1d4ed8。Space Grotesk 标题、DM Sans 正文，中文跟随系统字体。沿用产品图标和真实 UI 的原色。

    [品牌   Tied  Room  空间  插件  安装  更新   语言  主题  下载]
    [左对齐标题与下载   |   工作区截图 + Agent 标签 + 滚动的交接/决策卡片]
    [01 Tied 四步说明   |   三台机器、中枢与收件箱的连线动画]
    [收件箱 → 审批 → 手动回车]
    [02 Room：终端旁的 Room 截图 + 手机角图   |   说明与四个要点]
    [03 总览与负责人会议：说明与四个要点   |   组织架构 + 会议面板截图]
    [04 可操作的 Happiest 工作台，终端向右渐隐到说明文字]
    [05 插件卡片 3×2（含 Very Happy）+ 通栏的欢迎 build in]
    [手机与本地优先]
    [安装说明           |   版本记录]

首屏让不同 Agent 轮流提交任务：对应标签高亮，卡片依次显示待你审核、已批准、已发送，背景是 Happiest 新建会话页的流动云层：clouds.js 由 build-demo.mjs 从 src/clouds.ts 打包，WebGL2 不可用时保留同款渐变底色。三个重点功能各配一段动画。Tied 用 SVG 表现任务从 MacBook 经中枢和收件箱，跨机器到 gpu-01，结果再回流到 MacBook 和论文组，左侧步骤同步高亮。空间一节嵌入真实的 Happiest 工作台（iframe 加载 demo/），载入 Payments、研究、论文、官网四个演示空间。区块在屏幕上时，它在会话列表上发送和触控板相同的横向滚轮事件，自动依次滑到最后一个空间再滑回，并显示两个手指圆点；访客只观看，不能操作。右侧终端用遮罩渐隐，过渡到说明文字。插件卡片逐个开启并播放小演示，Agentic Overleaf 与 Dia、Todos、实验、Very Happy 并列，最后一张卡片欢迎贡献新插件，六张卡在宽屏排成 3×2、窄屏 2×3。宽屏和手机各用一套 Tied 布局。

脚本动画比初版快 1.5 倍，只在区块进入视口且页面可见时运行。工作台在接近视口时才加载，跟随页面的深浅主题。系统开启减少动态效果时显示静态的完成状态。

## 线上地址

- English: https://happiest-two.vercel.app/
- 简体中文: https://happiest-two.vercel.app/zh.html

托管在 Vercel 项目 happiest，从仓库根目录发布，只发布宣传页。根目录的 `vercel.json` 配置如下：

- `framework: null`
- `installCommand` 为空，不安装依赖
- `buildCommand` 用 Vercel 地址运行 `SITE_URL=https://happiest-two.vercel.app/ node site/build.mjs`，因为它要读取根目录的 RELEASES.md
- `outputDirectory: site`

Vercel 构建时会设置 `VERCEL=1`。这时构建命令会从产物里删掉 `capture/`、`.vercel/`、`build*.mjs`、README 和两个 ignore 文件。本地直接运行构建不会删除任何文件。Vercel 文档没有写明 `.vercelignore` 是否作用于 Git 触发的部署，所以产物不能依赖它。根目录的 `.vercelignore` 只影响 CLI 上传：只上传 `vercel.json`、`RELEASES.md` 和 `site/`，且不含 `site/capture`。根目录的 Vite 应用不再发布到这个项目。

发布方式有两种，都需要用户确认后再做：

```sh
# 1. 推送到 main，由 Vercel 的 Git 集成按 vercel.json 构建
# 2. 在仓库根目录用 CLI 发布（根目录需先 vercel link 到 happiest 项目）
npx vercel@latest deploy --prod
```

不要再进入 `site/` 目录发布。那样拿不到 RELEASES.md 和根目录的 vercel.json。

本地模拟 Vercel 时，不要在仓库里直接设置 `VERCEL=1` 运行，因为它会删除 site/ 下的源文件。正确做法是先把 `git ls-files -co --exclude-standard` 列出的文件复制到临时目录，在那里按上面的构建命令构建，再对 `site/` 起静态服务，确认 `/`、`/zh.html`、`/demo/` 和 `/assets/*` 都返回 200，且 `/capture/` 返回 404。2026-12-28 已按这个流程验证。

## 构建和预览

在仓库根目录运行，无需安装网站依赖。已用 Node 23.11.0 验证。

```sh
node --test site/build.test.mjs
node site/build.mjs
python3 -m http.server 8080 --bind 127.0.0.1 --directory site
```

打开 http://127.0.0.1:8080/ 或 http://127.0.0.1:8080/zh.html 。GitHub Pages 可直接使用 index.html、zh.html、style.css、main.js 和 assets/ 作为产物。页面资源路径均相对。分享图和 canonical 默认使用 https://xiaohao-liu.github.io/Happiest/ ，自定义站点可在构建时设置以斜杠结尾的 SITE_URL。Vercel 的配置见上文的根目录 vercel.json。

编辑 build.mjs 中的双语模板。每次更新 RELEASES.md 后重新构建，生成最新三条记录的版本、日期和首条要点的第一句。摘要保留发布记录原文，按内容标注 `lang`（含汉字为 zh-CN，否则 en）；只有摘要语言与页面不同时才加一句来源说明。格式不符会停止构建。下载统一指向 GitHub Releases，无 API 请求。未发现仓库级许可证，页脚据此标注。Tied 的凭据说明仅适用于任务交接，Android 直连 SSH 可另存本地凭据。

素材来自 public/happiest.svg、public/agents/ 和真实应用的截图。产品图由 `node site/capture/shots.mjs` 用无头 Chrome 载入 capture/spaces-fixture.js 的虚构数据截取（工作区、Room、手机 Room、总览负责人会议、手机会话列表），中英文 × 深浅色各一张，cwebp q60 转成 WebP，宽图另出 1080 像素版本。页面按主题只显示（也只下载）对应的一张。点击可直接打开大图。Tied 和插件的演示由 build.mjs 生成 HTML 和 SVG。工作台和 clouds.js 用 `node site/capture/build-demo.mjs` 生成。demo/ 的做法：esbuild 打包 src/main.tsx（Mermaid、PDF.js、KaTeX 替换为空模块，约 2.3 MB，gzip 后约 720 KB），载入 capture/spaces-fixture.js 的演示空间、会话和终端输出，并补上 macOS 窗口按钮。应用代码改动后重新运行它。capture/ 不随 Vercel 发布。分享图由 `node site/capture/share.mjs` 用 Room 截图合成 1200×630 的 JPEG，需先运行 shots.mjs。两套字体从 Fontsource 获取，授权文件在 assets/。主题偏好保存在本地，交接演示仅修改当前页面内容，刷新即清空。

## 2026-12-14 验收

- taste-skill 自查通过。桌面采用非对称布局，手机单列，未用固定屏高。以留白划分章节，仅为交接操作和辅助功能分组使用面板。无框架状态、订阅或持续动画。入场动画仅改变位移和透明度，支持减少动态效果。静态内容没有等待接口的加载或错误状态，任务为空禁用批准。
- 无头 Chrome 在 1440、820、390 像素宽截取中英文、深浅两套主题的整页图。另测 320、768、950、1024 宽度，无横向溢出。已验证编辑、批准后等待回车、拒绝、重置、下载 URL。npm run check:rules 和构建回归测试通过。
- 本地 HTTP 默认移动模拟，Lighthouse 12.8.2，无头 Chrome。线上性能会受托管缓存和网络影响。复测可对两个 HTML 分别执行 `npx lighthouse@12.8.2 http://127.0.0.1:8080/index.html --chrome-flags="--headless --disable-gpu"`。

| 页面 | 性能 | 无障碍 | 最佳实践 | SEO |
| --- | ---: | ---: | ---: | ---: |
| index.html | 99 | 100 | 100 | 100 |
| zh.html | 99 | 100 | 100 | 100 |

## 2026-12-28 验收（T-25）

- 按 promo-content-plan 新增 Room 与“总览与负责人会议”两节，首屏换为交接、决策卡、会议派任务和 Room 结果四张卡片（沿用原三态样式），插件新增 Very Happy，更新手机与本地优先文案。
- 截图全部来自无头 Chrome 与虚构种子数据，未打开可见窗口。site/assets 相对 HEAD 增加约 1.40 MB（预算 1.5 MB）。
- 1440、820、390 像素宽的中英文、深浅主题整页截图无横向溢出、无脚本错误，页面只显示与主题一致的产品图。build.test 与 check:rules 通过。
- Lighthouse 12.8.2（`--headless --disable-gpu`，本地 HTTP，移动模拟）：两页均为 99/100/100/100，同条件下 HEAD 版本性能 98。分数受本机负载影响：一次 `--headless=new` 运行出现约 7 秒无法归因的主线程任务，性能只有 55；复测为 99（HEAD 同次为 72）。
