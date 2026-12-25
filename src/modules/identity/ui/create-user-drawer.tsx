"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import type { z } from "zod";

import {
  announceSaved,
  Alert,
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

import { createUserAction } from "../actions";
import { createUserSchema, LOCALES } from "../schemas";
import type { RoleOption } from "./role-option";

type Values = z.input<typeof createUserSchema>;
const EMPTY: Values = { name: "", email: "", phoneNumber: "", role: "technician", locale: "ro" };

export function CreateUserDrawer({
  open,
  onOpenChange,
  roles,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roles: RoleOption[];
}) {
  const t = useTranslations("users");
  const tu = useTranslations("ui");
  const toast = useToast();
  const report = useProblem();
  const router = useRouter();
  const form = useForm<Values, unknown, z.output<typeof createUserSchema>>({
    resolver: zodResolver(createUserSchema, { error: zodErrorMap }),
    defaultValues: EMPTY,
  });
  const dirty = form.formState.isDirty;
  const close = () => {
    form.reset(EMPTY);
    onOpenChange(false);
  };

  return (
    <Drawer
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : close())}
      onBeforeClose={() => !dirty || window.confirm(tu("unsavedChanges"))}
      title={t("createTitle")}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            {tu("cancel")}
          </Button>
          <Button
            data-guide="create-user.submit"
            type="submit"
            form="create-user"
            loading={form.formState.isSubmitting}
          >
            {t("create")}
          </Button>
        </>
      }
    >
      <UnsavedChangesGuard when={open && dirty} />
      <Form
        id="create-user"
        form={form}
        className="flex flex-col gap-field"
        onSubmit={async (values) => {
          const result = await createUserAction(values);
          if (!result.ok) return report(result.problem, form.setError);
          announceSaved();
          toast.add({ tone: "success", title: t("created") });
          close();
          router.refresh();
        }}
      >
        <Alert tone="info">{t("createIntro")}</Alert>
        <FormField<Values, "name">
          guideId="create-user.name"
          name="name"
          label={t("name")}
          required
          render={({ invalid, ...f }) => <Input {...f} autoComplete="off" invalid={invalid} />}
        />
        <FormField<Values, "email">
          guideId="create-user.email"
          name="email"
          label={t("email")}
          required
          render={({ invalid, ...f }) => (
            <Input {...f} type="email" autoComplete="off" invalid={invalid} />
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
        <div className="grid gap-field sm:grid-cols-2">
          <FormField<Values, "role">
            guideId="create-user.role"
            name="role"
            label={t("role")}
            required
            render={({ invalid, value, onChange, name, ref: _ref, onBlur: _b, ...p }) => (
              <Select
                {...p}
                name={name}
                invalid={invalid}
                value={value}
                onChange={(v) => v && onChange(v)}
                options={roles}
              />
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
                value={value ?? "ro"}
                onChange={(v) => v && onChange(v)}
                options={LOCALES.map((l) => ({ value: l, label: t(`languages.${l}`) }))}
              />
            )}
          />
        </div>
      </Form>
    </Drawer>
  );
}
