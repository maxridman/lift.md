"use client";

import "driver.js/dist/driver.css";

import { driver, type Driver } from "driver.js";
import { MousePointer2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Link, usePathname } from "@/i18n/navigation";
import { Button, buttonVariants, SAVED_EVENT, useToast } from "@/ui";

import { type HelpGuideView, isFixedPage, returnIndex } from "../engine/guide";
import { routeMatches } from "../engine/match";
import { fieldOf, findMenuLink, findTarget, isChoosing, pointOf } from "./guide-dom";

/** How often the player looks at the page: controls appear, move and go as the person works. */
const LOOK_MS = 200;
/** How long a control may take to appear before the bubble says it is not there. */
const MISSING_MS = 4_000;
/** An optional control is passed over sooner. */
const OPTIONAL_MS = 1_200;
/** The cursor's press before Next opens something. */
const PRESS_MS = 180;

const DIALOG = '[role="dialog"], [role="alertdialog"]';

const DRIVER_ARIA = ["aria-haspopup", "aria-expanded", "aria-controls"];

/** On <html> while a list of the control is open: the bubble, the dimming and the cursor step aside. */
const CHOOSING = "data-guide-choosing";

type Place = "here" | "elsewhere";

/**
 * Plays one guide on the real window: a drawn cursor goes to the control, the
 * rest of the page dims and a bubble shows the written step. Driver.js draws
 * the dimming and places the bubble; what happens next is decided here:
 * Next only opens things and moves on, the person chooses records, fills in
 * fields and presses every button that changes data.
 */
