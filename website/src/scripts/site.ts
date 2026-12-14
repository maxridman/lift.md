// Small progressive enhancements: scroll reveal, count-up, chat demo, menu, rail arrows,
// nav state, scroll progress, hero parallax and staggered grids.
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
        // Once revealed, hover and press respond without the reveal delay.
        setTimeout(() => el.classList.add("settled"), 1300);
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

/** Children of [data-stagger] reveal one after another. */
function stagger() {
  document.querySelectorAll<HTMLElement>("[data-stagger]").forEach((group) => {
    Array.from(group.children).forEach((child, i) => {
      (child as HTMLElement).style.transitionDelay = `${i * 70}ms`;
    });
  });
}

/** One rAF-throttled scroll handler: nav shadow, progress bar, hero parallax. */
function onScroll() {
  const nav = document.querySelector<HTMLElement>(".nav");
  const hero = document.querySelectorAll<HTMLElement>(".hp-img, .hp-video");
  let queued = false;
  const update = () => {
    queued = false;
    const y = window.scrollY;
    const max = document.documentElement.scrollHeight - window.innerHeight;
    nav?.classList.toggle("scrolled", y > 8);
    nav?.style.setProperty("--p", String(max > 0 ? Math.min(1, y / max) : 0));
    if (!reduced && y < window.innerHeight * 1.2)
      hero.forEach((el) => (el.style.translate = `0 ${Math.round(y * 0.25)}px`));
  };
  window.addEventListener(
    "scroll",
    () => {
      if (!queued) {
        queued = true;
        requestAnimationFrame(update);
      }
    },
    { passive: true },
  );
  update();
}

type NetInfo = { saveData?: boolean; effectiveType?: string };

/**
 * Hero background video. The photo stays as the still: the clip loads only when
 * motion is allowed and the visitor is not saving data, fades in once it plays,
 * and pauses while the hero is off screen.
 */
function heroVideo() {
  const video = document.querySelector<HTMLVideoElement>(".hp-video");
  const net = (navigator as Navigator & { connection?: NetInfo }).connection;
  if (!video || reduced || net?.saveData || /2g/.test(net?.effectiveType ?? "")) return;
  for (const entry of (video.dataset.sources ?? "").split(",")) {
    const [src, type] = entry.split("|");
    if (!src || !type) continue;
    const source = document.createElement("source");
    source.src = src;
    source.type = type;
    video.append(source);
  }
  video.addEventListener("playing", () => video.classList.add("playing"), { once: true });
  video.load();
  new IntersectionObserver(([e]) => {
    if (e?.isIntersecting) video.play().catch(() => undefined);
    else video.pause();
  }).observe(video);
}

export function initSite() {
  stagger();
  onScroll();
  heroVideo();
  reveal();
  menu();
  rail();
  fab();
}
