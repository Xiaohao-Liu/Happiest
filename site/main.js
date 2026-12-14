const byId = (id) => document.getElementById(id);
const root = document.documentElement;
const theme = byId("theme");
function reflectTheme() {
  theme.setAttribute("aria-pressed", root.classList.contains("light"));
}
reflectTheme();
theme.onclick = () => {
  const light = root.classList.toggle("light");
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
