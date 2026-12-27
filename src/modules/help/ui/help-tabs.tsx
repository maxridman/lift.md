"use client";

import { ArrowLeft, Bug, Lightbulb } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { Link, usePathname } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import {
  Button,
  buttonVariants,
  callAction,
  Card,
  EmptyState,
  ErrorState,
  Skeleton,
  Tabs,
} from "@/ui";

import type { HelpArticleView } from "../engine/article";
import { CompanyNotes, type CompanyNotesActions } from "./company-notes";
import { HelpArticle } from "./help-article";
import { hasHelpButton } from "./help-button";
import { HELP_PARAM, setHelpTab } from "./help-param";

type Loaded =
  { state: "error"; requestId: string } | { state: "ready"; article: HelpArticleView | null };

export type LoadHelp = (input: { path: string }) => Promise<ActionResult<HelpArticleView | null>>;

/**
 * Two tabs above every window (ADR-100, Max: a separate tab, not a side
 * panel): the window itself and Help. Help shows the window's article in
 * place of the window, which stays mounted underneath, so going back is
 * instant and keeps what was typed. The choice lives in `?help=1`, changed
 * with the History API, so the page is not loaded again. Files opens the same
 * help with a `?` button in its own header instead of the tabs (ADR-111).
 */
export function HelpTabs({
  windowLabel,
  load,
  canSuggest = false,
  notes,
  children,
}: {
  windowLabel: string | undefined;
  load: LoadHelp;
  /** The reader may send improvement requests (suggestions.submit, ADR-100 part C). */
  canSuggest?: boolean;
  /** Company notes under the article (ADR-100 step 6). */
  notes?: CompanyNotesActions;
  children: ReactNode;
}) {
  const t = useTranslations("help");
  const pathname = usePathname();
  const locale = useLocale();
  // Fine in the (app) layout, which is dynamic (it reads the session); a static page would need <Suspense>.
  const params = useSearchParams();
  const open = params.get(HELP_PARAM) === "1";
  const [loaded, setLoaded] = useState<Record<string, Loaded>>({});
  // Keyed by language too: switching language must not show the old language's article.
  const key = `${locale}:${pathname}`;
  const current = loaded[key];

  // Paths being fetched now, so a re-render does not fetch twice.
  const inFlight = useRef(new Set<string>());

  useEffect(() => {
    if (!open || current || inFlight.current.has(key)) return;
    const path = pathname;
    const forKey = key;
    inFlight.current.add(forKey);
    void callAction(() => load({ path })).then((result) => {
      inFlight.current.delete(forKey);
      setLoaded((m) => ({
        ...m,
        [forKey]: result.ok
          ? { state: "ready", article: result.data }
          : { state: "error", requestId: result.problem.requestId },
      }));
    });
  }, [open, current, key, pathname, load]);

  // Forgetting the failed result shows the skeleton and lets the effect fetch again.
  const retry = () =>
    setLoaded((m) => {
      const rest = { ...m };
      delete rest[key];
      return rest;
    });

  // The pressed button leaves the screen with its side, so focus moves to the one that leads back.
  const byButton = hasHelpButton(pathname);
  const backRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(open);
  useEffect(() => {
    if (wasOpen.current === open) return;
    wasOpen.current = open;
    if (!byButton) return;
    (open ? backRef.current : document.querySelector<HTMLElement>("[data-help-button]"))?.focus();
  }, [open, byButton]);

  // The help centre is help itself.
  if (pathname === "/help" || pathname.startsWith("/help/")) return <>{children}</>;

  const choose = (value: "window" | "help") => setHelpTab(value === "help");

  return (
    <>
      {byButton ? (
        open ? (
          <Button
            ref={backRef}
            className="self-start"
            variant="secondary"
            iconLeft={<ArrowLeft />}
            onClick={() => choose("window")}
          >
            {t("back", { window: windowLabel ?? t("tabWindow") })}
          </Button>
        ) : null
      ) : (
        <Tabs
          className="-mt-2"
          panels={false}
          value={open ? "help" : "window"}
          onValueChange={choose}
          items={[
            { value: "window", label: windowLabel ?? t("tabWindow") },
            { value: "help", label: t("tabHelp") },
          ]}
        />
      )}
      {/* Kept mounted so going back keeps what was typed; inert while hidden, so nothing in it takes focus. */}
      <div className={open ? "hidden" : "contents"} inert={open}>
        {children}
      </div>
      {open ? (
        <div
          data-testid="help-tab"
          role="tabpanel"
          aria-label={t("tabHelp")}
          className="flex flex-col gap-4"
        >
          <HelpPanel loaded={current} retry={retry} notes={notes} />
          {canSuggest ? (
            <Card className="max-w-4xl" title={t("suggestTitle")} description={t("suggestHint")}>
              <div className="flex flex-wrap gap-2">
                <Link
                  href={suggestHref(pathname, windowLabel)}
                  className={buttonVariants({ variant: "secondary" })}
                  data-testid="help-suggest"
                >
                  <Lightbulb aria-hidden="true" className="size-4" />
                  {t("suggest")}
                </Link>
                <Link
                  href={suggestHref(pathname, windowLabel, "bug")}
                  className={buttonVariants({ variant: "secondary" })}
                  data-testid="help-report-bug"
                >
                  <Bug aria-hidden="true" className="size-4" />
                  {t("reportBug")}
                </Link>
              </div>
            </Card>
          ) : null}
          <Link href="/help" className="text-body text-primary underline-offset-2 hover:underline">
            {t("allArticles")}
          </Link>
        </div>
      ) : null}
    </>
  );
}

/**
 * The improvement request form, filled in with this window (ADR-100 part C);
 * with kind "bug" it opens as an error report.
 */
export function suggestHref(
  pathname: string,
  windowLabel: string | undefined,
  kind?: "bug",
): string {
  const query = new URLSearchParams({ new: "1", page: pathname });
  if (windowLabel) query.set("label", windowLabel);
  if (kind) query.set("kind", kind);
  return `/suggestions?${query.toString()}`;
}

function HelpPanel({
  loaded,
  retry,
  notes,
}: {
  loaded: Loaded | undefined;
  retry: () => void;
  notes?: CompanyNotesActions;
}) {
  const t = useTranslations("help");
  if (!loaded) {
    return (
      <div aria-busy="true" aria-label={t("loading")} className="flex max-w-4xl flex-col gap-3">
        <Skeleton className="w-1/3" />
        <Skeleton rows={3} />
        <Skeleton shape="block" />
      </div>
    );
  }
  if (loaded.state === "error") {
    return <ErrorState title={t("error")} requestId={loaded.requestId} onRetry={retry} />;
  }
  if (!loaded.article) {
    return <EmptyState title={t("none")} description={t("noneHint")} />;
  }
  // The window's own h1 is hidden while Help is open, so the article's title is the page heading.
  return (
    <>
      <HelpArticle article={loaded.article} headingLevel={1} />
      {notes ? <CompanyNotes articleId={loaded.article.id} actions={notes} /> : null}
    </>
  );
}
