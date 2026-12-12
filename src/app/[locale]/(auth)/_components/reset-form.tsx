"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Link } from "@/i18n/navigation";
import { Alert, Button, buttonVariants, Card, Form, FormField, Input, zodErrorMap } from "@/ui";

import { authPost, type AuthResult } from "./auth-api";

const schema = z
  .object({ password: z.string().min(12).max(128), confirm: z.string().min(1) })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], error: "errors.passwordMismatch" });
type Values = z.input<typeof schema>;

/** Serves both the set-password link of a new user and the reset link. */
export function ResetForm({ token }: { token: string | null }) {
  const t = useTranslations("auth.reset");
  const tl = useTranslations("auth.login");
  const [result, setResult] = useState<AuthResult | null>(null);
  const form = useForm<Values, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema, { error: zodErrorMap }),
    defaultValues: { password: "", confirm: "" },
  });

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
          render={({ invalid, ...f }) => (
            <Input {...f} invalid={invalid} type="password" autoComplete="new-password" autoFocus />
          )}
        />
        <FormField<Values, "confirm">
          name="confirm"
          label={t("confirm")}
          required
          render={({ invalid, ...f }) => (
            <Input {...f} invalid={invalid} type="password" autoComplete="new-password" />
          )}
        />
        <Button type="submit" loading={form.formState.isSubmitting}>
          {t("submit")}
        </Button>
      </Form>
    </Card>
  );
}
