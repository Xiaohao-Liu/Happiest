import { ArrowRight, Server, Settings2, Unlink } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { AgentLogo } from "./agent-logo";
import { ChoiceRow } from "./setting-controls";
import type { Agent } from "./agents";
import { createsTiedCycle, type TiedMember, type TiedRoute } from "./tied-sessions";
import type { TiedBriefingState, TiedHost } from "./tied-exchange";
import { hostStatusText } from "./tied-hosts";
import { uiText } from "./ui-language";
import type { BridgePeer } from "./tied-bridge";

type Node = TiedMember & { title: string; agent?: Agent; briefing?: TiedBriefingState };
const memberLabel = (member: Node) => member.role.trim() || member.title;

function briefingLabel(state?: TiedBriefingState) {
  if (state === "loaded") return uiText("已加载", "Loaded");
  if (state === "codexTrust") return uiText("待信任 · /hooks", "Awaiting trust · /hooks");
  return state === "unloaded" ? uiText("未加载", "Not loaded") : uiText("状态未知", "Status unknown");
}
type Selection = { node: string } | { route: TiedRoute } | { host: string };

const nodeWidth = 108;
const maxNodeWidth = 168;
const nodeHeight = 50;
const columnGap = 10;
const rowGap = 42;
const gutter = 12;
const hostHeight = 40;
const hostGap = 40;

