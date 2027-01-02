import { ArrowDownToLine, Cloud, Ellipsis, Info, Keyboard, Laptop, LogOut, QrCode, Search, Server, Settings } from "lucide-react";
import { useToolbarPanel } from "./sidebar-toolbar";
import { uiText } from "./ui-language";

type Tap = () => void;

export function MobileSearch({ open }: { open: Tap }) {
  const label = uiText("搜索会话", "Search sessions");
  return <button type="button" className="command-entry" aria-label={label} onClick={open}>
    <Search /><span>{label}</span>
  </button>;
}

export function MobileConnections({ add, account, sync, workspace, update, welcome }: {
  add: Tap; account?: Tap; sync: Tap; workspace: Tap; update: boolean; welcome?: boolean;
}) {
  const actions = <>
    {account && <button type="button" className="toolbar-item mobile-account" onClick={account}>
      <Cloud />{welcome ? uiText("登录 Very Happy", "Sign in to Very Happy") : "Very Happy"}
    </button>}
    <button type="button" className="toolbar-item" onClick={add}><Server />{uiText("添加 SSH 机器", "Add SSH machine")}</button>
    <button type="button" className="toolbar-item mobile-workspace" onClick={workspace}>
      <Laptop />{uiText("远程工作区", "Remote workspace")}
    </button>
    <button type="button" className="toolbar-item" onClick={sync} data-update={update}>
      <QrCode />{update ? uiText("更新 Happiest", "Update Happiest") : welcome ? uiText("扫码配对 Mac", "Pair with Mac") : uiText("同步与更新", "Sync and updates")}
    </button>
  </>;
  if (!welcome) return actions;
  return <section className="mobile-welcome">
    <img src="/happiest.svg" width="48" height="48" alt="Happiest" />
    <h3>{uiText("连接第一台机器", "Connect your first machine")}</h3>
    {account && <p>{uiText("直连一台机器，或配对 Happiest Server 访问整个工作区。", "Connect to a machine or pair with Happiest Server to access your whole workspace.")}</p>}
    <div>{actions}</div>
  </section>;
}

export function MobileTerminalMenu({ busy, settings, details, end, close }: {
  busy: boolean; settings: Tap; details?: Tap; end?: Tap; close?: Tap;
}) {
  const menu = useToolbarPanel();
  const label = uiText("会话操作", "Session actions");
  return <>
    <button type="button" className="icon-button terminal-more" {...menu.button} aria-label={label}><Ellipsis /></button>
    <div {...menu.panel} className="toolbar-panel terminal-menu" role="group" aria-label={label}>
      {details && <button type="button" className="toolbar-item" disabled={busy} onClick={details}>
        <Info />{uiText("会话详情", "Session details")}</button>}
      <button type="button" className="toolbar-item" onClick={settings}><Settings />{uiText("设置", "Settings")}</button>
      {(end || close) && <button type="button" className="toolbar-item" disabled={busy} onClick={end ?? close}>
        <LogOut />{end ? uiText("结束并移除会话", "End and remove session") : uiText("退出临时终端", "Close temporary terminal")}</button>}
    </div>
  </>;
}

const phoneKeys = [
  ["Esc", "\x1b"], ["Tab", "\t"], ["↑", "\x1b[A"], ["↓", "\x1b[B"],
  ["←", "\x1b[D"], ["→", "\x1b[C"], ["Ctrl+C", "\x03"], ["Ctrl+D", "\x04"],
];

export function MobileKeys({ writable, type, bottom, send }: {
  writable: boolean; type: Tap; bottom: Tap; send: (value: string) => void;
}) {
  return <div className="mobile terminal-keys" aria-label={uiText("终端快捷键", "Terminal shortcuts")}>
    <div className="terminal-key-list">
      <button type="button" aria-label={uiText("打开软键盘", "Open on-screen keyboard")} disabled={!writable} onClick={type}><Keyboard /></button>
      <button type="button" aria-label={uiText("返回终端底部", "Scroll to terminal bottom")} title={uiText("返回终端底部", "Scroll to terminal bottom")}
        onClick={bottom}><ArrowDownToLine aria-hidden="true" /></button>
      {phoneKeys.map(([label, value]) => <button key={label} disabled={!writable} onPointerDown={event => event.preventDefault()}
        onClick={() => send(value)}>{label}</button>)}
    </div>
  </div>;
}
