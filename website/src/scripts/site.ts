// Small progressive enhancements: scroll reveal, count-up, chat demo, menu, rail arrows.
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function countUp(el: HTMLElement) {
  const to = Number(el.dataset.count);
  const plus = "plus" in el.dataset;
  if (reduced || !Number.isFinite(to)) return;
  const from = to > 1000 ? to - 40 : 0;
  const t0 = performance.now();
  const step = (t: number) => {
    const k = Math.min(1, (t - t0) / 1400);
    const v = Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3)));
    el.textContent = `${v}${plus ? "+" : ""}`;
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function playChat(box: HTMLElement) {
  const items = Array.from(box.children) as HTMLElement[];
  if (reduced) return;
  box.classList.add("play");
  items.forEach((el, i) => setTimeout(() => el.classList.add("shown"), 250 + i * 700));
}

function reveal() {
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const el = e.target as HTMLElement;
        el.classList.add("in");
        io.unobserve(el);
        el.querySelectorAll<HTMLElement>("[data-count]").forEach(countUp);
        if (el.matches("[data-chat]")) playChat(el);
      }
    },
    { threshold: 0.05, rootMargin: "0px 0px -5% 0px" },
  );
  document.querySelectorAll(".r, [data-chat]").forEach((el) => io.observe(el));
}

function menu() {
  const btn = document.querySelector<HTMLButtonElement>(".burger");
  const sheet = document.getElementById("sheet");
  if (!btn || !sheet) return;
  const label = btn.querySelector(".sr");
  const set = (open: boolean) => {
    sheet.classList.toggle("open", open);
    btn.setAttribute("aria-expanded", String(open));
    if (label) label.textContent = (open ? btn.dataset.close : btn.dataset.open) ?? "";
  };
  btn.addEventListener("click", () => set(!sheet.classList.contains("open")));
  sheet.addEventListener("click", (e) => {
    if ((e.target as HTMLElement).closest("a")) set(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") set(false);
  });
}

function rail() {
  const r = document.querySelector<HTMLElement>(".rail");
  document
    .querySelectorAll<HTMLButtonElement>("[data-rail]")
    .forEach((b) =>
      b.addEventListener("click", () =>
        r?.scrollBy({ left: Number(b.dataset.rail) * 400, behavior: reduced ? "auto" : "smooth" }),
      ),
    );
}

function fab() {
  const btn = document.querySelector<HTMLElement>(".fab");
  const ask = document.getElementById("ask");
  if (!btn || !ask) return;
  new IntersectionObserver(([e]) => btn.classList.toggle("hide", e.isIntersecting), {
    threshold: 0.2,
  }).observe(ask);
}

export function initSite() {
  reveal();
  menu();
  rail();
  fab();
}
