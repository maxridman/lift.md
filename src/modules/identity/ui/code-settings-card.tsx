"use client";

import { Mail, MessageSquare } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import { Alert, Badge, Button, Card, Input, useActionRunner } from "@/ui";

import type { MyCodeSettings } from "../service/phone-check";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

/**
 * "Sign-in codes" on the profile (Phase 5, ADR-069), for roles that need a
 * code: email by default; SMS once the user types back a code sent to the
 * phone an admin entered. The phone itself is changed by an admin only.
 */
export function CodeSettingsCard({
  settings,
  sendCheck,
  confirmCheck,
  switchToEmail,
}: {
  settings: MyCodeSettings;
  sendCheck: Action;
  confirmCheck: Action;
  switchToEmail: Action;
}) {
  const t = useTranslations("codeSettings");
  const run = useActionRunner();
  const [checking, setChecking] = useState(settings.checkPending);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  /** Runs an action with its toast; true when it succeeded. */
  async function act(action: () => Promise<ActionResult<unknown>>, success: string) {
    setBusy(true);
    try {
      await run(action, success);
      return true;
    } catch {
      return false;
    } finally {
      setBusy(false);
    }
  }

  const bySms = settings.channel === "sms";
  return (
    <Card
      title={t("title")}
      description={t("description")}
      actions={<Badge tone={bySms ? "info" : "neutral"}>{bySms ? t("bySms") : t("byEmail")}</Badge>}
    >
      {bySms ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-body">{t("smsTo", { phone: settings.phone ?? "" })}</p>
          <Button
            variant="secondary"
            iconLeft={<Mail />}
            disabled={busy}
            onClick={() => void act(() => switchToEmail({}), t("switchedToEmail"))}
          >
            {t("useEmail")}
          </Button>
        </div>
      ) : !settings.phone ? (
        <p className="text-body text-text-muted">{t("noPhone")}</p>
      ) : !settings.smsAvailable ? (
        <p className="text-body text-text-muted">{t("smsNotSetUp")}</p>
      ) : checking ? (
        <form
          className="flex flex-col gap-field"
          onSubmit={async (event) => {
            event.preventDefault();
            if (await act(() => confirmCheck({ code }), t("switchedToSms"))) setChecking(false);
            setCode("");
          }}
        >
          <Alert
            tone="info"
            title={t("checkSent", { phone: settings.phone, minutes: settings.checkMinutes })}
          />
          <label className="flex max-w-60 flex-col gap-1 text-body">
            <span>{t("code")}</span>
            <Input
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              required
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy || code.length !== 6}>
              {t("confirm")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => void act(() => sendCheck({}), t("checkResent"))}
            >
              {t("resend")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => setChecking(false)}
            >
              {t("cancel")}
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-body text-text-muted">{t("emailNow", { phone: settings.phone })}</p>
          <Button
            variant="primary"
            iconLeft={<MessageSquare />}
            disabled={busy}
            onClick={async () => {
              if (await act(() => sendCheck({}), t("checkResent"))) setChecking(true);
            }}
          >
            {t("useSms")}
          </Button>
        </div>
      )}
    </Card>
  );
}
