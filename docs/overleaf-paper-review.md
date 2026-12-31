# 在 Overleaf 的 PDF 上评阅和改稿

适用于开启 Overleaf 插件、已授权项目的 Happiest 桌面会话。继续用这个会话里的 Agent，无需再配置模型、文献库或编译器。中英文界面都可使用。普通阅读时，工具收在「设计模式」入口。

## 从原文到决定

写论文时最容易丢失的是上下文。写完一条问题，还要能指回原句、找到用于核对的表格，并区分 Agent 给出的意见和自己已经同意的修改。上一版把这些内容放在一张浮卡里，长评语会盖住原稿，收到回答后仍显示起草任务的按钮。这一版按当前动作安排界面。

| 正在做的事 | 界面如何响应 | 保留的上下文 |
| --- | --- | --- |
| 读稿、圈选 | 进入设计模式后，工具和缩放分别占一行。选中文字或图表时，审阅区在纸面旁边展开。 | PDF 面板宽度达到 630 像素时左右排，窄栏上下排。选区随面板重排重新定位。 |
| 找到一条批注 | 在总览按状态筛选，或搜索要求、引文、对照文字、页码、任务、编号和 TeX 路径。鼠标指向页边编号或列表条目时，两处一起高亮。 | 页边、列表、发送指令和关联审批使用同一编号。删除其他批注不改变编号。 |
| 连续核对 | 在详情用上下箭头，或在审阅区按 `J` 和 `K`。点页码回选区，点文件名到源码。左箭头回总览，保留筛选和列表位置。 | 有未保存改动时先保存或取消。输入框、输入法、终端和 TeX 编辑器保留自己的按键。 |
| 收到回复 | 阅读模式的气泡显示待核对条数。点击直接查看已回复列表，打开一条才读取评语。改写中收到新回复时，输入框保持原位。 | 编辑与读评语分开。需要时可展开引文、上轮回复及更早讨论。 |
| 作决定 | 选择推荐方案、选其他方案或自拟修改都先打开可编辑草稿。「继续追问」默认仅评阅。 | 草稿只附带最近一轮问题与评语，可主动去掉。选项经你编辑后，只把最终文字当作要求。 |
| 还不能决定 | 「暂缓」从待发、批量复制和待核对提示中移出，保留原位置、回复及填入状态。恢复已填入的条目不会再发一次。 | 暂缓只改变本地整理状态。已经进入终端的内容和待审批建议仍需单独处理。 |

点击工具栏的「展开审阅」可以临时将 PDF 面板加宽到可分配区域的三分之二。收起或退出设计模式时恢复原宽度。如果自己拖动分隔条，使用你指定的新宽度。选段起草时可按 `⌘/Ctrl + Enter` 保存批注。按 `Esc` 可退出对照选择、取消当前草稿或关闭总览。

![展开审阅后，论文与同编号批注并排显示，鼠标停在第二条](images/overleaf-paper-queue-zh.png)

## 用一条论文结论走完流程

假设摘要写了「方法对不同数据集均有效」，结果页只列出了一个数据集的 300 个样本。

1. 在 PDF 点「设计模式 → 内容」，拖选摘要这句话。选「仅评阅 → 核对证据」，再点「添加对照文字」，翻到结果页，拖选表注或实验条件。可以分次添加最多三段，点摘录跳到原页。想自行写要求可以留空任务按钮，已有文字会保留。
2. 若批注卡上有 TeX 路径，点它可用当前编译结果重新定位源码。无 SyncTeX 时仍能使用页码、选段和区域。每次拖选应在一页内完成。扫描页或公式提取不准时，用「排版」框选。
3. 保存后可以继续批注。有多条待发时，可以选「只发这条」或「全部发送」。发送只填入当前终端，检查后按回车。只读项目可以复制指令，复制不会把批注标成已填入。
4. Agent 通过下文的 `feedback` 回传后，打开「批注总览 → 已回复」。如果不确定能否保留原结论，可以「继续追问」。准备改稿时，选择一项方案或点「起草修改请求」，把范围限定到摘要。检查草稿，决定是否附带上轮评语，再主动发送。只需要保留意见时，可以直接标为已核对。
5. 修改建议走原来的 Overleaf 审批窗。若 Agent 带回批注标识，展开页码可回看选区、对照文字、原问题、评语和具体要求。展开「建议核对」，查看样本数、百分比、引用键、标签或公式是否变化。只有你确认的修改才会写入。建议没带标识时仍可正常审批。
6. 重新编译后，在总览打开旧批注，点「重新选择，对照新 PDF」。在新位置选文字或框图，核对词级差异或两张局部截图。确认更新定位后再标为已核对。已核对的标记从页面隐藏，可在总览重新打开。重新定位、核对和重新打开均不会发给 Agent。

