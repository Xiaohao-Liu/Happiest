import { uiText } from "./ui-language";

export const machineStateLabels = {
  get checking() { return uiText("正在检测", "Checking"); },
  get reachable() { return uiText("端口可达 · 待登录", "Port reachable · Sign-in required"); },
  get online() { return uiText("已连接", "Connected"); },
  get unreachable() { return uiText("无法连接", "Unreachable"); },
  get tailscaleOffline() { return uiText("离线（Tailscale）", "Offline (Tailscale)"); },
  get offline() { return uiText("未连接", "Disconnected"); },
};
