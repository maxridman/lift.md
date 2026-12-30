"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState, useSyncExternalStore } from "react";

import { Alert, Button } from "@/ui";

import { inTelegram } from "./telegram";

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
}

const DISMISSED = "lift.install-hint.dismissed";

type Where = "hidden" | "ios" | "other";

function where(): Where {
  if (inTelegram() || window.matchMedia("(display-mode: standalone)").matches) return "hidden";
  if ((navigator as Navigator & { standalone?: boolean }).standalone === true) return "hidden";
  try {
    if (window.localStorage.getItem(DISMISSED) === "1") return "hidden";
  } catch {
    return "hidden";
  }
  return /iPhone|iPad|iPod/.test(navigator.userAgent) ? "ios" : "other";
}

const noSubscribe = () => () => {};

/**
 * A one-time "Add to home screen" hint on the field home (ADR-066). Android
 * Chrome offers its install prompt; an iPhone gets the Share steps. Not shown
 * inside Telegram, in an installed app, or after "Not now". `iosSteps` is off
 * where the push card shows the same steps (ADR-119).
 */
export function InstallHint({ iosSteps = true }: { iosSteps?: boolean }) {
  const t = useTranslations("field");
  const place = useSyncExternalStore(noSubscribe, where, () => "hidden" as Where);
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (place !== "other") return;
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPrompt(event as InstallPrompt);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, [place]);

  const mode = dismissed
    ? null
    : place === "ios"
      ? iosSteps
        ? "ios"
        : null
      : prompt
        ? "prompt"
        : null;
  if (!mode) return null;

  const dismiss = () => {
    try {
      window.localStorage.setItem(DISMISSED, "1");
    } catch {
      // Nothing to remember in private mode.
    }
    setDismissed(true);
  };

  return (
    <Alert tone="info" title={t("installTitle")}>
      <p>{mode === "ios" ? t("installIos") : t("installAndroid")}</p>
      <div className="mt-2 flex gap-2">
        {mode === "prompt" && prompt ? (
          <Button
            size="sm"
            onClick={() => {
              void prompt
                .prompt()
                .catch(() => undefined)
                .finally(dismiss);
            }}
          >
            {t("install")}
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" onClick={dismiss}>
          {t("notNow")}
        </Button>
      </div>
    </Alert>
  );
}