| 选区 | 提交修改建议 | 仅评阅 |
| --- | --- | --- |
| 内容，适合句子、段落、摘要 | 润色、精简、衔接 | 核对证据、查引用、审稿 |
| 排版，适合图表、空白、公式 | 调间距、改图注、排公式 | 图文一致、查符号、可读性 |

「仅评阅」指本次请求期待的结果。Agent 应只回复评语。协议沿用会话已有权限，已有的提案权限仍在，Agent 偏离要求提出修改时同样需要人工审批。无法看到图中细节时，请明确勾选「附上框内截图」。只框选不会发送像素。

![同一处标题的两轮讨论、Agent 推荐项和自拟修改入口](images/overleaf-paper-thread-zh.png)

<details>
<summary>查看模拟论文的评语、审批和图表对照截图</summary>

评语保留在对应批注内。这里的对照文字来自另一页。

![批注内的 Agent 评语和对照文字](images/overleaf-paper-feedback-zh.png)

审批中展开原问题及评语，查看提案对准确率、样本量和引用键的改动。

![审批中的数据和引用核对](images/overleaf-paper-checks-zh.png)

框选同一张图在新版中的位置，并排查看前后选区。

![深色界面的局部排版对照](images/overleaf-paper-crops-en.png)

</details>

## 调研和取舍

2026-12-31 通过项目说明、源码和许可证对照八个开源项目。链接固定到调研时的提交。评估重点是能否核实一条论断、限制改动范围、检查修改后果，以及接入后会不会增加登录、审批或后台负担。本次没有引入这些项目的代码、提示词模板、服务或依赖，也没有用它们跑同一篇论文来比较模型能力。

### Stet 给这一版的启发

