// Scroll-linked motion (Max 2026-12-14: the site should feel "live" as you scroll,
// premium, nothing too fancy). One rAF loop, only transform/opacity/CSS variables,
// and only for elements near the viewport. Nothing here runs under reduced motion.
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;

/** 0 when the element's top meets the viewport bottom, 1 when its bottom leaves the top. */
function travel(el: Element): number {
  const r = el.getBoundingClientRect();
  const h = window.innerHeight;
  return Math.min(1, Math.max(0, (h - r.top) / (h + r.height)));
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Wraps each word of an element's text in spans, keeping inner elements' classes. */
function splitWords(el: HTMLElement, mask: boolean): HTMLElement[] {
  const words: HTMLElement[] = [];
  const walk = (node: Node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        const frag = document.createDocumentFragment();
        for (const part of (child.textContent ?? "").split(/(\s+)/)) {
          if (!part) continue;
          if (/^\s+$/.test(part)) {
            frag.append(part);
            continue;
          }
          const w = document.createElement("span");
          w.className = "w";
          if (mask) {
            const inner = document.createElement("span");
            inner.textContent = part;
            w.append(inner);
          } else w.textContent = part;
          w.style.setProperty("--i", String(words.length));
          words.push(w);
          frag.append(w);
        }
        child.replaceWith(frag);
      } else if (child.nodeType === Node.ELEMENT_NODE) walk(child);
    }
  };
  walk(el);
  el.classList.add(mask ? "split-rise" : "split-scrub");
  return words;
}

type Scrub = { el: HTMLElement; run: (p: number) => void; on: boolean };

function scrubbers(): Scrub[] {
  const list: Scrub[] = [];
  const add = (el: HTMLElement | null, run: (p: number) => void) => {
    if (el) list.push({ el, run, on: false });
  };

  // Hero: the copy drifts up and fades as the page scrolls away from it.
  const hero = document.querySelector<HTMLElement>(".hero-photo");
  const body = hero?.querySelector<HTMLElement>(".hp-body") ?? null;
  const facts = hero?.querySelector<HTMLElement>(".hp-facts") ?? null;
  add(hero, () => {
    if (!hero) return;
    const k = clamp01(window.scrollY / hero.offsetHeight);
    if (body) {
      body.style.translate = `0 ${Math.round(k * -90)}px`;
      body.style.opacity = String(1 - k * 1.3);
    }
    if (facts) facts.style.opacity = String(1 - k * 1.6);
    hero.style.setProperty("--hk", k.toFixed(3));
  });

  // Statement line: words light up one by one as it scrolls through the screen.
  for (const line of document.querySelectorAll<HTMLElement>(".big-line")) {
    const words = splitWords(line, false);
    add(line, (p) => {
      const lit = clamp01((p - 0.18) / 0.4) * words.length;
      words.forEach((w, i) => w.style.setProperty("--lit", clamp01(lit - i).toFixed(2)));
    });
  }

  // Photos drift inside their frames (parallax). Card photos sit in a clipping card;
  // the bento photo is its own frame, so it pans its focal point instead.
  for (const img of document.querySelectorAll<HTMLElement>(".card img")) {
    add(img, (p) => (img.style.translate = `0 ${((0.5 - p) * 14).toFixed(2)}%`));
  }
  for (const img of document.querySelectorAll<HTMLElement>(".t-a .art")) {
    add(img, (p) => (img.style.objectPosition = `50% ${(15 + p * 70).toFixed(1)}%`));
  }

  // Servicing steps: a line draws across and lights each number in turn.
  const steps = document.querySelector<HTMLElement>(".steps");
  const nums = Array.from(document.querySelectorAll<HTMLElement>(".step .n"));
  add(steps, (p) => {
    if (!steps) return;
    const k = clamp01((p - 0.2) / 0.35);
    steps.style.setProperty("--sp", k.toFixed(3));
    nums.forEach((n, i) => n.classList.toggle("lit", k >= i / Math.max(1, nums.length - 1) - 0.01));
  });

  // Contacts box grows to full width as it arrives.
  const box = document.querySelector<HTMLElement>(".final .box");
  add(box, (p) => box && box.style.setProperty("--bk", clamp01(p / 0.45).toFixed(3)));

  return list;
}

/** A band of words that drifts, and speeds up and turns with the scroll. */
function marquee(): (dy: number) => void {
  const track = document.querySelector<HTMLElement>(".mq-track");
  if (!track) return () => undefined;
  let x = 0;
  let dir = -1;
  let boost = 0;
  let last = performance.now();
  const tick = (t: number) => {
    const dt = Math.min(64, t - last);
    last = t;
    boost *= 0.92;
    x += dir * (0.035 + boost) * dt;
    const half = track.scrollWidth / 2;
    if (half > 0) x = ((x % half) - half) % half;
    track.style.transform = `translate3d(${x.toFixed(1)}px,0,0)`;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return (dy) => {
    if (dy !== 0) dir = dy > 0 ? -1 : 1;
    boost = Math.min(1.2, boost + Math.abs(dy) * 0.004);
  };
}

/** Tiles tilt a little toward the pointer and catch a soft highlight. */
function tilt() {
  if (!finePointer) return;
  for (const tile of document.querySelectorAll<HTMLElement>(".tile, .step")) {
    tile.addEventListener("pointermove", (e) => {
      const r = tile.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      const y = (e.clientY - r.top) / r.height;
      tile.style.setProperty("--rx", `${((0.5 - y) * 4).toFixed(2)}deg`);
      tile.style.setProperty("--ry", `${((x - 0.5) * 5).toFixed(2)}deg`);
      tile.style.setProperty("--mx", `${(x * 100).toFixed(1)}%`);
      tile.style.setProperty("--my", `${(y * 100).toFixed(1)}%`);
    });
    tile.addEventListener("pointerleave", () => {
      tile.style.setProperty("--rx", "0deg");
      tile.style.setProperty("--ry", "0deg");
    });
  }
}

export function initMotion() {
  // Section titles rise word by word when revealed (pure CSS after the split).
  for (const h of document.querySelectorAll<HTMLElement>(".section h2, .ask h2, .final h2"))
    splitWords(h, true);
  document
    .querySelectorAll<HTMLElement>(".rail .card")
    .forEach((c, i) => c.style.setProperty("--i", String(i)));
  if (reduced) return;

  const list = scrubbers();
  const near = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const s = list.find((x) => x.el === e.target);
        if (s) s.on = e.isIntersecting;
      }
      queue();
    },
    { rootMargin: "25% 0px" },
  );
  list.forEach((s) => near.observe(s.el));

  const nudge = marquee();
  let lastY = window.scrollY;
  let queued = false;
  const frame = () => {
    queued = false;
    const y = window.scrollY;
    nudge(y - lastY);
    lastY = y;
    for (const s of list) if (s.on) s.run(travel(s.el));
  };
  function queue() {
    if (!queued) {
      queued = true;
      requestAnimationFrame(frame);
    }
  }
  window.addEventListener("scroll", queue, { passive: true });
  window.addEventListener("resize", queue);
  queue();
  tilt();
}
