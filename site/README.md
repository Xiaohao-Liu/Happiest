# Happiest / GitHub Pages

开发者工具与科研工作台。主要操作是从 GitHub Releases 选择安装包。

## 设计方向

按官方 design-taste-frontend 的三档版本（Leonxlnx/taste-skill@3206dd4）和 Anthropic frontend-design 设计。VARIANCE 8，MOTION 4，DENSITY 4。主色为石墨 #101113、雾白 #f6f6f4、中灰 #b8babf、琥珀 #ffbd76，浅色主题用深铜 #884207。Space Grotesk 标题、DM Sans 正文，中文跟随系统字体。沿用产品图标和真实 UI 的原色。

    [品牌   功能  交接  安装  更新       语言  主题  下载]
    [左对齐标题与下载   |   工作区截图 + 收件箱]
    [角色与路径         |   Tied 设置]
    [收件箱 → 审批 → 手动回车]
    [在线编辑器与 PDF 跨栏]
    [插件与空间         |   手机与本地会话]
    [安装说明           |   版本记录]

居中标语配孤立截图看不出终端在等谁。改用左文右图，细线汇聚到实际会话，叠放同一任务的审批窗口。交接段落让读者自己决定流程何时前进。手机单列，主要操作优先。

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

素材来自 public/happiest.svg、public/agents/ 和 README 演示数据的原始截图。产品图已转成 WebP，工作区和论文编辑器另有 1080 像素宽版本。点击可直接打开大图。分享图来自 docs/images/readme-hero-*.png。两套字体从 Fontsource 获取，授权文件在 assets/。主题偏好保存在本地，交接演示仅修改当前页面内容，刷新即清空。

## 2026-12-14 验收

- taste-skill 自查通过。桌面采用非对称布局，手机单列，未用固定屏高。以留白划分章节，仅为交接操作和辅助功能分组使用面板。无框架状态、订阅或持续动画。入场动画仅改变位移和透明度，支持减少动态效果。静态内容没有等待接口的加载或错误状态，任务为空禁用批准。
- 无头 Chrome 在 1440、820、390 像素宽截取中英文、深浅两套主题的整页图。另测 320、768、950、1024 宽度，无横向溢出。已验证编辑、批准后等待回车、拒绝、重置、下载 URL。npm run check:rules 和构建回归测试通过。
- 本地 HTTP 默认移动模拟，Lighthouse 12.8.2，无头 Chrome。线上性能会受托管缓存和网络影响。复测可对两个 HTML 分别执行 `npx lighthouse@12.8.2 http://127.0.0.1:8080/index.html --chrome-flags="--headless --disable-gpu"`。

| 页面 | 性能 | 无障碍 | 最佳实践 | SEO |
| --- | ---: | ---: | ---: | ---: |
| index.html | 99 | 100 | 100 | 100 |
| zh.html | 99 | 100 | 100 | 100 |
