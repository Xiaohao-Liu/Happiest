#!/usr/bin/env node
// A user-space TCP proxy that makes a link slow for weak-network tests (T-10). It never touches the system network:
// put it in front of an isolated SSH fixture or a test Happiest host and point the client at its port.
//
//   node scripts/weak-net-proxy.mjs --listen 42322 --target 127.0.0.1:42222 --rtt 300 --jitter 40 --loss 2 \
//        --rate 1000 --outage-every 40 --outage 3-10 [--seed 7] [--control 42399]
//
// rtt and jitter are in milliseconds, loss in percent, rate in kbit/s per direction (0 = unlimited), outages in
// seconds. A TCP proxy cannot drop segments, so loss is modelled by what a dropped segment costs a TCP stream: the
// segment and everything behind it arrive one retransmission timeout later (max(200 ms, 2×RTT)). The bottleneck queue
// holds about 250 ms of data; a full queue stops reading from the sender, as a real router would push back.
// With --control, `curl localhost:PORT/set?rtt=600&loss=1` changes the profile live and `/stats` reports counters.
import net from "node:net";
import http from "node:http";

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, value, index, all) => {
  if (value.startsWith("--")) pairs.push([value.slice(2), all[index + 1]?.startsWith("--") ? "1" : all[index + 1]]);
  return pairs;
}, []));
const number = (value, fallback) => value === undefined ? fallback : Number(value);
const profile = {
  rtt: number(args.rtt, 0), jitter: number(args.jitter, 0), loss: number(args.loss, 0), rate: number(args.rate, 0),
  outageEvery: number(args["outage-every"], 0), outage: (args.outage ?? "3-10").split("-").map(Number),
};
const [targetHost, targetPort] = (args.target ?? "127.0.0.1:22").split(":");
const SEGMENT = 1448;
let seed = number(args.seed, 1) >>> 0 || 1;
const random = () => { seed ^= seed << 13; seed >>>= 0; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0; return seed / 2 ** 32; };
const stats = { connections: 0, bytes: 0, lost: 0, outages: 0 };

// Scheduled outages: the link carries nothing until the outage ends.
let outageUntil = 0;
function scheduleOutage() {
  if (!profile.outageEvery) return;
  setTimeout(() => {
    const [low, high = low] = profile.outage;
    outageUntil = Date.now() + 1000 * (low + random() * (high - low));
    stats.outages++;
    scheduleOutage();
  }, profile.outageEvery * 1000).unref();
}
scheduleOutage();

/** One direction of the link: serialization at the configured rate, propagation delay, jitter, loss and outages.
 * Segments leave one ordered queue, so the byte stream is never reordered. */
function pipe(from, to) {
  const queue = [];
  let departure = 0, arrival = 0, queued = 0, ended = false, timer = null;
  const limit = () => Math.max(32 * 1024, (profile.rate * 1000 / 8) * 0.25);
  const finish = () => { if (ended && !queue.length) to.end(); };
  const drain = () => {
    timer = null;
    const now = Date.now();
    while (queue.length && queue[0].at <= now) {
      const { data } = queue.shift();
      queued -= data.length;
      stats.bytes += data.length;
      if (!to.destroyed) to.write(data);
    }
    if (from.isPaused() && queued < limit() / 2) from.resume();
    if (queue.length) timer = setTimeout(drain, Math.max(1, queue[0].at - now));
    else finish();
  };
  from.on("data", chunk => {
    const now = Date.now();
    const bytesPerMs = profile.rate ? profile.rate / 8 : Infinity;
    for (let offset = 0; offset < chunk.length; offset += SEGMENT) {
      const data = Buffer.from(chunk.subarray(offset, offset + SEGMENT));
      departure = Math.max(departure, now, outageUntil > now ? outageUntil : 0) + data.length / bytesPerMs;
      let at = departure + profile.rtt / 2 + (random() * 2 - 1) * profile.jitter / 2;
      if (random() * 100 < profile.loss) { at += Math.max(200, 2 * profile.rtt); stats.lost++; }
      arrival = Math.max(arrival, at);
      queue.push({ at: arrival, data });
      queued += data.length;
    }
    if (queued > limit()) from.pause();
    if (!timer) timer = setTimeout(drain, Math.max(1, queue[0].at - now));
  });
  from.on("end", () => { ended = true; if (!timer) finish(); });
  from.on("error", () => to.destroy());
}

const server = net.createServer(client => {
  stats.connections++;
  client.setNoDelay(true);
  const upstream = net.connect(Number(targetPort), targetHost, () => upstream.setNoDelay(true));
  pipe(client, upstream);
  pipe(upstream, client);
  client.on("close", () => setTimeout(() => upstream.destroy(), 5000).unref());
  upstream.on("close", () => setTimeout(() => client.destroy(), 5000).unref());
});
server.listen(Number(args.listen ?? 42322), "127.0.0.1", () =>
  console.log(`weak-net proxy 127.0.0.1:${server.address().port} → ${targetHost}:${targetPort} ${JSON.stringify(profile)}`));

if (args.control) http.createServer((request, response) => {
  const url = new URL(request.url, "http://localhost");
  if (url.pathname === "/set") {
    for (const [key, value] of url.searchParams) {
      if (key === "outage") profile.outage = value.split("-").map(Number);
      else if (key in profile) profile[key] = Number(value);
    }
    if (url.searchParams.has("outageNow")) outageUntil = Date.now() + 1000 * Number(url.searchParams.get("outageNow"));
  }
  response.setHeader("content-type", "application/json");
  response.end(JSON.stringify({ profile, stats }));
}).listen(Number(args.control), "127.0.0.1");
