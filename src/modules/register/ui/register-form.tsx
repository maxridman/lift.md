"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { type FieldValues, useForm } from "react-hook-form";
import type { z } from "zod";

import type { ActionResult } from "@/platform/action";
import {
  Alert,
  Checkbox,
  DateInput,
  Form,
  FormDrawer,
  FormField,
  Input,
  MoneyInput,
  SearchableSelect,
  Select,
  Textarea,
  useIdempotencyKey,
  useProblem,
  useToast,
  zodErrorMap,
} from "@/ui";

/**
 * One drawer form for every register mutation: the fields are described as
 * data, validated with the same Zod schema the service uses, and the server
 * action's problem lands on the fields it names (or in a toast). Hidden
 * values such as ids travel in `defaults`, read once on mount: callers mount
 * the form when it opens, so each opening starts from fresh defaults.
 */
export type FieldKind =
  | "text"
  | "email"
  | "tel"
  | "textarea"
  | "select"
  | "search"
  | "date"
  | "month"
  | "money"
  | "int"
  | "checkbox";

export interface FieldSpec {
  name: string;
  label: string;
  kind?: FieldKind;
  required?: boolean;
  hint?: string;
  options?: readonly { value: string; label: string; hint?: string }[];
  /** Shown only when this returns true for the current values. */
  when?: (values: FieldValues) => boolean;
}

export type ActionOutcome<T> = ActionResult<T>;

export interface RegisterFormProps<T> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  formId: string;
  title: string;
  description?: string;
  intro?: ReactNode;
  submitLabel?: string;
  schema: z.ZodType;
  defaults: FieldValues;
  fields: readonly FieldSpec[];
  action: (values: unknown) => Promise<ActionOutcome<T>>;
  success: string;
  /** After a success, before the page refreshes (warnings, navigation). */
  onDone?: (value: T) => void;
  /** Send an idempotency key: for actions marked idempotent (money, documents). */
  idempotent?: boolean;
}

export function RegisterForm<T>({
  open,
  onOpenChange,
  formId,
  title,
  description,
  intro,
  submitLabel,
  schema,
  defaults,
  fields,
  action,
  success,
  onDone,
  idempotent = false,
}: RegisterFormProps<T>) {
  const toast = useToast();
  const submission = useIdempotencyKey();
  const report = useProblem();
  const router = useRouter();
  const form = useForm<FieldValues>({
    // The schemas are typed per form; the drawer only needs "some Zod object".
    resolver: zodResolver(schema as z.ZodType<FieldValues, FieldValues>, { error: zodErrorMap }),
    defaultValues: defaults,
  });
  const values = form.watch();

  return (
    <FormDrawer
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      formId={formId}
      submitLabel={submitLabel}
      submitting={form.formState.isSubmitting}
      dirty={form.formState.isDirty}
    >
      <Form
        id={formId}
        form={form}
        className="flex flex-col gap-field"
        onSubmit={async (data) => {
          const result = await action(idempotent ? submission.withKey(data) : data);
          if (!result.ok) return report(result.problem, form.setError);
          submission.renew();
          toast.add({ tone: "success", title: success });
          onOpenChange(false);
          router.refresh();
          onDone?.(result.data);
        }}
      >
        {intro ? <Alert tone="info">{intro}</Alert> : null}
        {fields
          .filter((f) => !f.when || f.when(values))
          .map((f) => (
            <FieldInput key={f.name} spec={f} />
          ))}
      </Form>
    </FormDrawer>
  );
}

function FieldInput({ spec }: { spec: FieldSpec }) {
  const t = useTranslations("register");
  const kind = spec.kind ?? "text";
  return (
    <FormField<FieldValues, string>
      name={spec.name}
      label={spec.label}
      hint={spec.hint}
      required={spec.required}
      render={({ invalid, value, onChange, onBlur, name, ref, ...aria }) => {
        switch (kind) {
          case "textarea":
            return (
              <Textarea
                {...aria}
                ref={ref}
                name={name}
                invalid={invalid}
                value={(value as string | null) ?? ""}
                onChange={onChange}
                onBlur={onBlur}
              />
            );
          case "select":
            return (
              <Select
                {...aria}
                name={name}
                invalid={invalid}
                value={(value as string | null) ?? undefined}
                onChange={(v) => v && onChange(v)}
                options={spec.options ?? []}
              />
            );
          case "search":
            return (
              <SearchableSelect
                {...aria}
                invalid={invalid}
                value={(value as string | null) ?? null}
                onChange={onChange}
                placeholder={t("form.choose")}
                options={spec.options ?? []}
              />
            );
          case "date":
            return (
              <DateInput
                {...aria}
                name={name}
                invalid={invalid}
                value={(value as never) ?? null}
                onChange={onChange}
              />
            );
          case "money":
            return (
              <MoneyInput
                {...aria}
                name={name}
                invalid={invalid}
                value={(value as bigint | null) ?? null}
                onChange={onChange}
                onBlur={onBlur}
              />
            );
          case "checkbox":
            return (
              <Checkbox
                id={aria.id}
                name={name}
                checked={Boolean(value)}
                onCheckedChange={(c) => onChange(c === true)}
                label={spec.label}
              />
            );
          case "int":
            return (
              <Input
                {...aria}
                ref={ref}
                name={name}
                invalid={invalid}
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                value={value === null || value === undefined ? "" : String(value)}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  // Not an integer: keep the text's number so Zod reports it, never NaN.
                  onChange(e.target.value === "" ? null : Number.isFinite(n) ? n : e.target.value);
                }}
                onBlur={onBlur}
              />
            );
          default:
            return (
              <Input
                {...aria}
                ref={ref}
                name={name}
                invalid={invalid}
                type={
                  kind === "month"
                    ? "month"
                    : kind === "email"
                      ? "email"
                      : kind === "tel"
                        ? "tel"
                        : "text"
                }
                inputMode={kind === "tel" ? "tel" : undefined}
                autoComplete="off"
                value={(value as string | null) ?? ""}
                onChange={onChange}
                onBlur={onBlur}
              />
            );
        }
      }}
    />
  );
}

/**
 * Runs an action from a ConfirmDialog: a toast on success and a page refresh;
 * on failure the problem is shown and the dialog stays open (it throws).
 */
export function useRegisterAction() {
  const toast = useToast();
  const report = useProblem();
  const router = useRouter();
  return async function run<T>(call: () => Promise<ActionOutcome<T>>, success: string) {
    const result = await call();
    if (!result.ok) {
      report(result.problem);
      throw new Error(result.problem.code);
    }
    toast.add({ tone: "success", title: success });
    router.refresh();
    return result.data;
  };
}
