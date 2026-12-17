const byId = (id) => document.getElementById(id);
const root = document.documentElement;
const theme = byId("theme");
function reflectTheme() {
  theme.setAttribute("aria-pressed", root.classList.contains("light"));
}
reflectTheme();
theme.onclick = () => {
  const light = root.classList.toggle("light");
  root.dataset.theme = light ? "light" : "dark";
  reflectTheme();
  try {
    localStorage.happiestTheme = light ? "light" : "dark";
  } catch {}
};
const menu = byId("menu");
function toggleMenu(open) {
  menu.setAttribute("aria-expanded", open);
  byId("links").classList.toggle("open", open);
  if (open) byId("links").querySelector("a").focus({ preventScroll: true });
}
menu.onclick = () => toggleMenu(menu.getAttribute("aria-expanded") === "false");
document.addEventListener("click", (e) => {
  if (!menu.contains(e.target)) toggleMenu(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && menu.getAttribute("aria-expanded") === "true") {
    toggleMenu(false);
    menu.focus();
  }
});
function preserveAnchor() {
  byId("language").hash = location.hash;
}
preserveAnchor();
window.addEventListener("hashchange", preserveAnchor);

const task = byId("task"),
  approve = byId("approve"),
  reject = byId("reject"),
  enter = byId("enter"),
  reset = byId("reset");
const demo = document.querySelector(".demo"),
  message = demo.querySelector("[role=status]");
function render(state) {
  demo.dataset.state = state;
  const review = state === "review";
  task.readOnly = !review;
  reject.disabled = !review;
  approve.disabled = !review || !task.value.trim();
  enter.disabled = state !== "ready";
  byId("line").textContent = ["ready", "done"].includes(state)
    ? task.value.trim()
    : "";
  message.textContent = message.dataset[state];
}
render("review");
task.oninput = () => {
  approve.disabled = !task.value.trim();
};
approve.onclick = () => {
  render("ready");
  enter.focus({ preventScroll: true });
  enter.scrollIntoView({ block: "nearest" });
};
reject.onclick = () => {
  render("rejected");
  reset.focus({ preventScroll: true });
};
enter.onclick = () => {
  render("done");
  reset.focus({ preventScroll: true });
};
reset.onclick = () => {
  task.value = task.defaultValue;
  render("review");
  task.focus();
};

const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
// Every scripted delay and travel time runs 1.5× faster than its written value.
const pace = 1 / 1.5;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms * pace));

// Runs an async loop only while its element is on screen and the tab is visible.
function whileVisible(el, loop) {
  let seen = false,
    waiters = [];
  const ready = () => seen && !document.hidden;
  const gate = () =>
    ready() ? Promise.resolve() : new Promise((r) => waiters.push(r));
  const wake = () => {
    if (ready()) waiters.splice(0).forEach((r) => r());
  };
  new IntersectionObserver(([e]) => {
    seen = e.isIntersecting;
    wake();
  }).observe(el);
  document.addEventListener("visibilitychange", wake);
  (async () => {
    for (;;) {
      await gate();
      await loop(gate);
    }
  })();
}

// Hero background: the same cloud renderer as Happiest's new-session page.
const sky = document.querySelector(".clouds");
if (sky && window.happiestClouds) window.happiestClouds(sky, sky.querySelector("canvas"));

const reveal = new IntersectionObserver(
  (entries) =>
    entries.forEach((e) => {
      if (e.isIntersecting) {
        e.target.classList.add("in");
        reveal.unobserve(e.target);
      }
    }),
  { rootMargin: "0px 0px -8% 0px" },
);
document.querySelectorAll(".reveal").forEach((el) => reveal.observe(el));

// Hero: agents keep proposing; each card waits for you, gets approved, then sent.
const feed = document.querySelector(".feed");
if (feed) {
  const cards = [...feed.children],
    chips = document.querySelectorAll(".chips [data-agent]"),
    you = document.querySelector(".chips .you");
  const place = (i) =>
    cards.forEach((c, n) => {
      const d = (i - n + cards.length) % cards.length;
      c.className = "toast" + (d < 3 ? " pos" + d : "");
    });
  if (still) {
    place(1);
    cards[0].dataset.state = "sent";
    cards[1].dataset.state = "wait";
  } else {
    let i = 0;
    whileVisible(feed, async (gate) => {
      const card = cards[i];
      card.dataset.state = "wait";
      place(i);
      chips.forEach((c) =>
        c.classList.toggle("on", c.dataset.agent === card.dataset.agent),
      );
      await sleep(1300);
      await gate();
      you.classList.add("on");
      card.dataset.state = "ok";
      await sleep(800);
      you.classList.remove("on");
      card.dataset.state = "sent";
      await sleep(1100);
      i = (i + 1) % cards.length;
    });
  }
}

