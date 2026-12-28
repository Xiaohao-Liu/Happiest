# 参考产品：已核实事实与设计取舍

2026-12-26。一手来源由用户确认Orca仓库，Paperclip使用官方仓库。本轮查阅README与依赖清单，没有安装它们，也没有验证其全部产品行为。以下“事实”是公开材料所描述的能力，不是Happiest功能承诺。

| 来源 | 可核实的公开描述 | 本项目的设计判断（不是来源结论） |
| --- | --- | --- |
| [Orca README](https://github.com/stablyai/orca/blob/main/README.md) | 描述CLI/Chat上下文、协作Agent、本地与远端执行，以及手机跟进工作 | Happiest继续以原CLI为执行上下文；会话、机器、产物身份持续可见；手机优先处理需要用户决定的事项。这里不新增Chat模式、云机器或外部Bot入口。 |
| [Paperclip README](https://github.com/paperclipai/paperclip/blob/master/README.md) | 描述目标、任务、组织图、预算与治理，并由React界面组织Agent团队工作 | 借鉴目标→负责人→任务→验收→用户决定的层级。Room组织图不挤掉决定和正文；预算说明放在摘要，不把协作状态当CLI执行状态。 |
| [Orca package.json](https://github.com/stablyai/orca/blob/main/package.json) / [Paperclip UI package.json](https://github.com/paperclipai/paperclip/blob/master/ui/package.json) | 清单能核对各项目的依赖与工具组合；不能证明所有页面遵守同一设计规范 | 用户A-3已选择沿用现有React/CSS。参考产品不是可直接替换Happiest的单一UI框架，不能因清单包含某库就推定迁移收益。 |

## 采用与保留边界

采用的是清晰的对象身份、上下文连续性、任务和决定层级；具体字号、token、三栏/单栏、原生焦点、Space保留和手动投递契约以Happiest自身条件为准。没有复制第三方页面、字体包、图标资产或截图作为新稿。样板中的内容和图形为本地示例。

参考材料动态分支可能变化；后续如果直接复用任何代码或组件，必须另行固定版本并审查许可、兼容性和回归。本轮只做非复刻的设计分析，不由宣传页推导不存在的交互、可访问性或性能保证。
