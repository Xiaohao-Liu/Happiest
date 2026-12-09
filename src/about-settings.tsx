import packageMeta from "../package.json";
import { uiText } from "./ui-language";

export function AboutSettings() {
  return (
    <section className="about-panel" aria-label={uiText("关于 Happiest", "About Happiest")}>
      <div className="about-hero">
        <img className="about-logo" src="/happiest.svg" alt="Happiest" />
        <div className="about-title-row">
          <h3>Happiest</h3>
          <span className="about-version">v{packageMeta.version}</span>
        </div>
        <p className="about-tagline">
          {uiText(
            "为多机器、多终端 AI Agent 打造的轻量工作台，让会话管理、协作与跨设备衔接更顺手。",
            "A lightweight workbench for multi-machine AI agents, bringing sessions, collaboration, and cross-device continuity together.",
          )}
        </p>
      </div>
      <dl className="about-meta">
        <div>
          <dt>{uiText("开发者", "Developer")}</dt>
          <dd>Xiaohao</dd>
        </div>
        <div>
          <dt>{uiText("版本", "Version")}</dt>
          <dd>{packageMeta.version}</dd>
        </div>
      </dl>
    </section>
  );
}
