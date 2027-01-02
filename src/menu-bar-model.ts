export type Destination = [string, ...string[]];
type Row = { title: string; target?: Destination; agent?: string; since?: number };
export type Snapshot = { workspace?: { name:string; online:boolean; writable:boolean }; enabled: boolean; numbers: boolean; zh: boolean; running: number; waiting: number; offline: number;
  attention: Row[]; active: Row[]; rooms: Row[]; todo?: Row; limits: Row[] };
type State = {
  sessions: { key: string; title: string; space: string; agent: string; state: string; since: number }[];
  rooms: { group: string; name: string; id: string; count: number; alerts: number; cards: {id: string; title: string}[] }[];
  approvals: { group: string; id: string; from: string; to: string }[];
  todo?: string; quotas: [string, number][]; offline: number; zh: boolean; numbers: boolean; enabled: boolean;
};

function label(s: string, max = 48) {
  const chars = Array.from(s.replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, " ").trim());
  return chars.length <= max ? chars.join("") : chars.slice(0, max - 1).join("") + "…";
}

export function deriveMenu(state: State): Snapshot {
  const { enabled, numbers, zh, offline } = state;
  const attention: Row[] = [], active: Row[] = [], rooms: Row[] = [];
  let waiting = 0, running = 0;
  for (const s of [...state.sessions].sort((a,b) => b.since - a.since || a.key.localeCompare(b.key))) {
    const title = label(s.title, 32) + " · " + label(s.space, 18);
    const target: Destination = ["session", s.key];
    if (s.state === "waiting") {
      if (++waiting <= 8) attention.push({ title: title + (zh ? " · 待确认" : " · Awaiting confirmation"), agent: s.agent, target });
    } else if (s.state === "running" || s.state === "background") {
      if (++running <= 8) active.push({ title: title + (s.state === "background" ? zh ? " · 后台" : " · Background" : zh ? " · 运行" : " · Running"), since: s.since, agent: s.agent, target });
    }
  }
  for (const r of state.rooms) {
    waiting += r.count;
    for (const card of r.cards.slice(0, 8 - attention.length)) attention.push({
      title: "Room · " + label(r.name, 18) + " · " + label(card.title, 38), target: ["room", r.group, r.id, card.id],
    });
    if ((r.count || r.alerts) && rooms.length < 8) rooms.push({
      title: label(r.name, 25) + (zh ? ` · 待决定 ${r.count} · 告警 ${r.alerts}` : ` · Decisions ${r.count} · Alerts ${r.alerts}`), target: ["room", r.group, r.id],
    });
  }
  waiting += state.approvals.length;
  for (const a of state.approvals.slice(0, 8 - attention.length)) attention.push({
    title: "Tied · " + label(a.from, 22) + " → " + label(a.to, 22), target: ["inbox", a.group, a.id],
  });
  const lows = new Map<string, number>();
  for (const [name, percent] of state.quotas) if (Number.isFinite(percent))
    lows.set(name, Math.max(0, Math.min(lows.get(name) ?? 100, percent)));
  return { enabled, numbers, zh, offline, waiting, running, attention, active, rooms,
    todo: state.todo ? { title: label(state.todo), target: ["todos"] } : undefined,
    limits: [...lows].sort().map(([name, value]) => ({ title: (value < 20 ? "⚠ " : "") + name + " · " + Math.floor(value) + "%" })) };
}

// Keep the wire value for a collision-safe equality check.
function fingerprint(text: string) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return hash;
}
export function publisher(write: (snapshot: Snapshot) => Promise<void>, clock = Date.now,
  schedule = setTimeout, cancel = clearTimeout) {
  let sent = "", next = "", at = -Infinity, timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false, pending = false, hash = 0;
  function plan() {
    if (disposed || pending || timer !== undefined || next === sent) return;
    timer = schedule(() => {
      timer = undefined;
      if (disposed || sent === next) return;
      const value = next;
      at = clock();
      pending = true;
      void write(JSON.parse(value)).then(() => { sent = value; }, () => {}).finally(() => {
        pending = false;
        if (next !== value) plan();
      });
    }, Math.max(500, at + 1000 - clock()));
  }
  return { update(snapshot: Snapshot) {
    const serialized = JSON.stringify(snapshot);
    const digest = fingerprint(serialized);
    if (digest === hash && serialized === next && (pending || timer !== undefined || sent === next)) return;
    hash = digest;
    next = serialized;
    plan();
  },
    stop() { disposed = true; if (timer !== undefined) cancel(timer); } };
}