export function TiedGraph({ members, routes, onRoutes, setRole, remove, busy, memberAction, memberPicker, briefingAction, hosts = [], openHosts, bridges = [], openBridges, organize, preview }: {
  members: Node[];
  routes?: TiedRoute[];
  onRoutes: (routes: TiedRoute[] | undefined) => void;
  setRole: (key: string, role: string) => void;
  remove: (key: string) => void;
  busy: boolean;
  memberAction?: ReactNode;
  memberPicker?: ReactNode;
  briefingAction: (key: string) => ReactNode;
  hosts?: TiedHost[];
  openHosts?: () => void;
  bridges?: BridgePeer[];
  openBridges?: () => void;
  /** Directed mode only: the Monitor organize control, shown above the canvas. */
  organize?: ReactNode;
  /** Monitor's suggested routes, drawn instead of the current ones while previewing. */
  preview?: (TiedRoute & { why?: string })[];
}) {
  const arrowId = useId();
  const [selection, select] = useState<Selection | null>(null);
  const [from, setFrom] = useState("");
  const [message, setMessage] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(0);
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setAvailable(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const edges: (TiedRoute & { why?: string })[] = (routes !== undefined && preview) || routes || [];
  const existing = new Set((routes ?? []).map(({ from, to }) => from + ">" + to));
  const levels = new Map(members.map(({ key }) => [key, 0]));
  for (let step = 0; step < members.length; step++) {
    let changed = false;
    for (const edge of edges) {
      const level = (levels.get(edge.from) ?? 0) + 1;
      if (level <= (levels.get(edge.to) ?? 0)) continue;
      levels.set(edge.to, level);
      changed = true;
    }
    if (!changed) break;
  }
  const layers = new Map<number, Node[]>();
  for (const member of members) {
    const level = levels.get(member.key) ?? 0;
    layers.set(level, [...(layers.get(level) ?? []), member]);
  }
  // Chains (more levels than members per level) read left to right so they fill the wide canvas; other shapes
  // stay top to bottom. Nodes widen up to maxNodeWidth and every row or column spreads across the space.
  const lastLevel = Math.max(0, ...layers.keys());
  const widest = Math.max(1, ...[...layers.values()].map((layer) => layer.length));
  const horizontal = routes !== undefined && lastLevel + 1 > widest;
  // Open collaboration wraps members into balanced rows that fit the canvas.
  const fit = available ? Math.max(2, Math.floor((available - gutter * 2 + columnGap) / (nodeWidth + columnGap))) : members.length;
  const openRows = routes === undefined ? Math.ceil(members.length / Math.min(fit, members.length)) : 1;
  const perRow = Math.ceil(members.length / openRows);
  const rows = routes === undefined
    ? Array.from({ length: openRows }, (_, row) => members.slice(row * perRow, (row + 1) * perRow))
    : [];
  const columns = Math.max(1, hosts.length, bridges.length, horizontal ? lastLevel + 1 : routes === undefined ? perRow : widest);
  const gap = horizontal ? 56 : columnGap; // Room for arrows between columns.
  const width = Math.max(available, columns * (nodeWidth + gap) - gap + gutter * 2);
  const nodeW = Math.max(nodeWidth, Math.min(maxNodeWidth, (width - gutter * 2 - (columns - 1) * gap) / columns));
  const spread = (count: number, index: number) => gutter + (width - gutter * 2) / count * (index + 0.5);
  const span = (route: TiedRoute) => (levels.get(route.to) ?? 0) - (levels.get(route.from) ?? 0);
  const skips = edges.filter((route) => span(route) > 1);
  const top = gutter + (horizontal && skips.length ? 16 + Math.min(skips.length - 1, 2) * 6 : 0);
  const stackGap = 14;
  const locations = new Map<string, { x: number; y: number }>();
  const openGap = 26;
  rows.forEach((row, r) => row.forEach(({ key }, i) =>
    locations.set(key, { x: spread(row.length, i) - nodeW / 2, y: top + r * (nodeHeight + openGap) })));
  if (!rows.length) for (const [level, layer] of layers) {
    layer.forEach(({ key }, i) => locations.set(key, horizontal
      ? { x: spread(lastLevel + 1, level) - nodeW / 2,
          y: top + (widest - layer.length) * (nodeHeight + stackGap) / 2 + i * (nodeHeight + stackGap) }
      : { x: spread(layer.length, i) - nodeW / 2, y: top + level * (nodeHeight + rowGap) }));
  }
  const membersBottom = Math.max(top + nodeHeight, ...[...locations.values()].map(({ y }) => y + nodeHeight));
  const hostTop = membersBottom + hostGap;
  const externalTop = (hosts.length ? hostTop + hostHeight : membersBottom) + hostGap;
  const height = bridges.length ? externalTop + hostHeight + gutter : hosts.length ? hostTop + hostHeight + gutter : membersBottom + gutter;
  // Hosts sit in their own row under the members; one shared bus shows that every member can reach every host.
  const hostCenters = hosts.map((_, i) => spread(hosts.length, i));
  const lowest = (horizontal ? [...layers.values()].map((layer) => layer[layer.length - 1]!)
    : rows.length ? rows[rows.length - 1]! : layers.get(lastLevel) ?? [])
    .map(({ key }) => ({ x: locations.get(key)!.x + nodeW / 2, y: locations.get(key)!.y + nodeHeight }));
  const busY = membersBottom + hostGap / 2;
  const busEnds = [...hostCenters, ...lowest.map(({ x }) => x)];
  const hostLinks = hosts.length ? [
    ...lowest.map(({ x, y }) => `M ${x} ${y} L ${x} ${busY}`),
    `M ${Math.min(...busEnds)} ${busY} L ${Math.max(...busEnds)} ${busY}`,
    ...hostCenters.map((x) => `M ${x} ${busY} L ${x} ${hostTop}`),
  ] : [];

  // In open mode a faint shared line runs through every row, joined down the middle: everyone can reach everyone.
  const openLinks = rows.length && members.length > 1 ? [
    ...rows.filter((row) => row.length > 1).map((row) => {
      const y = locations.get(row[0]!.key)!.y + nodeHeight / 2;
      return `M ${locations.get(row[0]!.key)!.x + nodeW / 2} ${y} L ${locations.get(row[row.length - 1]!.key)!.x + nodeW / 2} ${y}`;
    }),
    ...rows.slice(1).map((_, r) => `M ${width / 2} ${top + r * (nodeHeight + openGap) + nodeHeight / 2} L ${width / 2} ${top + (r + 1) * (nodeHeight + openGap) + nodeHeight / 2}`),
  ] : [];

  function edgePath(route: TiedRoute) {
    const start = locations.get(route.from);
    const end = locations.get(route.to);
    if (!start || !end) return null;
    const lane = skips.indexOf(route) % 3 * 6;
    if (horizontal) {
      if (span(route) > 1) {
        // Arc over the nodes it skips.
        const y = top - 10 - lane;
        const x1 = start.x + nodeW * 0.72;
        const x2 = end.x + nodeW * 0.28;
        return `M ${x1} ${start.y} C ${x1} ${y}, ${x1} ${y}, ${x1 + 16} ${y} L ${x2 - 16} ${y} C ${x2} ${y}, ${x2} ${y}, ${x2} ${end.y - 4}`;
      }
      const x1 = start.x + nodeW;
      const x2 = end.x - 4;
      const y1 = start.y + nodeHeight / 2;
      const y2 = end.y + nodeHeight / 2;
      const middle = (x1 + x2) / 2;
      return `M ${x1} ${y1} C ${middle} ${y1}, ${middle} ${y2}, ${x2} ${y2}`;
    }
    const x1 = start.x + nodeW / 2;
    const x2 = end.x + nodeW / 2;
    const y1 = start.y + nodeHeight;
    const y2 = end.y - 4;
    if (span(route) > 1) {
      // Pass beside the skipped nodes instead of running to the far edge of the canvas.
      const from = levels.get(route.from) ?? 0;
      const to = levels.get(route.to) ?? 0;
      const right = Math.max(x1, x2, ...members.filter(({ key }) => (levels.get(key) ?? 0) > from && (levels.get(key) ?? 0) < to)
        .map(({ key }) => locations.get(key)!.x + nodeW));
      const x = Math.min(width - 4, right + 14 + lane);
      return `M ${x1} ${y1} C ${x1} ${y1 + 15}, ${x} ${y1 + 14}, ${x} ${y1 + 28} L ${x} ${y2 - 24} C ${x} ${y2 - 10}, ${x2 + 12} ${y2 - 14}, ${x2} ${y2}`;
    }
    const middle = (y1 + y2) / 2;
    const approach = Math.max(-14, Math.min(14, (x2 - x1) * 0.2));
    return `M ${x1} ${y1} C ${x1} ${middle}, ${x2 - approach} ${middle}, ${x2} ${y2}`;
  }
  const selectedHost = selection && "host" in selection ? hosts.find(({ name }) => name === selection.host) : undefined;
  const label = (key: string) => {
    const member = members.find((item) => item.key === key);
    return member ? memberLabel(member) : key;
  };
  const title = (key: string) => members.find((member) => member.key === key)?.title ?? key;
  const previewing = routes !== undefined && preview !== undefined;
  const selectedNode = selection && "node" in selection ? members.find((member) => member.key === selection.node) : undefined;
  const selectedRoute = selection && "route" in selection ? edges.find(({ from, to }) => from === selection.route.from && to === selection.route.to) : undefined;

  function choose(node: string) {
    setMessage("");
    if (previewing) { select({ node }); setFrom(""); return; }
    if (!from || from === node) {
      select({ node });
      setFrom("");
      return;
    }
    const route = { from, to: node };
    if (createsTiedCycle(edges, from, node)) {
      setMessage(uiText("这条连接会形成循环，请选择其他目标。", "This connection would form a cycle. Select another target."));
      return;
    }
    if (!edges.some((edge) => edge.from === from && edge.to === node)) onRoutes([...edges, route]);
    select({ route });
    setFrom("");
  }

  function chooseRoute(route: TiedRoute) {
    if (busy) return;
    select({ route });
    setFrom("");
    setMessage("");
  }

  return <>
    <section className="tied-graph-section" aria-label={uiText("协作画布", "Collaboration canvas")}>
      <header className="tied-card-heading">
        <h3>{uiText("协作画布", "Collaboration canvas")}</h3>
        {memberAction}
      </header>
      <ChoiceRow label={uiText("协作方式", "Collaboration mode")}
        value={routes === undefined ? "open" : "directed"}
        options={{ open: uiText("自由协作", "Open collaboration"), directed: uiText("定向协作", "Directed collaboration") }}
        change={(mode) => {
          if (mode === "directed") {
            if (routes === undefined) onRoutes([]);
          } else {
            onRoutes(undefined);
            setFrom("");
            select(null);
            setMessage("");
          }
        }} />
      {memberPicker}
      {routes !== undefined && organize}
    <div className="tied-graph-scroll" ref={scroller} data-preview={previewing || undefined}>
      <div className="tied-graph" style={{ width, height }}>
        <svg className="tied-graph-edges" width={width} height={height}>
          <defs><marker id={arrowId} viewBox="0 0 7 7" refX="6" refY="3.5"
            markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto">
            <path d="M1 1 L6 3.5 L1 6" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" />
          </marker></defs>
          {openLinks.map((d) => <path key={d} className="tied-graph-open-link" d={d} />)}
          {hostLinks.map((d) => <path key={d} className="tied-graph-host-link" d={d} />)}
          {bridges.map((bridge, i) => {
            const x = spread(bridges.length, i), y = externalTop - hostGap / 2;
            return <path key={bridge.id} className="tied-graph-host-link" d={`M ${width/2} ${y-9} V ${y} H ${x} V ${externalTop}`} />;
          })}
          {edges.map((route) => {
            const d = edgePath(route);
            if (!d) return null;
            if (previewing) return <g key={JSON.stringify([route.from, route.to])} className="tied-graph-edge"
              data-change={existing.has(route.from + ">" + route.to) ? "kept" : "added"}>
              <title>{title(route.from)} → {title(route.to)}{route.why ? " · " + route.why : ""}</title>
              <path className="tied-graph-edge-line" d={d} markerEnd={`url(#${arrowId})`} />
            </g>;
            return <g key={JSON.stringify([route.from,route.to])} className="tied-graph-edge" data-selected={selectedRoute === route}
              role="button" tabIndex={busy ? -1 : 0}
              aria-label={label(route.from) + " → " + label(route.to)}
              onClick={() => chooseRoute(route)} onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") { event.preventDefault(); chooseRoute(route); }
              }}>
              <title>{title(route.from)} → {title(route.to)}</title>
              <path className="tied-graph-edge-line" d={d} markerEnd={`url(#${arrowId})`} />
              <path className="tied-graph-edge-hit" d={d} />
            </g>;
          })}
        </svg>
        {members.map((member) => {
          const point = locations.get(member.key)!;
          return <button type="button" key={member.key} className="tied-graph-node"
            aria-pressed={selectedNode?.key === member.key} data-source={from === member.key}
            title={[member.title, briefingLabel(member.briefing)].join(" · ")}
            aria-label={[memberLabel(member), briefingLabel(member.briefing)].join(" · ")}
            style={{ left: point.x, top: point.y, width: nodeW, height: nodeHeight }}
            onClick={() => choose(member.key)}>
            {member.agent && <AgentLogo agent={member.agent} />}
            <span className="tied-graph-node-label"><strong>{memberLabel(member)}</strong>{member.role.trim() && <small>{member.title}</small>}</span>
            <span className="tied-briefing-dot" data-state={member.briefing ?? "unknown"} aria-hidden="true" />
          </button>;
        })}
        {hosts.map((host, i) => <button type="button" key={host.name} className="tied-graph-node tied-graph-host"
          data-status={host.status ?? "unknown"} aria-pressed={selectedHost?.name === host.name}
          title={[host.command, hostStatusText(host.status), host.note].filter(Boolean).join(" · ")}
          aria-label={[uiText("远程主机", "Remote host"), host.name, hostStatusText(host.status)].join(" · ")}
          style={{ left: hostCenters[i]! - nodeW / 2, top: hostTop, width: nodeW, height: hostHeight }}
          onClick={() => { select({ host: host.name }); setFrom(""); setMessage(""); }}>
          <Server aria-hidden="true" />
          <span className="tied-graph-node-label"><strong>{host.name}</strong>{host.note && <small>{host.note}</small>}</span>
          <span className="tied-graph-host-dot" aria-hidden="true" />
        </button>)}
        {bridges.map(({ id, name, role }, i) => <button type="button" key={id} className="tied-graph-node tied-graph-host"
          title={`@${name} · ${role}`} style={{ left: spread(bridges.length, i) - nodeW / 2, top: externalTop, width: nodeW, height: hostHeight }}
          onClick={openBridges}><ArrowRight aria-hidden="true" /><span className="tied-graph-node-label"><strong>@{name}</strong><small>{role}</small></span></button>)}
      </div>
    </div>
      <div className="tied-graph-caption">
        {previewing ? <span role="status">{uiText("正在预览 Monitor 的建议：绿色虚线是新增连线。", "Previewing Monitor's suggestion: green dashes are new routes.")}</span> : from ? <>
          <span role="status">{uiText("选择目标会话", "Select a destination session")}</span>
          <button type="button" className="text-button" onClick={() => { setFrom(""); setMessage(""); }}>{uiText("取消连线", "Cancel connection")}</button>
        </> : <span>{routes === undefined
          ? uiText("成员可以向组内任何成员提出任务。", "Members can propose tasks to anyone in the group.")
          : uiText("箭头指向可以接收任务的成员。", "Arrows point to members who can receive tasks.")}
          {hosts.length > 0 && uiText(" 下方是全组都能访问的远程主机。", " Hosts below are reachable by every member.")}</span>}
      </div>
      {message && <p className="form-error tied-graph-error" role="alert">{message}</p>}
    </section>
    {selectedNode && <section className="tied-graph-properties" aria-label={uiText("成员设置", "Member settings")}>
      <h3 title={selectedNode.title}>{memberLabel(selectedNode)}</h3>
      <div className="tied-briefing-properties">
        <div className="settings-row">
          <span className="tied-briefing-label"><span className="tied-briefing-dot" data-state={selectedNode.briefing ?? "unknown"} aria-hidden="true" />
            {uiText("协作说明", "Briefing")} · {briefingLabel(selectedNode.briefing)}</span>
          {briefingAction(selectedNode.key)}
        </div>
        <p className="tied-settings-note">{selectedNode.briefing === "loaded"
          ? uiText("当前会话已通过 Hook 加载这份说明。", "The session loaded this briefing through a hook.")
          : selectedNode.briefing === "codexTrust"
            ? uiText("在目标 Codex 会话运行 /hooks，信任 Happiest 的 Hook，再提交一条新指令。也可以复制说明并粘贴到该会话。", "In the target Codex session, run /hooks, trust the Happiest hooks, and submit a new prompt. You can also copy and paste the briefing.")
            : selectedNode.briefing === "unloaded"
              ? uiText("在目标会话提交一条新指令以触发 Hook。若仍未加载，可复制说明并手动粘贴。", "Submit a new prompt in the target session to trigger its hook. If it stays unloaded, copy and paste the briefing.")
              : uiText("连接这台机器后可检查加载状态。", "Connect to this machine to check the loading status.")}</p>
      </div>
      <label className="settings-row tied-setting-input"><span>{uiText("角色", "Role")}</span>
        <input maxLength={80} aria-label={selectedNode.title + " · " + uiText("角色", "Role")}
          placeholder={uiText("例如评审、实现、测试", "Reviewer, implementer, tester")}
          value={selectedNode.role} onChange={(event) => setRole(selectedNode.key, event.target.value)} /></label>
      {(routes !== undefined || members.length > 2) && <div className="settings-row tied-graph-actions">
        {routes !== undefined && !previewing && <button type="button" className="compact" onClick={() => { setMessage(""); setFrom(selectedNode.key); }}>
          <ArrowRight aria-hidden="true" />{uiText("从此成员连线", "Connect from this member")}
        </button>}
        {members.length > 2 && <button type="button" className="text-button" onClick={() => { remove(selectedNode.key); select(null); setFrom(""); setMessage(""); }}>
          <Unlink aria-hidden="true" />{uiText("移出组", "Remove member")}
        </button>}
      </div>}
    </section>}
    {selectedHost && <section className="tied-graph-properties" aria-label={uiText("远程主机", "Remote host")}>
      <h3 title={selectedHost.command}>{selectedHost.name}</h3>
      <div className="settings-row tied-graph-host-properties" data-status={selectedHost.status ?? "unknown"}>
        <span className="tied-briefing-label"><span className="tied-graph-host-dot" aria-hidden="true" />{hostStatusText(selectedHost.status)}</span>
        <code>{selectedHost.command}</code>
      </div>
      {selectedHost.note && <p className="tied-settings-note">{selectedHost.note}</p>}
      {openHosts && <div className="settings-row tied-graph-actions">
        <button type="button" className="compact" onClick={openHosts}><Settings2 aria-hidden="true" />{uiText("在远程主机页管理", "Manage in Remote hosts")}</button>
      </div>}
    </section>}
    {selectedRoute && !previewing && <section className="tied-graph-properties" aria-label={uiText("连接设置", "Connection settings")}>
      <h3 title={title(selectedRoute.from) + " → " + title(selectedRoute.to)}>{label(selectedRoute.from)} → {label(selectedRoute.to)}</h3>
      <div className="settings-row tied-graph-actions">
        <button type="button" className="text-button" onClick={() => { onRoutes(edges.filter((edge) => edge !== selectedRoute)); select(null); }}>
          <Unlink aria-hidden="true" />{uiText("断开连线", "Disconnect")}
        </button>
      </div>
    </section>}
  </>;
}
