"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Link } from "@/i18n/navigation";
import { Alert, Button, buttonVariants, Card, Form, FormField, Input, zodErrorMap } from "@/ui";

import { authPost, type AuthResult } from "./auth-api";

const schema = z.object({ email: z.email({ error: "errors.email" }).max(320) });
type Values = z.input<typeof schema>;

export function ForgotForm() {
  const t = useTranslations("auth.forgot");
  const tl = useTranslations("auth.login");
  const [result, setResult] = useState<AuthResult | null>(null);
  const form = useForm<Values, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema, { error: zodErrorMap }),
    defaultValues: { email: "" },
  });

  return (
    <Card title={t("title")} description={t("intro")}>
      <Form
        form={form}
        onSubmit={async ({ email }) =>
          setResult(await authPost("/request-password-reset", { email }))
        }
        className="flex flex-col gap-field"
      >
        {result === "ok" ? <Alert tone="success" title={t("sent")} /> : null}
        {result === "rate_limited" ? <Alert tone="danger" title={tl("rateLimited")} /> : null}
        {result === "invalid" || result === "failed" ? (
          <Alert tone="danger" title={tl("failed")} />
        ) : null}
        <FormField<Values, "email">
          name="email"
          label={t("email")}
          hint={t("phoneHint")}
          required
          render={({ invalid, ...f }) => (
            <Input {...f} invalid={invalid} type="email" autoComplete="email" autoFocus />
          )}
        />
        <Button type="submit" loading={form.formState.isSubmitting} disabled={result === "ok"}>
          {t("submit")}
        </Button>
        <Link href="/login" className={buttonVariants({ variant: "link" })}>
          {t("back")}
        </Link>
      </Form>
    </Card>
  );
}
