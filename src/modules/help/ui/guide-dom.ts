/**
 * Finding a guide's controls on the page (ADR-105 step 1). Reads the page
 * only; nothing here presses anything.
 */

/** On screen and usable: it has a size and is not in a folded or covered part of the page. */
export function isShown(el: Element): boolean {
  if (el.closest("[inert]")) return false;
  const box = el.getBoundingClientRect();
  return box.width > 0 && box.height > 0;
}

/** The first shown control with this guide name. */
export function findTarget(id: string): HTMLElement | null {
  const all = document.querySelectorAll<HTMLElement>(`[data-guide="${CSS.escape(id)}"]`);
  return [...all].find(isShown) ?? null;
}

/** The menu link to a page, or its folded section's button when the link is folded away. */
export function findMenuLink(href: string): HTMLElement | null {
  const links = [...document.querySelectorAll<HTMLAnchorElement>("nav a[href]")].filter(
    (a) => a.pathname === href,
  );
  const link = links.find(isShown);
  if (link) return link;
  for (const folded of links) {
    const section = folded
      .closest("[data-section]")
      ?.querySelector<HTMLElement>("button[aria-expanded]");
    if (section && isShown(section)) return section;
  }
  return null;
}

/** What the cursor points at inside a target: a table's first row, a field's input. */
export function pointOf(target: HTMLElement): HTMLElement {
  if (target.matches("a, button")) return target;
  const inner = target.querySelectorAll<HTMLElement>(
    'tbody a[href], li a[href], input, textarea, [role="combobox"], [role="radio"], button',
  );
  return [...inner].find((el) => isShown(el) && el.getBoundingClientRect().width > 4) ?? target;
}

/** The field to type in, for a step that asks to fill something in. */
export function fieldOf(target: HTMLElement): HTMLElement | null {
  return target.querySelector<HTMLElement>(
    'input:not([type="hidden"]):not([aria-hidden="true"]), textarea, [role="combobox"], button',
  );
}

/** The person has the control's own list or calendar open: nothing of the guide may cover it. */
export function isChoosing(target: HTMLElement): boolean {
  return (
    target.querySelector(':is([role="combobox"], [aria-haspopup])[aria-expanded="true"]') !== null
  );
}
