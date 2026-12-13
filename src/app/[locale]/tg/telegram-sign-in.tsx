"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { Alert, Button, Spinner } from "@/ui";

import { loadTelegram, markTelegram } from "../m/_field/telegram";

type Failure = "notTelegram" | "notLinked" | "useBrowser" | "refused" | "expired" | "error";

const FAILURE_BY_CODE: Record<string, Failure> = {
  telegram_not_linked: "notLinked",
  telegram_use_browser: "useBrowser",
  telegram_sign_in_refused: "refused",
  telegram_launch_stale: "expired",
  telegram_launch_invalid: "expired",
};

const MESSAGE: Record<Failure, string> = {
  notTelegram: "tgNotTelegram",
  notLinked: "tgNotLinked",
  useBrowser: "tgUseBrowser",
  refused: "tgRefused",
  expired: "tgExpired",
  error: "tgError",
};

/** Signs in with the launch data; navigates away on success, else names the failure. */
async function attempt(): Promise<Failure | null> {
  const app = await loadTelegram();
  const initData = app?.initData ?? "";
  if (!app || !initData) return "notTelegram";
  app.ready();
  try {
    const response = await fetch("/api/v1/auth/telegram", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ initData }),
      credentials: "same-origin",
    });
    const body = (await response.json().catch(() => null)) as {
      redirect?: string;
      code?: string;
    } | null;
    if (response.ok && body?.redirect?.startsWith("/") && !body.redirect.startsWith("//")) {
      markTelegram();
      window.location.replace(body.redirect);
      return null;
    }
    // Launch data is single use: a reload after signing in already has the session.
    if (body?.code === "telegram_launch_used") {
      markTelegram();
      window.location.replace("/m");
      return null;
    }
    return FAILURE_BY_CODE[body?.code ?? ""] ?? "error";
  } catch {
    return "error";
  }
}

/**
 * The Mini App entry (ADR-066): Telegram opens /tg with signed launch data in
 * the URL fragment. The server checks it, sets a 24-hour session and answers
 * with where to go (the field home, or the lift a startapp link names).
 */
export function TelegramSignIn() {
  const t = useTranslations("field");
  const [failure, setFailure] = useState<Failure | null>(null);

  useEffect(() => {
    let live = true;
    void attempt().then((result) => {
      if (live) setFailure(result);
    });
    return () => {
      live = false;
    };
  }, []);

  if (!failure) {
    return (
      <p className="flex items-center gap-2 text-text-muted" role="status">
        <Spinner />
        {t("tgSigningIn")}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <Alert tone={failure === "error" ? "danger" : "warning"}>{t(MESSAGE[failure])}</Alert>
      {failure === "error" ? (
        <Button
          onClick={() => {
            setFailure(null);
            void attempt().then(setFailure);
          }}
          variant="secondary"
        >
          {t("retry")}
        </Button>
      ) : null}
    </div>
  );
}
