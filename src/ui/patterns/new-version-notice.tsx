"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { usePathname } from "@/i18n/navigation";

import { Alert } from "../primitives/alert";
import { Button } from "../primitives/button";

/** How often an open, visible page asks which version the server runs. */
export const NEW_VERSION_CHECK_MS = 5 * 60_000;

const VERSION_URL = "/api/v1/version";

async function serverBuild(): Promise<string | null> {
  try {
    const response = await fetch(VERSION_URL, { cache: "no-store" });
    if (!response.ok) return null;
    const body: unknown = await response.json();
    const build = (body as { build?: unknown } | null)?.build;
    return typeof build === "string" && build ? build : null;
  } catch {
    // The server is restarting for the deploy, or the phone is offline: ask again later.
    return null;
  }
}

/**
 * After a deploy, tells an open page that a newer CRM version is running and
 * offers a Refresh button. Needed most in the Telegram Mini App, whose webview
 * has no reload (Max 2026-12-20). The page carries the build id it was served
 * by (`build`); the check runs every 5 minutes while visible and whenever the
 * page comes back to the screen. Once stale, the next page the user opens
 * loads in full from the new version, since moving on loses nothing.
 */
export function NewVersionNotice({ build: served }: { build: string | null }) {
  const t = useTranslations("ui.newVersion");
  // The build of the code running in this page. A `router.refresh()` re-renders the
  // layout with the new server's id, but the page still runs the old bundle.
  const [build] = useState(served);
  const pathname = usePathname();
  const [stale, setStale] = useState(false);
  const shownPath = useRef(pathname);

  useEffect(() => {
    if (!build || stale) return;
    let active = true;
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      const running = await serverBuild();
      if (active && running && running !== build) setStale(true);
    };
    const id = window.setInterval(check, NEW_VERSION_CHECK_MS);
    const onVisible = () => void check();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [build, stale]);

  useEffect(() => {
    if (pathname === shownPath.current) return;
    shownPath.current = pathname;
    if (stale) window.location.reload();
  }, [pathname, stale]);

  if (!stale) return null;
  return (
    <div className="fixed inset-x-4 top-4 z-60 mx-auto max-w-md shadow-overlay">
      <Alert
        tone="info"
        title={t("title")}
        className="bg-surface-raised"
        action={
          <Button size="sm" onClick={() => window.location.reload()}>
            {t("refresh")}
          </Button>
        }
      >
        {t("body")}
      </Alert>
    </div>
  );
}
