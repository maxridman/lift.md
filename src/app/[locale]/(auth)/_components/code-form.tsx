"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Alert, Button, Card, Checkbox, Form, FormField, Input, zodErrorMap } from "@/ui";

import { authRequest, type CodeResult, verifyCode } from "./auth-api";

const schema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[0-9]{6}$/, { error: "errors.invalid" }),
});
type Values = z.input<typeof schema>;

type SendState = "sending" | "sent" | "rate_limited" | "failed";

/**
 * Second sign-in step for roles with 2FA (ADR-068): a 6-digit code sent to
 * the work email, or by SMS when the user chose it on their profile (ADR-069),
 * valid 5 minutes. "Send it by email instead" covers a phone without signal.
 * "Trust this computer" skips the code here for 30 days. Sends the first code
 * itself; the user can ask for another. Past the request limit it says from
 * what time the next try works.
 */
export function CodeForm({ onDone, onRestart }: { onDone: () => void; onRestart: () => void }) {
  const t = useTranslations("auth.code");
  const [send, setSend] = useState<SendState>("sending");
  const [result, setResult] = useState<CodeResult | null>(null);
  const [trust, setTrust] = useState(false);
  /** When a rate-limited request may be tried again, if the server said. */
  const [retryAt, setRetryAt] = useState<Date | null>(null);
  const format = useFormatter();
  const started = useRef(false);
  const form = useForm<Values, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema, { error: zodErrorMap }),
    defaultValues: { code: "" },
  });

  async function sendCode(byEmail = false) {
    setSend("sending");
    setResult(null);
    const { result: outcome, retryAfter } = await authRequest(
      `/two-factor/send-otp${byEmail ? "?via=email" : ""}`,
      {},
    );
    setRetryAt(retryAfter ? new Date(Date.now() + retryAfter * 1000) : null);
    setSend(outcome === "ok" ? "sent" : outcome === "rate_limited" ? "rate_limited" : "failed");
  }

  useEffect(() => {
    // Once, also under React's development double effects.
    if (started.current) return;
    started.current = true;
    void sendCode();
  }, []);

  async function onSubmit(values: z.output<typeof schema>) {
    setResult(null);
    const { result: outcome, retryAfter } = await verifyCode(values.code, trust);
    if (retryAfter) setRetryAt(new Date(Date.now() + retryAfter * 1000));
    if (outcome === "ok") {
      onDone();
      return;
    }
    setResult(outcome);
    form.setValue("code", "");
  }

  const error =
    result === "invalid"
      ? t("invalid")
      : result === "expired"
        ? t("expired")
        : result === "rate_limited" || send === "rate_limited"
          ? retryAt
            ? t("rateLimitedUntil", {
                time: format.dateTime(retryAt, { hour: "2-digit", minute: "2-digit" }),
              })
            : t("rateLimited")
          : result === "failed" || send === "failed"
            ? t("failed")
            : null;

  return (
    <Card title={t("title")} description={t("intro")}>
      <Form form={form} onSubmit={onSubmit} className="flex flex-col gap-field">
        {send === "sent" && !error ? <Alert tone="info" title={t("sent")} /> : null}
        {error ? <Alert tone="danger" title={error} /> : null}
        <FormField<Values, "code">
          name="code"
          label={t("code")}
          hint={t("codeHint")}
          required
          render={({ invalid, onChange, ...f }) => (
            <Input
              {...f}
              onChange={(event) => onChange(event.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
              invalid={invalid}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              autoFocus
            />
          )}
        />
        <Checkbox
          label={t("trust")}
          description={t("trustHint")}
          checked={trust}
          onCheckedChange={(checked) => setTrust(checked === true)}
        />
        <Button type="submit" loading={form.formState.isSubmitting}>
          {t("submit")}
        </Button>
        <Button
          type="button"
          variant="link"
          disabled={send === "sending"}
          onClick={() => void sendCode()}
        >
          {t("resend")}
        </Button>
        <Button
          type="button"
          variant="link"
          disabled={send === "sending"}
          onClick={() => void sendCode(true)}
        >
          {t("byEmail")}
        </Button>
        <Button type="button" variant="link" onClick={onRestart}>
          {t("restart")}
        </Button>
      </Form>
    </Card>
  );
}