export function GuidePlayer({
  guide,
  index,
  onGo,
  onStop,
}: {
  guide: HelpGuideView;
  index: number;
  onGo: (index: number) => void;
  onStop: () => void;
}) {
  const t = useTranslations("help.guide");
  const locale = useLocale();
  const pathname = usePathname();
  const toast = useToast();
  const step = guide.steps[index]!;
  const next = guide.steps[index + 1];
  const last = !next;
  const place: Place = routeMatches(step.page, pathname) ? "here" : "elsewhere";

  const driverRef = useRef<Driver | null>(null);
  const cursorRef = useRef<HTMLDivElement | null>(null);
  const targetRef = useRef<HTMLElement | null>(null);
  const bodyRef = useRef<HTMLElement | null>(null);
  /** The step whose saving button the person pressed; it is over once the save went through. */
  const pressedRef = useRef<unknown>(null);
  /** The page "Open the Page" was pressed on, until another page is there. */
  const leavingRef = useRef<string | null>(null);
  /** Driver.js's bubble for this step; React fills it in. */
  const [bubble, setBubble] = useState<{ body: HTMLElement; inDialog: boolean } | null>(null);
  const [missing, setMissing] = useState(false);

  const advance = useEffectEvent(() => {
    if (!last) return onGo(index + 1);
    toast.add({ tone: "success", title: t("done") });
    onStop();
  });
  const stop = useEffectEvent(() => onStop());

  // Opening the next step's page finishes this one, whichever way the person got there.
  useEffect(() => {
    if (leavingRef.current === pathname) return;
    leavingRef.current = null;
    if (place === "elsewhere" && next && routeMatches(next.page, pathname)) advance();
    // "Open this page" steps are over once the page is open.
    else if (place === "here" && !step.target) advance();
  }, [place, pathname, next, step]);

  /** Moves the cursor onto the control and keeps the highlight around it. */
  const follow = useCallback(() => {
    const cursor = cursorRef.current;
    const target = targetRef.current;
    if (!cursor) return;
    // Above the bubble's own top layer.
    if (cursor.showPopover && !cursor.matches(":popover-open")) cursor.showPopover();
    cursor.hidden = !target;
    if (!target) return;
    const box = pointOf(target).getBoundingClientRect();
    const x = Math.min(Math.max(box.left + Math.min(box.width / 2, 80), 0), window.innerWidth);
    const y = Math.min(Math.max(box.top + box.height / 2, 0), window.innerHeight);
    cursor.style.transform = `translate(${x}px, ${y}px)`;
  }, []);

  // Looks for the step's control and shows the bubble on it, or says it is missing.
  useEffect(() => {
    // Next can't press a button that is switched off: it counts as not there.
    const usable = (el: HTMLElement | null) =>
      step.kind === "open" && el?.matches(":disabled") ? null : el;
    const onMenu = place === "elsewhere" && isFixedPage(step.page);
    const look = () =>
      place === "here" && step.target
        ? usable(findTarget(step.target))
        : onMenu
          ? findMenuLink(`/${locale}${step.page}`)
          : null;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    /** Since when the control has not been on screen. */
    let since = Date.now();
    let shown: HTMLElement | null | undefined;
    let seen = "";

    const show = (target: HTMLElement | null) => {
      shown = target;
      targetRef.current = target;
      driverRef.current?.destroy();
      cursorRef.current?.hidePopover?.();
      const d = driver({
        animate: !calm,
        allowPageInteraction: true,
        allowKeyboardControl: false,
        allowClose: false,
        overlayOpacity: 0.35,
        focus: "none",
        popoverClass: "guide-bubble",
        stagePadding: 6,
        stageRadius: 8,
      });
      driverRef.current = d;
      // Driver.js marks a control that has none of these as one that opens a dialog, which is
      // wrong for a list or a field. A control's own ones stay.
      const added = target && !DRIVER_ARIA.some((name) => target.hasAttribute(name));
      d.highlight({
        ...(target ? { element: target } : {}),
        onHighlighted: (el) => {
          if (added) for (const name of DRIVER_ARIA) el?.removeAttribute(name);
        },
        popover: {
          // Only so that Driver.js draws a bubble; it would put a title in as HTML.
          title: " ",
          showButtons: [],
          onPopoverRender: (p) => {
            // Driver.js builds the bubble's frame; its content is ours.
            const body = document.createElement("div");
            p.wrapper.replaceChildren(p.arrow, body);
            p.wrapper.setAttribute("aria-label", guide.title);
            p.wrapper.removeAttribute("aria-labelledby");
            p.wrapper.removeAttribute("aria-describedby");
            bodyRef.current = body;
            setBubble({ body, inDialog: target?.closest(DIALOG) != null });
          },
        },
      });
      follow();
    };

    const tick = () => {
      const choosing = targetRef.current !== null && isChoosing(targetRef.current);
      document.documentElement.toggleAttribute(CHOOSING, choosing);
      if (choosing) return;
      // A drawer the person opened hides everything around it from screen readers and the
      // keyboard, the bubble too: draw the bubble again, after the drawer.
      if (bodyRef.current?.closest('[aria-hidden="true"], [inert]')) shown = undefined;
      // A step that is only "open this page" is passed over by the effect above.
      if (place === "here" && !step.target) return;
      const target = look();
      if (target) {
        since = Date.now();
        if (target !== shown) {
          setMissing(false);
          show(target);
        }
        const b = target.getBoundingClientRect();
        const at = [b.left, b.top, b.width, b.height].map(Math.round).join();
        if (at !== seen) {
          seen = at;
          driverRef.current?.refresh();
        }
        follow();
        return;
      }
      const waited = Date.now() - since;
      if (step.optional && place === "here") {
        if (waited > OPTIONAL_MS && !shown) advance();
        return;
      }
      if (shown !== null && (waited > MISSING_MS || place === "elsewhere")) {
        setMissing(place === "here");
        show(null);
      }
    };
    tick();
    const timer = window.setInterval(tick, LOOK_MS);
    const cursor = cursorRef.current;
    return () => {
      window.clearInterval(timer);
      document.documentElement.removeAttribute(CHOOSING);
      driverRef.current?.destroy();
      driverRef.current = null;
      targetRef.current = null;
      bodyRef.current = null;
      cursor?.hidePopover?.();
      setBubble(null);
      setMissing(false);
    };
  }, [guide.title, step, place, locale, follow]);

  // The bubble grew when its content came in: place it again and put the keyboard where it is needed.
  useEffect(() => {
    if (!bubble) return;
    driverRef.current?.refresh();
    const target = targetRef.current;
    const field = step.kind === "fill" && target ? fieldOf(target) : null;
    (field ?? bubble.body.querySelector<HTMLElement>("[data-guide-focus]"))?.focus({
      preventScroll: true,
    });
  }, [bubble, missing, step]);

  // The person's own press of the control moves the guide on.
  useEffect(() => {
    if (place !== "here" || !step.target) return;
    const selector = `[data-guide="${CSS.escape(step.target)}"]`;
    const onClick = (e: MouseEvent) => {
      const control = (e.target as Element | null)?.closest?.<HTMLElement>(selector);
      if (!control || step.kind === "look" || step.kind === "fill") return;
      if (step.kind === "open") return advance();
      // A table row opens a page: the page change moves the guide on.
      if (step.kind === "choose") {
        if (!next || next.page === step.page) advance();
        return;
      }
      pressedRef.current = step;
    };
    // A press alone proves nothing: the form may have an error, or the server may refuse.
    const onSaved = () => {
      if (pressedRef.current === step && (!next || next.page === step.page)) advance();
    };
    document.addEventListener("click", onClick, true);
    window.addEventListener(SAVED_EVENT, onSaved);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener(SAVED_EVENT, onSaved);
    };
  }, [place, step, next]);

  // Esc stops the guide, and only the guide: a drawer under it stays open. F6 goes between the
  // window and the bubble, which an open drawer keeps out of reach of Tab.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // An open list closes first.
      if (targetRef.current && isChoosing(targetRef.current)) return;
      if (e.key === "F6") {
        const body = bodyRef.current;
        const target = targetRef.current;
        if (!body) return;
        e.preventDefault();
        const back = target ? (fieldOf(target) ?? target) : null;
        const to = body.contains(document.activeElement)
          ? back
          : body.querySelector<HTMLElement>("button, a[href]");
        to?.focus();
        return;
      }
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      stop();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const press = () => {
    const target = targetRef.current;
    if (!target) return;
    cursorRef.current?.setAttribute("data-pressed", "");
    window.setTimeout(() => {
      cursorRef.current?.removeAttribute("data-pressed");
      // A card that is already open would close.
      if (target.matches("details[open] > summary")) {
        if (last) onStop();
        else onGo(index + 1);
        return;
      }
      // Its click is heard above, like the person's own.
      target.click();
    }, PRESS_MS);
  };

  const back = place === "elsewhere" ? returnIndex(guide.steps, index) : null;
  const backPage = back === null ? null : guide.steps[back]!.page;
  // Back goes to the last step with something to show on this page.
  let before = index - 1;
  while (before >= 0 && (!guide.steps[before]!.target || guide.steps[before]!.optional)) before--;
  const canGoBack = before >= 0 && place === "here" && guide.steps[before]!.page === step.page;
  // Saving inside a dialog, or on the way to another page, has no way around it.
  const mustAct =
    step.kind === "choose" ||
    (step.kind === "commit" && (next?.page !== step.page || bubble?.inDialog));

  const actions =
    place === "elsewhere" ? (
      backPage ? (
        <Link
          href={backPage}
          onClick={() => {
            leavingRef.current = pathname;
            if (back !== index && back !== null) onGo(back);
          }}
          className={buttonVariants({ size: "sm" })}
          data-guide-focus=""
        >
          {t("openPage")}
        </Link>
      ) : null
    ) : last && step.kind === "commit" ? null : missing ? (
      last ? null : (
        <Button size="sm" onClick={() => onGo(index + 1)} data-guide-focus="">
          {t("skip")}
        </Button>
      )
    ) : step.kind === "open" ? (
      <Button size="sm" onClick={press} data-guide-focus="">
        {t("next")}
      </Button>
    ) : mustAct ? null : (
      <Button size="sm" onClick={() => onGo(index + 1)} data-guide-focus="">
        {t("next")}
      </Button>
    );

  const hint =
    place === "elsewhere"
      ? isFixedPage(step.page)
        ? null
        : t("left")
      : missing
        ? t("missing")
        : step.kind === "commit"
          ? t("commit")
          : step.kind === "choose"
            ? t("choose")
            : null;

  return (
    <>
      <div
        ref={cursorRef}
        popover="manual"
        hidden
        aria-hidden="true"
        className="guide-cursor"
        data-testid="guide-cursor"
      >
        <MousePointer2 />
      </div>
      {/* One region that stays: a new one that comes with its text is often not read out. */}
      <p className="sr-only" aria-live="polite">
        {bubble ? [step.text, hint, t("keys")].filter(Boolean).join(" ") : ""}
      </p>
      {bubble
        ? createPortal(
            <div
              className="flex flex-col gap-3"
              data-testid="guide-bubble"
              data-guide-step={index}
              data-guide-state={place === "elsewhere" ? "elsewhere" : missing ? "missing" : "shown"}
            >
              <div
                className="flex flex-col gap-1 outline-none"
                tabIndex={-1}
                {...(actions ? {} : { "data-guide-focus": "" })}
              >
                <p className="text-secondary text-text-muted">
                  {t("progress", { n: index + 1, total: guide.steps.length })} · {guide.title}
                </p>
                <p className="text-body text-text">{step.text}</p>
                {hint ? <p className="text-secondary font-medium text-text">{hint}</p> : null}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button size="sm" variant="ghost" onClick={onStop}>
                  {t("stop")}
                </Button>
                <div className="flex gap-2">
                  {canGoBack ? (
                    <Button size="sm" variant="secondary" onClick={() => onGo(before)}>
                      {t("back")}
                    </Button>
                  ) : null}
                  {actions}
                </div>
              </div>
            </div>,
            bubble.body,
          )
        : null}
    </>
  );
}
