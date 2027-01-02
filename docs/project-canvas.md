# 项目画布

[English quick start](#project-canvas)

「总览 → 项目」默认显示整个工作区的思维导图。每个项目从左到右展开，左侧大纲可以定位项目或筛选空间。置顶、进行中和待处理的项目优先显示。空闲项目默认折叠，点箭头或双击项目名切换。布局菜单可以关闭自动折叠，或去掉分类枝干。点「项目列表」查看统计、独立会话、归档和原单项目画布，点标题栏的画布图标返回。收件箱仍覆盖整个工作区。

![全局项目画布](images/world-zh.png)

缩到 48% 以下，项目名和状态保持固定大小。空闲项目上的「+N」与大纲数字都表示未隐藏的节点数。远景会自动让开相邻项目，放大后保留原来的布局。

## 在全局画布中操作

| 操作 | 结果 |
| --- | --- |
| 单击节点 | 右侧显示详情。点项目根节点查看节点清单，包括隐藏节点。 |
| 双击 | Agent 回原终端，实验打开看板，文件打开大预览，Room 打开房间。按住 Option 双击项目根节点聚焦整棵树。 |
| 拖动空白处、滚轮、捏合 | 平移或缩放。按住 ⌘ 或 Ctrl 滚轮缩放。低于 48% 只看项目，48% 到 85% 看简图，85% 起显示计数、选材角标与快捷操作。 |
| ⌘F、Enter、Shift+Enter | 定位项目、角色、会话名、文件、便签、待做或实验。搜索会暂时展开命中分支，Esc 清除搜索。 |
| 方向键、Tab、Enter、⌘Enter | 在树中查找父子及同级节点、切换项目、打开详情或直达来源。空格展开或折叠，Shift+空格选材。输入法组合期间保留输入法按键。 |
| 0、1、M | 适应全图、聚焦当前项目、开关小地图。点击或拖动地图移动视口。 |
| Shift+点击、Shift+拖空白 | 选择材料或项目，批量整理、锁定或清空。也可切换到框选工具。 |
| 拖动与连线 | 拖项目根移动整棵树，拖叶子调整偏移。拖便签到同项目节点上改挂批注，拖到 Agent 上优先打开交接草稿。拖动节点边缘的关联图标可创建命名连线，布局菜单中可改名或移除。 |
| ⌘Z | 撤销最近 24 步全局布局更改。便签正文、原项目数据和终端操作单独管理。 |
| 项目记录 | 可切换当前项目和全部项目，点击有来源的记录定位。 |

宽度小于 660 像素时默认显示同构大纲，详情占满内容区。工具栏可切换回画布。Android 返回键先退出当前详情。全局布局保存在设备上按工作区隔离的 `happiest.projects.world.v1`，原项目坐标、便签、关联、历史和保存的视图保留在原位置。打开全图不写入旧项目。跨项目选材后可以切换接收项目，需要重新选择接收会话。

## 项目列表与单项目视图

![总览首页显示全局统计、完成分布、项目列表和关联的 Room](images/project-home-zh.png)

## 从文件到一次交接

1. 打开「论文修订」，点「全部文件」，选负责采样的会话目录。也可以从「最近打开与实验产物」进入。预览 `results.md` 并固定到画布。
2. 在文件详情点「添加批注」，写下「复核表 2 采样口径」。画布保留文件和便签之间的连线。再次预览时如果修订已变化，核对后再选择「固定最新修订」。原批注会提示来源已变。
3. 在文件和便签上点「加入选材」，再点审校 Agent 上的「交给 Agent」。也可以直接把一份资料的标题拖到 Agent 卡片上。两种操作都会先打开草稿。
4. 检查目标机器、会话和完整文本。确认「填入 CLI，等待回车」后，Happiest 会重新核对目标、材料和输入状态。**收到终端回执才会显示已填入。由你按回车提交。**
5. 用终端提示里的「返回画布」继续工作。「项目记录」可定位相关节点，交接记录只保存接收会话标识、时间、资料数量和回执状态。确认结果后可以把便签标为已处理，之后仍能重新打开。

![论文修订画布中的成员、Room、待做、文件和关联的私人便签](images/project-canvas-zh.png)

## 管理和定位

| 需要做的事 | 操作 |
| --- | --- |
| 合并多个协作现场 | 点「新建」勾选多个组或独立会话。点项目标题可以修改主 Space、负责人、目标、阶段和验收条件。关联和归档只影响项目视图，原会话继续运行。 |
| 找回进展和决定 | 点统计数字看全局明细。画布节点显示关联的 Room、待做、工作流、后台作业、已登记实验、机器和额度。Room 决策、审批和工作流验收沿用各自的原入口。 |
| 查看或恢复工作现场 | 单击看详情，双击 Agent 回到原终端。「查看终端画面」只读取已有连接。点关联空间定位节点，再点「进入 Space」切换。 |
| 移动与缩放 | 拖标题移动，拖右下角改大小，拖空白处或用触控板平移，捏合缩放。选中标题后可用方向键移动，按住 Alt 调整大小。画布获得焦点时按 `0` 适应视口。 |
| 整理关系 | Shift 点击可多选。可以给关联命名、锁定位置、整理所选节点、撤销布局改动。在「查找」中恢复隐藏节点或保存命名视图。连线不会授权或派发工作。 |
| 在手机上阅读 | 窄屏默认按顺序排列，工具栏可以切回画布。Android 返回键或桌面的 Esc 会先关闭当前详情或预览。 |

## 文件、草稿和权限

- **目录范围**来自关联会话的工作目录。项目仅在点开目录时请求文件列表，每页最多 1,000 项。目录增删或改名导致游标失效时，请刷新。旧版主机只返回部分目录时，升级主机后可继续翻页。
- **搜索**默认筛选已加载的文件名。主动选择递归查找后，最多请求 60 页、检查 8,000 项、返回 300 个结果。可随时取消，默认跳过隐藏项，不跟随符号链接，也会跳过常用的依赖、构建和缓存目录。
- **文件预览**使用 Happiest 内置预览，支持 PDF、图片、Markdown、代码和文本。HTML 显示源码。需要文件大小已知且不超过 24 MiB。固定只保存来源和修订信息，取消固定会保留原件。修订按文件大小及修改时间核对，同大小、同时间的原地改写可能无法识别。
- **跨机器传递**可手填摘录，原机器路径不会自动带入。若选择复制完整文件，需单独确认。Happiest 会在目标工作目录新建独立副本并逐字节核对。取消草稿不会删除副本。手机配对的 Mac 作为接收端时只支持摘录。
- **输入保护**要求目标可输入且没有未提交草稿。只读、离线或来源变化时不会自动改投其他会话。明确拒绝会短暂重试。回执不明时，请先检查目标终端，再决定继续编辑或清除草稿。完整指令与资料合计最多 2,400 个字符。
- **仅此设备**。项目配置、布局、便签、文件引用、交接记录和草稿按工作区分别存放在当前设备。远程工作区也遵循这一点。这些数据不随共享快照或迁移传到另一设备。文件正文和终端画面不会写入项目文档。主动预览的文本可在当前画布临时显示片段，切走后清除。

## Project canvas

Open **Overview → Projects** for the workspace map. Below 48% zoom, project names and status labels stay at a fixed screen size. An idle project’s +N matches the outline count of non-hidden nodes. Spacing adjustments at this zoom leave saved positions intact. Click a node to inspect it or double-click an agent to return to its terminal. Double-click a project to fold it. Search with Command+F and cycle with Enter or Shift+Enter. Use 0 to fit, 1 to focus and M for the minimap. Drag a reference onto an agent to prepare a draft, or Shift-drag to select multiple references. Changing the recipient project clears the recipient. Narrow screens start in outline mode. **Library** opens metrics, archived projects and the original single-project views. You can also start with a blank project. The dashboard and inbox remain global when you filter the project list. **Rooms** keeps its own list, org chart, meetings and decisions.

1. In **All files**, choose a linked session’s working directory. Open a file in Happiest, pin it, and annotate the result. The annotation tracks the observed size and modification time. This cannot detect edits that preserve both values.
2. Select files, notes, tasks or experiment results and choose **Hand off** on one agent. Review the exact draft. For a different machine, provide an excerpt or separately confirm a copy of up to 24 MiB. A copy remains in the destination folder after cancellation. A paired Mac recipient supports excerpts only.
3. **Fill CLI without submitting** stages up to 2,400 characters at an available, empty prompt. Review the terminal and press Enter yourself. If the receipt is unclear, inspect the CLI before trying again. Use **Back to canvas** to return.

On narrow screens the list opens first. You can switch to the canvas for panning, pinching and arranging nodes. Project settings, views, private notes, pinned references, handoff history and drafts stay on this device, separately for each workspace. They are excluded from shared snapshots and migration.
