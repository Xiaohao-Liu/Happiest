import { uiText as t } from "./ui-language";

// Both languages are searchable even when the device is using the other one.
// Stable keys also identify the actual row to reveal after opening a result.
const titles = {
  language: ["语言", "Language", "简体中文 English"],
  theme: ["主题", "Theme", "外观 深色 暗黑 明亮 浅色 跟随系统 appearance light dark system"],
  density: ["会话密度", "Session density", "舒适 紧凑 compact comfortable"],
  font: ["终端字号", "Terminal font size", "字体 大小 文字 text"],
  corners: ["终端圆角", "Terminal corners", "自定义 弧度 半径 radius"],
  layout: ["手机布局", "Mobile layout", "普通版 横屏 平板 HD standard tablet"],
  scale: ["界面缩放", "Interface scale", "大小 zoom"],
  agent: ["新会话默认 Agent", "Default agent for new sessions", "Claude Code Codex Antigravity"],
  paths: ["拖入文件后插入路径", "Insert paths after dropping files", "上传 upload"],
  clipboard: ["允许终端写入系统剪贴板", "Allow terminal clipboard writes", "复制 粘贴 copy paste"],
  dock: ["宽屏详情默认固定到右侧", "Dock details by default on wide screens", "固定 右栏 sidebar"],
  activity: ["活动条默认状态", "Activity bar on startup", "展开 收起 expanded collapsed"],
  notices: ["显示完成提示", "Show completion notices", "通知 提醒 notifications alerts"],
  animation: ["状态动画", "Animate activity status", "动效 animation motion"],
  remember: ["默认保存 SSH 凭据", "Save SSH credentials by default", "密码 登录 password login"],
  background: ["后台同步", "Background sync", "Mac 同步 后台 刷新 后台同步 background sync"],
} as const;

export type Preference = keyof typeof titles;

export function preference(key: Preference) {
  const [zh, en] = titles[key];
  return { label: t(zh, en), preference: key };
}

export function searchPreferences(matches: (value: string) => boolean, android: boolean, hd: boolean, paired: boolean) {
  return (Object.keys(titles) as Preference[]).filter(key => {
    if ((key === "corners" || key === "density") && !android) return false;
    if (key === "dock" && android) return false;
    if (key === "background" && !(android && paired)) return false;
    if (key === "scale" && !hd) return false;
    return matches(titles[key].join(" "));
  });
}
