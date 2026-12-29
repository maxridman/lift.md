"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Link } from "@/i18n/navigation";
import { latinOnly } from "@/modules/identity/engine/password-policy";
import { REMEMBER_DEVICE_HEADER } from "@/modules/identity/engine/session-policy";
import { toE164 } from "@/platform/phone";
import {
  Alert,
  Button,
  buttonVariants,
  Card,
  Checkbox,
  Form,
  FormField,
  Input,
  zodErrorMap,
} from "@/ui";

import { authPost, type AuthResult } from "./auth-api";
import { CodeForm } from "./code-form";

const schema = z.object({
  identifier: z
    .string()
    .trim()
    .min(1)
    .max(320)
    .refine((v) => toE164(v) !== null || z.email().safeParse(v).success, {
      error: "errors.invalid",
    }),
  password: z.string().min(1).max(128),
});
type Values = z.input<typeof schema>;

export function LoginForm({ next, servicePhone }: { next: string; servicePhone?: string | null }) {
  const t = useTranslations("auth.login");
  const locale = useLocale();
  const [result, setResult] = useState<AuthResult | null>(null);
  const [codeStep, setCodeStep] = useState(false);
  const [remember, setRemember] = useState(false);
  const form = useForm<Values, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema, { error: zodErrorMap }),
    defaultValues: { identifier: "", password: "" },
  });

  async function onSubmit(values: z.output<typeof schema>) {
    setResult(null);
    // "068 822 822" signs in as +37368822822, the way phone numbers are stored.
    const phone = values.identifier.includes("@") ? null : toE164(values.identifier);
    // Only plain office roles get the longer session; the server decides (session-policy).
    const headers = remember ? { [REMEMBER_DEVICE_HEADER]: "1" } : undefined;
    const outcome = phone
      ? await authPost(
          "/sign-in/phone-number",
          { phoneNumber: phone, password: values.password },
          headers,
        )
      : await authPost(
          "/sign-in/email",
          { email: values.identifier, password: values.password },
          headers,
        );
    if (outcome === "ok") {
      enter();
      return;
    }
    if (outcome === "two_factor") {
      setCodeStep(true);
      return;
    }
    setResult(outcome);
  }

  function enter() {
    // A full navigation, so the server reads the new session cookie; the
    // start page then opens `next` in the user's saved language.
    window.location.assign(`/${locale}/start?next=${encodeURIComponent(next)}`);
  }

  if (codeStep) {
    return (
      <CodeForm
        onDone={enter}
        onRestart={() => {
          form.reset({ identifier: form.getValues("identifier"), password: "" });
          setCodeStep(false);
        }}
      />
    );
  }

  const message =
    result === "invalid"
      ? t("invalid")
      : result === "rate_limited"
        ? t("rateLimited")
        : t("failed");

  return (
    <Card title={t("title")} description={t("intro")}>
      <Form form={form} onSubmit={onSubmit} className="flex flex-col gap-field">
        {next.startsWith("/e/") ? (
          // A logged-out sticker scan: lift.md's phone, nothing about the elevator.
          <Alert tone="info" title={t("stickerHint")}>
            {servicePhone ? t("stickerPhone", { phone: servicePhone }) : null}
          </Alert>
        ) : null}
        {result && result !== "ok" ? <Alert tone="danger" title={message} /> : null}
        <FormField<Values, "identifier">
          name="identifier"
          label={t("identifier")}
          hint={t("identifierHint")}
          required
          render={({ invalid, ...f }) => (
            <Input {...f} invalid={invalid} autoComplete="username" autoFocus />
          )}
        />
        <FormField<Values, "password">
          name="password"
          label={t("password")}
          required
          render={({ invalid, onChange, ...f }) => (
            <Input
              {...f}
              // Passwords are Latin only (ADR-041): drop text typed on another keyboard layout.
              onChange={(event) => onChange(latinOnly(event.target.value))}
              invalid={invalid}
              type="password"
              autoComplete="current-password"
            />
          )}
        />
        <Checkbox
          label={t("remember")}
          description={t("rememberHint")}
          checked={remember}
          onCheckedChange={(checked) => setRemember(checked === true)}
        />
        <Button type="submit" loading={form.formState.isSubmitting}>
          {t("submit")}
        </Button>
        <Link href="/forgot-password" className={buttonVariants({ variant: "link" })}>
          {t("forgot")}
        </Link>
      </Form>
    </Card>
  );
}