// Tied: a packet travels between machines through the hub and your inbox.
const map = document.querySelector(".map");
if (map) {
  const svgs = [...map.querySelectorAll("svg")];
  const active = () =>
    svgs.find((s) => s.getBoundingClientRect().width > 0) || svgs[0];
  const steps = [...document.querySelectorAll(".steps li")];
  const setStep = (n) => steps.forEach((s, i) => s.classList.toggle("on", i === n));
  const all = (sel, fn) => svgs.forEach((s) => s.querySelectorAll(sel).forEach(fn));
  const hub = (state) =>
    svgs.forEach((s) => {
      const text = s.querySelector(".status");
      text.textContent = text.dataset[state];
      s.querySelector(".hub").dataset.state = state;
    });
  const ping = (key, on = true) =>
    all(`[data-n="${key}"],[data-f="${key}"]`, (el) => el.classList.toggle("ping", on));
  function travel(key, ms, result) {
    return new Promise((done) => {
      const svg = active();
      const flow = svg.querySelector(`.flow[data-l="${key}"]`),
        packet = svg.querySelector(".packet"),
        len = flow.getTotalLength();
      flow.classList.remove("fade");
      flow.classList.toggle("ok", !!result);
      packet.classList.toggle("ok", !!result);
      flow.style.strokeDasharray = len;
      const start = performance.now();
      ms *= pace;
      const frame = (now) => {
        const t = Math.min(1, (now - start) / ms),
          e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2,
          p = flow.getPointAtLength(len * e);
        flow.style.strokeDashoffset = len * (1 - e);
        packet.setAttribute("cx", p.x);
        packet.setAttribute("cy", p.y);
        if (t < 1) requestAnimationFrame(frame);
        else {
          setTimeout(() => flow.classList.add("fade"), 900 * pace);
          done();
        }
      };
      requestAnimationFrame(frame);
    });
  }
  if (still) {
    all(".flow", (f) => (f.style.strokeDasharray = "none"));
    steps.forEach((s) => s.classList.add("on"));
  } else
    whileVisible(map, async (gate) => {
      hub("idle");
      setStep(0);
      await travel("a1a2", 800);
      ping("a2");
      await travel("a2h", 900);
      ping("a2", false);
      setStep(1);
      hub("wait");
      await sleep(1500);
      await gate();
      hub("ok");
      await sleep(700);
      setStep(2);
      hub("relay");
      ping("B");
      await travel("hb1", 1100);
      setStep(3);
      ping("b1");
      all(".enter", (e) => e.classList.add("show"));
      await sleep(1000);
      all(".enter", (e) => e.classList.remove("show"));
      ping("b1", false);
      await travel("b1b2", 800);
      ping("b2");
      await sleep(500);
      ping("b2", false);
      ping("B", false);
      hub("idle");
      await travel("b2h", 1000, true);
      await travel("ha2", 800, true);
      ping("a2");
      ping("C");
      await travel("hc1", 900, true);
      ping("c1");
      await travel("c1c2", 400, true);
      await sleep(1100);
      ["a2", "c1", "C"].forEach((k) => ping(k, false));
      await sleep(600);
    });
}

// Spaces: load the live workbench when the section comes near, in the site's current theme.
const live = document.querySelector(".live-frame iframe");
if (live) {
  const load = () => {
    live.parentElement.classList.remove("ready");
    const light = root.classList.contains("light");
    live.src = live.dataset.src + "&theme=" + (light ? "light" : "dark");
  };
  addEventListener("message", (e) => {
    if (e.origin === location.origin && e.data === "happiest-demo-ready") {
      live.parentElement.classList.add("ready");
      tell();
    }
  });
  const near = new IntersectionObserver(([e]) => {
    if (!e.isIntersecting) return;
    near.disconnect();
    load();
    theme.addEventListener("click", load);
  }, { rootMargin: "600px 0px" });
  near.observe(live);
  let onScreen = false;
  const tell = () =>
    live.contentWindow?.postMessage(onScreen && !still ? "happiest-demo-play" : "happiest-demo-pause", location.origin);
  new IntersectionObserver(([e]) => {
    onScreen = e.isIntersecting;
    tell();
  }, { threshold: 0.4 }).observe(live);
  live.addEventListener("load", tell);
}

// Plugins: switch on one by one and play each card's small demo.
const grid = document.querySelector(".plugin-grid");
if (grid) {
  const plugs = [...grid.querySelectorAll(".plug:not(.build)")];
  if (still) plugs.forEach((p) => p.classList.add("lit", "on"));
  else {
    let i = 0;
    whileVisible(grid, async () => {
      plugs.forEach((p, n) => p.classList.toggle("lit", n === i));
      plugs[i].classList.add("on");
      await sleep(2400);
      i = (i + 1) % plugs.length;
    });
  }
}
