"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Check, Circle } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import { Link } from "@/i18n/navigation";
import {
  checkPassword,
  latinOnly,
  PASSWORD_MAX,
  PASSWORD_MIN,
  type PasswordRule,
} from "@/modules/identity/engine/password-policy";
import { Alert, Button, buttonVariants, Card, Form, FormField, Input, zodErrorMap } from "@/ui";

import { authPost, type AuthResult } from "./auth-api";

const schema = z
  .object({
    password: z
      .string()
      .min(PASSWORD_MIN)
      .max(PASSWORD_MAX)
      .refine((v) => checkPassword(v).length === 0, { error: "errors.passwordRules" }),
    confirm: z.string().min(1),
  })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], error: "errors.passwordMismatch" });
type Values = z.input<typeof schema>;

/** The rules shown under the field, ticked as the user types (ADR-041). */
const SHOWN_RULES: readonly PasswordRule[] = ["tooShort", "upper", "lower", "digit"];

function PasswordRules({ password }: { password: string }) {
  const t = useTranslations("auth.reset.rules");
  const broken = new Set(checkPassword(password));
  return (
    <ul className="flex flex-col gap-1">
      {SHOWN_RULES.map((rule) => {
        const met = !broken.has(rule);
        return (
          <li key={rule} className={`flex items-center gap-1.5 ${met ? "text-success" : ""}`}>
            {met ? (
              <Check aria-hidden className="size-3.5" />
            ) : (
              <Circle aria-hidden className="size-3" />
            )}
            {t(rule, { min: PASSWORD_MIN })}
            <span className="sr-only">{met ? t("met") : t("notMet")}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** Serves both the set-password link of a new user and the reset link. */
export function ResetForm({ token }: { token: string | null }) {
  const t = useTranslations("auth.reset");
  const tl = useTranslations("auth.login");
  const [result, setResult] = useState<AuthResult | null>(null);
  const [stripped, setStripped] = useState(false);
  const form = useForm<Values, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema, { error: zodErrorMap }),
    defaultValues: { password: "", confirm: "" },
  });

  const password = useWatch({ control: form.control, name: "password" });
  /** Cyrillic or other non-Latin characters are dropped as they are typed. */
  const latin = (onChange: (value: string) => void) => (event: { target: { value: string } }) => {
    const clean = latinOnly(event.target.value);
    // The note stays until the field is emptied, so the next Latin key doesn't hide it.
    setStripped((before) => clean !== event.target.value || (before && clean !== ""));
    onChange(clean);
  };

  if (!token) {
    return (
      <Card title={t("title")}>
        <Alert tone="warning" title={t("missingToken")} />
      </Card>
    );
  }

  if (result === "ok") {
    return (
      <Card title={t("title")}>
        <div className="flex flex-col gap-field">
          <Alert tone="success" title={t("done")} />
          <Link href="/login" className={buttonVariants({ variant: "primary" })}>
            {t("signIn")}
          </Link>
        </div>
      </Card>
    );
  }

  return (
    <Card title={t("title")} description={t("intro")}>
      <Form
        form={form}
        onSubmit={async ({ password }) =>
          setResult(await authPost("/reset-password", { token, newPassword: password }))
        }
        className="flex flex-col gap-field"
      >
        {result === "invalid" ? <Alert tone="danger" title={t("invalidToken")} /> : null}
        {result === "rate_limited" ? <Alert tone="danger" title={tl("rateLimited")} /> : null}
        {result === "failed" ? <Alert tone="danger" title={tl("failed")} /> : null}
        <FormField<Values, "password">
          name="password"
          label={t("password")}
          required
          hint={
            <>
              {stripped ? <span className="mb-1 block">{t("latinOnly")}</span> : null}
              <PasswordRules password={password} />
            </>
          }
          render={({ invalid, onChange, ...f }) => (
            <Input
              {...f}
              onChange={latin(onChange)}
              invalid={invalid}
              type="password"
              autoComplete="new-password"
              autoFocus
            />
          )}
        />
        <FormField<Values, "confirm">
          name="confirm"
          label={t("confirm")}
          required
          render={({ invalid, onChange, ...f }) => (
            <Input
              {...f}
              onChange={latin(onChange)}
              invalid={invalid}
              type="password"
              autoComplete="new-password"
            />
          )}
        />
        <Button type="submit" loading={form.formState.isSubmitting}>
          {t("submit")}
        </Button>
      </Form>
    </Card>
  );
}
