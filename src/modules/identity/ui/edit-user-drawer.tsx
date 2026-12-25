"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";

import {
  Button,
  Drawer,
  Form,
  FormField,
  Input,
  Select,
  UnsavedChangesGuard,
  useProblem,
  useToast,
  zodErrorMap,
} from "@/ui";

import { updateUserAction } from "../actions";
import { LOCALES, updateUserSchema } from "../schemas";

type Values = z.input<typeof updateUserSchema>;

/** Name, sign-in email, phone and language. Nobody changes their own email here. */
export function EditUserDrawer({
  open,
  onOpenChange,
  user,
  isSelf,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: {
    id: string;
    name: string;
    email: string;
    phoneNumber: string | null;
    locale: "ro" | "ru" | "en";
  };
  isSelf: boolean;
}) {
  const t = useTranslations("users");
  const tu = useTranslations("ui");
  const toast = useToast();
  const report = useProblem();
  const router = useRouter();
  const defaults: Values = {
    userId: user.id,
    name: user.name,
    email: user.email,
    phoneNumber: user.phoneNumber ?? "",
    locale: user.locale,
  };
  const form = useForm<Values, unknown, z.output<typeof updateUserSchema>>({
    resolver: zodResolver(updateUserSchema, { error: zodErrorMap }),
    defaultValues: defaults,
  });
  const dirty = form.formState.isDirty;
  const emailTouched = Boolean(form.formState.dirtyFields.email);

  useEffect(() => {
    if (!open) form.reset(defaults);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, user]);

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      onBeforeClose={() => !dirty || window.confirm(tu("unsavedChanges"))}
      title={t("editTitle", { name: user.name })}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {tu("cancel")}
          </Button>
          <Button type="submit" form="edit-user" loading={form.formState.isSubmitting}>
            {tu("save")}
          </Button>
        </>
      }
    >
      <UnsavedChangesGuard when={open && dirty} />
      <Form
        id="edit-user"
        form={form}
        className="flex flex-col gap-field"
        onSubmit={async (values) => {
          const result = await updateUserAction({
            ...values,
            // Only an email the admin typed: a stale page must not restore an old one.
            email: emailTouched ? values.email : undefined,
          });
          if (!result.ok) return report(result.problem, form.setError);
          toast.add({ tone: "success", title: t("saved") });
          form.reset(form.getValues());
          onOpenChange(false);
          router.refresh();
        }}
      >
        <FormField<Values, "name">
          name="name"
          label={t("name")}
          required
          render={({ invalid, ...f }) => <Input {...f} autoComplete="off" invalid={invalid} />}
        />
        <FormField<Values, "email">
          name="email"
          label={t("email")}
          hint={isSelf ? t("emailSelfHint") : t("emailHint")}
          required
          render={({ invalid, value, ...f }) => (
            <Input
              {...f}
              value={value ?? ""}
              type="email"
              autoComplete="off"
              readOnly={isSelf}
              invalid={invalid}
            />
          )}
        />
        <FormField<Values, "phoneNumber">
          name="phoneNumber"
          label={t("phone")}
          hint={t("phoneHint")}
          render={({ invalid, value, ...f }) => (
            <Input {...f} value={value ?? ""} type="tel" inputMode="tel" invalid={invalid} />
          )}
        />
        <FormField<Values, "locale">
          name="locale"
          label={t("language")}
          required
          render={({ invalid, value, onChange, name, ref: _ref, onBlur: _b, ...p }) => (
            <Select
              {...p}
              name={name}
              invalid={invalid}
              value={value}
              onChange={(v) => v && onChange(v)}
              options={LOCALES.map((l) => ({ value: l, label: t(`languages.${l}`) }))}
            />
          )}
        />
      </Form>
    </Drawer>
  );
}
