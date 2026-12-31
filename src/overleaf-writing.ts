// The author always chooses between a proposed edit and a written critique.
// Keep the task and the free-form instruction separate so toggling a preset
// never replaces what the author has typed.
export const paperTasks = {
  text: {
    edit: ["polish", "shorten", "flow"],
    review: ["evidence", "citations", "reviewer"],
  },
  area: {
    edit: ["layout", "caption", "equation"],
    review: ["figure", "notation", "legibility"],
  },
} as const;
export type PaperTask = typeof paperTasks["area" | "text"]["edit" | "review"][number];

const tasks: Record<PaperTask, [string, string, string, string]> = {
  polish: ["润色", "Polish",
    "润色选段的学术表达，修正语法和歧义，保留作者语气、术语和结论强度。",
    "Polish the selected passage for clarity and grammar. Preserve voice, terminology and strength of claims."],
  shorten: ["精简", "Shorten",
    "删去选段中的重复和冗词，保留实验条件、限定语、数值和引用。",
    "Remove repetition and filler. Retain experimental conditions, qualifications, numbers and citations."],
  flow: ["衔接", "Flow",
    "结合前后段理顺选段内的论证和过渡，区分因果和相关，不补写缺失的证据。",
    "Clarify the argument and transitions within the selection using adjacent paragraphs. Distinguish causation from correlation. Flag missing evidence."],
  evidence: ["核对证据", "Evidence",
    "逐条核对主张与实验、图表和对照材料，列出支持、矛盾或缺失的证据及出处，建议保守措辞。",
    "Match each claim to experiments, figures and supplied passages. Locate supporting, conflicting or missing evidence and suggest cautious wording."],
  citations: ["查引用", "Citations",
    "对照源码和项目中的参考文献，核对引用键和论断是否匹配。区分条目存在和原文支持，标出无法核实之处。",
    "Check citation keys against the source and project bibliography. Distinguish a present entry from support in the cited work. Identify what cannot be verified."],
  reviewer: ["审稿", "Critique",
    "以审稿人视角指出最重要的逻辑缺口、假设或局限，给出可执行的修改建议和理由。",
    "As a reviewer, prioritize gaps in the reasoning, assumptions or limitations. Explain their impact and recommend specific revisions."],
  layout: ["调间距", "Spacing",
    "调整选区附近的间距、浮动位置或对齐，避免大块留白、重叠和越界，保留全局模板。",
    "Adjust local spacing, float placement or alignment to avoid gaps, overlaps and overflow. Keep the global template."],
  caption: ["改图注", "Caption",
    "让图注或表注可独立理解，说明变量、单位和图例，保留编号和引用关系，不推测缺失信息。",
    "Make the caption self-contained. Explain variables, units and legends. Preserve numbering and references. Never infer missing facts."],
  equation: ["排公式", "Equation",
    "调整公式换行、对齐和编号位置，保持数学含义、符号、标签和引用不变。",
    "Improve equation breaks, alignment and number placement without changing the math, symbols, labels or references."],
  figure: ["图文一致", "Cross-check",
    "交叉核对图表、图注和正文的数值、单位、图例、样本量及趋势。指出冲突位置和无法辨认的内容。",
    "Cross-check values, units, legends, sample sizes and trends across the figure, caption and text. Locate discrepancies and flag illegible content."],
  notation: ["查符号", "Notation",
    "比对公式、符号定义和上下文，检查下标、维度、单位与记号一致性，说明疑点和影响。",
    "Compare formulas, symbol definitions and surrounding text. Check subscripts, dimensions, units and notation. Explain inconsistencies."],
  legibility: ["可读性", "Legibility",
    "评估字号、留白、图例辨识度、单双栏适配和越界风险。按优先级给出局部调整建议。",
    "Assess type size, spacing, legend readability, column fit and overflow. Prioritize local layout recommendations."],
};

export function paperTask(task: PaperTask, zh: boolean) {
  const [title, label, detail, instruction] = tasks[task];
  return { label: zh ? title : label, instruction: zh ? detail : instruction };
}