Stet 的[界面规范](https://github.com/0xha0/Stet/blob/1694384fd19a44620d66528fe629d5a0be2edc2d/DESIGN.md#L115-L131)把纸面放在第一位，把每项改动放到可以持续讨论的问题里。它的[页边标记](https://github.com/0xha0/Stet/blob/1694384fd19a44620d66528fe629d5a0be2edc2d/frontend/src/review/pages/marks.ts)和[问题面板](https://github.com/0xha0/Stet/blob/1694384fd19a44620d66528fe629d5a0be2edc2d/frontend/src/review/issues/IssuePanel.tsx)解决的是同一个定位问题。Happiest 还要在旁边保留终端和 TeX。因此布局判断用 PDF 面板自己的宽度，展开由作者控制。一次只展开一条问题，长讨论单独滚动，常用操作留在顶部和底部。PDF 上的图表保留原色，用轮廓标出范围。

Stet 把[选项](https://github.com/0xha0/Stet/blob/1694384fd19a44620d66528fe629d5a0be2edc2d/frontend/src/review/issues/Options.tsx)和[决定](https://github.com/0xha0/Stet/blob/1694384fd19a44620d66528fe629d5a0be2edc2d/frontend/src/review/issues/Verdicts.tsx)交给协作中的 Agent。[其工作流程](https://github.com/0xha0/Stet/blob/1694384fd19a44620d66528fe629d5a0be2edc2d/README.md#L183-L199)允许 Agent 直接执行作者选中的方案。在 Happiest 里，「选择方案」「填入 CLI」「提交回车」「审批 Overleaf 写入」由作者分步控制。这样可以先改写选项、剔除过度的主张，再看最终的逐段差异。「已核对」只整理批注，永远不会批准写入。

保留现有 Overleaf 在线编译、SyncTeX、项目授权和审批。无需安装 Stet、本地 TeX Live、MCP 服务或在论文中插入标记宏。在线协作时页码会移动，所以重新编译后保留旧选区供对照，直到作者确认新的定位。

### 项目对照

| 项目与许可证 | 有参考价值的做法 | 在 Happiest 中的选择 |
| --- | --- | --- |
| [Stet](https://github.com/0xha0/Stet/tree/1694384fd19a44620d66528fe629d5a0be2edc2d) · Apache-2.0 | 纸面和问题联动，一处修改持续讨论，作者可确认、追问、改写或暂缓。 | 按面板宽度自适应，保留稳定编号。方案先进入草稿，作者可以继续追问和审批。 |
| [Papilot](https://github.com/PapilotAI/papilot/blob/d91c049615050699cb3989273bdaf009fe357985/docs/guide/zh-CN/annotate-and-read.md) · MIT | 在 PDF 上快捷标注、框选和反向定位。[批注路由](https://github.com/PapilotAI/papilot/blob/d91c049615050699cb3989273bdaf009fe357985/docs/annotation-routing.md)区分问题和改稿，[审查实现](https://github.com/PapilotAI/papilot/blob/d91c049615050699cb3989273bdaf009fe357985/engine/src/core/review.ts)保留比较基线。 | 在批注内显式选择评阅或修改，用编译前后选区复核。单个会话保持单个收件人，避免多模型竞赛带来的额外费用和重复提案。 |
| [Oleafly](https://github.com/Oleafly/Oleafly/blob/a901ed78a2976a4127d517e8458dd91e527d3571/README.md#L50-L73) · AGPL-3.0 | 批注可回复、解决和重开。[预检模块](https://github.com/Oleafly/Oleafly/blob/a901ed78a2976a4127d517e8458dd91e527d3571/crates/oleafly-preflight/src/bib.rs)区分参考文献声明与数据。 | 提供批注状态筛选。只用已加载的文献索引提醒新增键，保留现有 Overleaf 协作和版本校验。 |
| [PaperQA](https://github.com/Future-House/paper-qa/blob/c692d0dfeac4a0296599f7fe21a253a58b7ac12a/src/paperqa/agents/tools.py#L217-L330) · Apache-2.0 | 先收集证据再回答，并允许证据不足。 | 让作者指定对照段落，要求逐项列出处、矛盾和缺口。无需向索引服务上传论文，也不会默认检索外部语料。 |
| [GPT Academic](https://github.com/binary-husky/gpt_academic/blob/d6bde0fa54373309bd05823a49bda8da019d2c77/core_functional.py#L13-L41) · GPL-3.0 | 分离学术语言任务，[LaTeX 润色](https://github.com/binary-husky/gpt_academic/blob/d6bde0fa54373309bd05823a49bda8da019d2c77/crazy_functions/Latex_Project_Polish.py#L62-L90)强调命令、引用和公式保真。 | 给出轻量的双语操作，保留原有自由输入，修改限于选段。 |
| [STORM](https://github.com/stanford-oval/storm/blob/fb951af7744dab086e34962e9bc6fe878e145f83/knowledge_storm/storm_wiki/modules/article_polish.py#L30-L73) · MIT | 区分整体结构、导语和去重，保留引用。 | 把精简和衔接分成两个任务，引导结合相邻上下文，避免整篇重写。 |
| [PacificOceanAI](https://github.com/BigCatNotFat/PacificOceanAI/blob/33e60285cfaca8fcb328c2b18c7d620c82cf948f/src/services/agent/multiAgent/agents/EditAgent.ts#L20-L56) · AGPL-3.0 | 区分有无编辑需求并约束替换范围。 | 评语转修改需作者另行发起，Agent 的反馈接口仅能回答已登记问题。 |
| [LMMs-Lab Writer](https://github.com/EvolvingLMMs-Lab/lmms-lab-writer/blob/21f6bc6cdb98359e2aaf5b1fb16e3e93c728abed/apps/desktop/src/components/editor/inline-diff-review.tsx) · MIT | 对待确认编辑展示可接受或拒绝的差分。 | 在现有逐段审批里加上来源和风险提示，沿用 TeX 编辑器、冲突检测及撤销机制。 |

另参考了 [Overleaf Workshop 的 SyncTeX 交互](https://github.com/overleaf-workshop/Overleaf-Workshop/blob/835a488a7eac760fa2d74685cf1072f95393b30d/README.md#L27-L31)（AGPL-3.0，编辑器集成参考）。[AI Scientist 的审稿维度](https://github.com/SakanaAI/AI-Scientist/blob/22eb79b747d6df6cef821d495b5e99996c9771ee/ai_scientist/perform_review.py#L43-L76)有助于区分假设、支撑和局限。它采用[自定义源码许可](https://github.com/SakanaAI/AI-Scientist/blob/22eb79b747d6df6cef821d495b5e99996c9771ee/LICENSE)，单列于开源样本以外。

## 集成边界

需要作者作选择时，Agent 可以先检查 `context` 是否列出了 `--option`，再按下例回传方案。纯文本回答无需提供选项。旧版客户端仍可读正文。

```sh
python3 "$HOME/.cache/happiest/overleaf/happiest-overleaf.py" feedback "$replyId" \
  --option "在摘要里限定数据集和样本范围" \
  --option "将主张移到讨论部分，并说明尚未验证的情况" < answer.txt
```

- **选项**。可提供 2 至 4 个互不相同的单行选项，每项最多 240 个 UTF-8 字节。首项显示为 Agent 推荐。选项只用于起草，正文、顺序或方案发生变化时需开启新一轮讨论。命令不会执行选项文字。
- **任务和回传**。指令先要求运行 `context` 核对项目，再用 `read` 读取最新源码。每条评阅分配独立的 `replyId`。有待回复问题时，`context` 才会展示回传命令。Agent 运行 `python3 "$HOME/.cache/happiest/overleaf/happiest-overleaf.py" feedback "$replyId" < answer.txt` 回传最多 8192 字节的 UTF-8 纯文本。相同回复可安全重复，冲突回复、无授权、错误会话及过期问题会被拒绝。旧宿主或命令失败时在终端回复。
- **关联审批**。修改项有独立的 `proposalTag`。Agent 用 `propose` 提交时在说明中原样保留相应标识。只有当前会话的关联文本建议才展示额外核对项。标识只帮助展示，不能授权写入。文件上传、删除和其他审批不经过这些检查。
- **投递**。在准备附件前记住接收终端。填入前和明确拒绝后的每次短时重试都重新确认会话、附件、授权、项目和可写状态。仅在收到肯定回执后标为已填入。回执丢失时保留批注并暂停重发，检查终端后手动选择已填入或移回待发。这个动作不会自动提交回车。
- **数据**。草稿与选区按会话、账号和项目保留在内存中，重启后不恢复。评语按授权在内存保留最近 128 个问题，撤权失效。现有绑定刷新只附上当前会话的已回复 ID，点开单条才读正文。每条批注在追问或起草修改时保留最近 8 轮问答，取消新草稿会回到原批注。去掉随附评语时，仍可在本地讨论里查看。批注正文不追加到通用投递历史。
- **文件**。长指令（超过 2400 个 UTF-16 单元）、含特殊控制字符的指令或勾选截图的请求会暂存为 `request.md` 和选中图片，共计最多 40 个文件、16 MiB。本机沿用 `~/.local/share/happiest/design/<UUID>/` 或绝对路径 `$XDG_DATA_HOME/happiest/design/<UUID>/`。终端和投递历史保留文件引用。删除批注不会删除暂存文件。送达 CLI 后仍适用该 Agent 的数据处理设置。
- **核对能力**。数字、常用 LaTeX 引用、标签和公式的比较只识别字面变化。总长超过 64000 个 UTF-16 单元或定界符过密时提示手工核对。已加载的 `.bib` 索引可能不完整，出现条目不代表文献支持该论断。自定义宏、复杂嵌套和扫描件可能需要人工检查。排版截图只作局部目视比较。
- **新版 PDF**。编译版本不同、源码未同步或预览已过期时不会传递旧行号。旧选段及对照文字附带版本提示，旧页坐标不会画在新版上。更新定位要重新选择，附件勾选随之清除。
- **其他功能**。阅读模式维持原有画布和缩放行为，隐藏空间释放选区文字层。无需额外轮询、全局快捷键或模型后台任务。浏览器设计模式、Dia、Tied 和移动端的入口、权限和操作习惯保持原样。

## 验证

`node --test scripts/overleaf-*.test.mjs` 覆盖任务、批次、数据边界、投递和核对逻辑。设置 `HAPPIEST_TEST_BROWSER` 指向本地 Chromium headless shell 后运行 `node scripts/test-space-workspaces.mjs --overleaf-paper`，可复现中英文、深浅色、窄栏、真实 PDF.js 选区和审批流程。命令行授权与撤销的隔离 PTY 验证见 [开发记录](../DEVELOPMENT.md#overleaf)。测试使用模拟论文及回复，不会操作真实账号。
