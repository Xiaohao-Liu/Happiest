// Room templates map roles onto a Tied group's existing members. Roles are matched by name; the user confirms the mapping.
export type RoomTemplateRole = { key: string; names: RegExp; label: [string, string]; task?: { title: string; accept: string; after?: string[] } };
export type RoomTemplate = {
  id: string; name: [string, string]; goal: string; deliverables: string[]; charter: string[]; lead: string; roles: RoomTemplateRole[];
};

export const roomTemplates: RoomTemplate[] = [{
  id: "paper-company", name: ["论文写作公司", "Paper studio"], goal: "完成论文初稿，实验结果可复现，经审阅后交给用户定稿。",
  deliverables: ["论文 PDF 与 LaTeX 源文件", "实验脚本、配置与结果表", "审阅意见与修改记录"],
  charter: ["投稿、上传 arXiv 或对外分享", "改变论文主张或主要实验设置"], lead: "lead",
  roles: [
    { key: "lead", names: /lead|统筹|负责|主编/i, label: ["统筹", "Lead"] },
    { key: "writer", names: /writ|写作|撰写|paper|论文/i, label: ["写作", "Writing"],
      task: { title: "写出论文初稿", accept: "提交 LaTeX 主文件路径，编译通过并说明各节状态" } },
    { key: "experiments", names: /exp|实验|train|eval|ml/i, label: ["实验", "Experiments"],
      task: { title: "跑通主实验并整理结果表", accept: "提交结果表文件路径和复现命令，说明验证方式" } },
    { key: "review", names: /review|审|audit|critic/i, label: ["审阅", "Review"],
      task: { title: "审阅初稿与实验", accept: "逐条列出意见并给出结论，提交意见文件路径", after: ["writer", "experiments"] } },
  ],
}, {
  id: "software-team", name: ["软件小队", "Software team"], goal: "实现并验证一项功能，测试通过后交给用户验收。",
  deliverables: ["代码改动与分支", "测试与截图", "变更说明"], charter: ["合并到主分支或发布", "改动公共接口"], lead: "lead",
  roles: [
    { key: "lead", names: /lead|统筹|架构|pm|负责/i, label: ["统筹", "Lead"] },
    { key: "dev", names: /dev|开发|code|实现|engineer/i, label: ["开发", "Developer"],
      task: { title: "实现功能", accept: "提交分支或 commit，说明改动文件与测试命令" } },
    { key: "review", names: /review|审|qa|test|audit/i, label: ["审阅与测试", "Review and QA"],
      task: { title: "审阅并测试", accept: "给出测试结果与截图路径，列出问题", after: ["dev"] } },
  ],
}];

/** Best guess of which member plays each role; every role gets a distinct member when possible. */
export function mapRoles(template: RoomTemplate, members: { id: string; role: string }[]) {
  const mapping: Record<string, string> = {};
  const used = new Set<string>();
  for (const role of template.roles) {
    const match = members.find((member) => !used.has(member.id) && role.names.test(member.role));
    if (match) { mapping[role.key] = match.id; used.add(match.id); }
  }
  for (const role of template.roles) {
    if (mapping[role.key]) continue;
    const free = members.find((member) => !used.has(member.id)) ?? members[0];
    if (free) { mapping[role.key] = free.id; used.add(free.id); }
  }
  return mapping;
}

/** room_open payload pieces from a template and a confirmed role mapping. */
export function templateTasks(template: RoomTemplate, mapping: Record<string, string>) {
  const roles = template.roles.filter((role) => role.task && mapping[role.key]);
  return roles.map((role) => ({ title: role.task!.title, accept: role.task!.accept, to: mapping[role.key]!,
    after: (role.task!.after ?? []).map((key) => roles.findIndex((other) => other.key === key)).filter((index) => index >= 0 && index < roles.indexOf(role)) }));
}
