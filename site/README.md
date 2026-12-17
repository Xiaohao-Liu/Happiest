# Happiest / GitHub Pages

开发者工具与科研工作台。主要操作是从 GitHub Releases 选择安装包。

## 设计方向

按官方 design-taste-frontend 的三档版本（Leonxlnx/taste-skill@3206dd4）和 Anthropic frontend-design 设计。VARIANCE 8，MOTION 4，DENSITY 4。主色为石墨 #101113、雾白 #f6f6f4、中灰 #b8babf、天蓝 #7aa7ff，浅色主题用深蓝 #1d4ed8。Space Grotesk 标题、DM Sans 正文，中文跟随系统字体。沿用产品图标和真实 UI 的原色。

    [品牌   Tied  空间  插件  安装  更新       语言  主题  下载]
    [左对齐标题与下载   |   工作区截图 + Agent 标签 + 滚动的交接卡片]
    [01 Tied 四步说明   |   三台机器、中枢与收件箱的连线动画]
    [收件箱 → 审批 → 手动回车]
    [02 可操作的 Happiest 工作台，终端向右渐隐到说明文字]
    [03 插件卡片 ×5 + 欢迎 build in]
    [手机与本地优先]
    [安装说明           |   版本记录]

首屏让不同 Agent 轮流提交任务：对应标签高亮，卡片依次显示待你审核、已批准、已发送，背景是 Happiest 新建会话页的流动云层：clouds.js 由 build-demo.mjs 从 src/clouds.ts 打包，WebGL2 不可用时保留同款渐变底色。三个重点功能各配一段动画。Tied 用 SVG 表现任务从 MacBook 经中枢和收件箱，跨机器到 gpu-01，结果再回流到 MacBook 和论文组，左侧步骤同步高亮。空间一节嵌入真实的 Happiest 工作台（iframe 加载 demo/），载入 Payments、研究、论文、官网四个演示空间。区块在屏幕上时，它在会话列表上发送和触控板相同的横向滚轮事件，自动依次滑到最后一个空间再滑回，并显示两个手指圆点；访客只观看，不能操作。右侧终端用遮罩渐隐，过渡到说明文字。插件卡片逐个开启并播放小演示，Agentic Overleaf 与 Dia、Todos、实验、Skills 并列，最后一张卡片欢迎贡献新插件。宽屏和手机各用一套 Tied 布局。

脚本动画比初版快 1.5 倍，只在区块进入视口且页面可见时运行。工作台在接近视口时才加载，跟随页面的深浅主题。系统开启减少动态效果时显示静态的完成状态。

## 线上地址

- English: https://happiest-two.vercel.app/
- 简体中文: https://happiest-two.vercel.app/zh.html

托管在 Vercel 项目 happiest，作为纯静态站点发布，没有构建命令。build.mjs 默认的 SITE_URL 仍是 GitHub Pages 地址，因此更新线上版本时用 Vercel 地址重新构建，再在 site/ 目录发布：

```sh
SITE_URL=https://happiest-two.vercel.app/ node site/build.mjs
cd site && npx vercel@latest deploy --prod
```

## 构建和预览

在仓库根目录运行，无需安装网站依赖。已用 Node 23.11.0 验证。

```sh
node --test site/build.test.mjs
node site/build.mjs
python3 -m http.server 8080 --bind 127.0.0.1 --directory site
```

打开 http://127.0.0.1:8080/ 或 http://127.0.0.1:8080/zh.html 。GitHub Pages 可直接使用 index.html、zh.html、style.css、main.js 和 assets/ 作为产物。页面资源路径均相对。分享图和 canonical 默认使用 https://xiaohao-liu.github.io/Happiest/ ，自定义站点可在构建时设置以斜杠结尾的 SITE_URL。未配置自动部署。

编辑 build.mjs 中的双语模板。每次更新 RELEASES.md 后重新构建，生成最新三条记录的版本、日期和首条要点的第一句，两个页面都保留发布记录的英文原文。格式不符会停止构建。下载统一指向 GitHub Releases，无 API 请求。未发现仓库级许可证，页脚据此标注。Tied 的凭据说明仅适用于任务交接，Android 直连 SSH 可另存本地凭据。

素材来自 public/happiest.svg、public/agents/ 和 README 演示数据的原始截图。产品图已转成 WebP，工作区另有 1080 像素宽版本。点击可直接打开大图。Tied 和插件的演示由 build.mjs 生成 HTML 和 SVG。工作台和 clouds.js 用 `node site/capture/build-demo.mjs` 生成。demo/ 的做法：esbuild 打包 src/main.tsx（Mermaid、PDF.js、KaTeX 替换为空模块，约 2.3 MB，gzip 后约 720 KB），载入 capture/spaces-fixture.js 的演示空间、会话和终端输出，并补上 macOS 窗口按钮。应用代码改动后重新运行它。capture/ 不随 Vercel 发布。分享图来自 docs/images/readme-hero-*.png。两套字体从 Fontsource 获取，授权文件在 assets/。主题偏好保存在本地，交接演示仅修改当前页面内容，刷新即清空。

## 2026-12-14 验收

- taste-skill 自查通过。桌面采用非对称布局，手机单列，未用固定屏高。以留白划分章节，仅为交接操作和辅助功能分组使用面板。无框架状态、订阅或持续动画。入场动画仅改变位移和透明度，支持减少动态效果。静态内容没有等待接口的加载或错误状态，任务为空禁用批准。
- 无头 Chrome 在 1440、820、390 像素宽截取中英文、深浅两套主题的整页图。另测 320、768、950、1024 宽度，无横向溢出。已验证编辑、批准后等待回车、拒绝、重置、下载 URL。npm run check:rules 和构建回归测试通过。
- 本地 HTTP 默认移动模拟，Lighthouse 12.8.2，无头 Chrome。线上性能会受托管缓存和网络影响。复测可对两个 HTML 分别执行 `npx lighthouse@12.8.2 http://127.0.0.1:8080/index.html --chrome-flags="--headless --disable-gpu"`。

| 页面 | 性能 | 无障碍 | 最佳实践 | SEO |
| --- | ---: | ---: | ---: | ---: |
| index.html | 99 | 100 | 100 | 100 |
| zh.html | 99 | 100 | 100 | 100 |
