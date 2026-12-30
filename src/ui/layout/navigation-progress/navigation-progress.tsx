"use client";
import { useTranslations } from "next-intl";
import { cn } from "../../lib/cn";
import { Button } from "../../primitives/button";
import { ElevatorAnimation } from "./elevator-animation";
import { usePendingNavigation, type PendingNavigation } from "./pending-navigation";
import { reached, showsWindow, type LoadingStep } from "./steps";

/** Loads the page the browser's own way: a new request, whatever the stuck one does. */
function loadAgain({ href, kind }: PendingNavigation) {
  // After Back or Forward the address is already the new page's.
  if (kind === "traverse") window.location.reload();
  else window.location.assign(href);
}

/** Drops the running page change: the router takes the current address as the newest one. */
function stayHere() {
  window.history.replaceState(null, "", window.location.href);
}

/** The thin line under the top bar while a page loads. The place comes from `className`. */
export function NavigationBar({ className }: { className?: string }) {
  const { pending, step } = usePendingNavigation();
  if (!pending || !reached(step, "bar")) return null;
  return (
    <div
      key={pending.id}
      aria-hidden="true"
      data-slot="navigation-bar"
      className={cn("pointer-events-none h-0.75 overflow-hidden bg-primary/20", className)}
    >
      <div className="navigation-bar-fill h-full bg-primary" />
    </div>
  );
}

/**
 * The loading window over the page's content (never over the menu, so another
 * page can still be opened). It takes no focus: the person goes on where they were.
 */
export function NavigationWindow({
  labelOf,
  fullScreen = false,
}: {
  /** The menu name of a path, when it has one of its own. */
  labelOf?: (path: string) => string | undefined;
  /** Without a menu beside it (field pages): over the whole screen. */
  fullScreen?: boolean;
}) {
  const t = useTranslations("shell.loading");
  const { pending, step } = usePendingNavigation();
  const open = pending !== null && showsWindow(step, pending.samePage);
  const label = pending ? labelOf?.(pending.path) : undefined;
  const title = step === "late" ? t("late") : label ? t("opening", { page: label }) : t("page");
  return (
    <>
      {/* Always there, so a screen reader hears the change of its text. */}
      <p aria-live="polite" className="sr-only">
        {open ? (step === "late" ? `${title}. ${t("alive")}` : title) : ""}
      </p>
      {open ? (
        <div
          data-slot="navigation-window"
          className={cn(
            "z-20 animate-in bg-bg/70 duration-(--duration-slow) fade-in-0",
            fullScreen ? "fixed inset-0" : "absolute inset-x-0 top-topbar bottom-0",
          )}
        >
          <div
            className={cn(
              "grid place-items-center p-4",
              fullScreen ? "h-full" : "sticky top-topbar h-below-topbar",
            )}
          >
            <LoadingCard key={pending.id} title={title} step={step} pending={pending} />
          </div>
        </div>
      ) : null}
    </>
  );
}

function LoadingCard({
  title,
  step,
  pending,
}: {
  title: string;
  step: LoadingStep;
  pending: PendingNavigation;
}) {
  const t = useTranslations("shell.loading");
  const late = step === "late";
  return (
    <div className="flex w-full max-w-sm items-center gap-6 rounded-lg border border-border bg-surface-raised px-6 py-5 shadow-overlay">
      <ElevatorAnimation />
      <div className="flex min-w-0 flex-col gap-1">
        <p className="text-card-title text-text">{title}</p>
        <p className="text-body text-text-muted">
          {late ? t("alive") : step === "longer" ? t("longer") : t("data")}
        </p>
        {late ? (
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" onClick={() => loadAgain(pending)}>
              {t("retry")}
            </Button>
            {pending.kind === "traverse" ? null : (
              <Button size="sm" variant="secondary" onClick={stayHere}>
                {t("stay")}
              </Button>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
