# UI 统一技术方向候选

状态：A-3 已由用户选择 **A：沿用当前主题与 React/CSS，完善公共组件和全页面规范**（2026-12-26）。以下 B/C 仅保留为决策背景，不再是实施候选。没有安装新依赖或改动应用。

## 已核对的现状

当前 `package.json` 为 React 19、Vite、原生 CSS、Lucide、xterm、CodeMirror 与 PDF.js；没有 Tailwind、Radix 或 Base UI。`src/style.css` 已有浅/深色语义 token、共享按钮、焦点环和控件尺寸；`SelectField`、`Dialog`、`SettingSection` 等已有公共入口。`DESIGN.md` 已约束终端优先布局、系统字体、浅/深色、自定义 Space、手机/HD 和手动填入语义。

默认 token 的二十组不透明文字组合计算达到 4.5:1，见 `token-contrast-baseline.md`；这不能证明所有局部透明度、Space 色或控件边界通过。已有三套真实组件/完整 App fixture 通过，并生成可复核截图，见 `baseline-review.md`。

## 三个可选择的方向

| 方向 | 可见结果与交付 | 收益 | 迁移成本/风险 |
| --- | --- | --- | --- |
| A 现有体系收敛（建议） | 形成一份主规范、组件目录、全页状态表与代表设计；实施时把各页局部规则映射到已有语义 token 和公共控件，保留当前工作台结构 | 最容易逐页对照、保留 Space/终端状态、自定义主题与手机行为；无需新增运行依赖 | 必须把交互和状态规范真正落进公共入口，不能只做 CSS 末尾覆盖；仍需要逐页验收 |
| B 现有主题 + 无样式交互基础库 | 同一份视觉规范；在 Dialog、Popover、Select/Menu 等焦点复杂的控件试点无样式基础库，逐项验证再替换 | 可能减少各自维护的键盘/焦点逻辑 | 新依赖、portal/原生 dialog/WebView 层级迁移；必须验证隔离窗口与原生焦点。没有实测前不承诺更可靠 |
| C 整体组件框架迁移 | 同一产品目标下重建公共样式与组件层，所有页面分批迁入所选框架 | 未来可统一组件生态 | CSS reset、字体/密度、Space 色、原生 WebView、复杂编辑器、触控及状态回归范围最大；需先给代表原型和兼容性结果，不能直接全量替换 |

A 不是“只写文档”的同义词，B/C 也不是“更完整”的同义词。三者的全页面覆盖和验收要求相同。当前房间目标首先要求完整 UI 设计与规范；若还需将全部设计落到已打包应用，须在决策记录中明确实施交付范围并按 AGENTS.md 分批构建。

## 参考如何使用

[Orca 仓库](https://github.com/stablyai/orca)用于研究多 Agent 工作区的信息组织和终端/预览关系。[Paperclip 仓库](https://github.com/paperclipai/paperclip)用于研究目标、任务、组织、审批和预算的清晰层级；二者都不等于可直接安装到 Happiest 的整套 UI 框架。

已查看的一手依赖清单：[Orca package.json](https://github.com/stablyai/orca/blob/main/package.json) 和 [Paperclip ui/package.json](https://github.com/paperclipai/paperclip/blob/master/ui/package.json)（2026-12-26 动态分支页面，后续实施需固定 revision）。Paperclip 清单包含 Base UI、Radix、Tailwind、React 等，说明其组件体系是组合，并不证明 Happiest 应复刻它的依赖。不要把依赖存在当作所有页面遵循同一规范的证据。

## 选择后的共同验收

- 每个页面/状态有来源与负责组件，未截图或未交互的行明确标为待核验。
- 代表页面中英、浅深、窄栏、手机和 HD 对照，保留已有草稿和 Space 内容。
- 手动 CLI 投递、审批和设计笔记结果须遵守正向确认；不能被视觉改造合并成一个成功 toast。
- 应用改动均运行相关检查、`npm run check:rules`，不增加例外基线；按下个 patch 统一版本并构建、签名验证 Mac 和 Android。

## 执行顺序决定

A-4 用户已选择先规范设计，最后统一修复验证。已发现 IME、焦点、Room高度、菜单锚点等问题先统一登记；当前阶段不做单点应用修改或打包。
