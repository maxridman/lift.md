"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useRef } from "react";
import { type FieldValues, useController, useForm } from "react-hook-form";
import type { z } from "zod";

import type { ActionResult } from "@/platform/action";

import { FileUploader } from "../files/file-uploader";
import type { UploadTransport } from "../files/upload-client";
import { Alert } from "../primitives/alert";
import { Checkbox } from "../primitives/checkbox";
import { Input, Textarea } from "../primitives/input";
import { Select } from "../primitives/select";
import { useToast } from "../primitives/toast";
import { DateInput } from "./date-input";
import { Form, FormField, useFieldError } from "./form";
import { FormDrawer } from "./form-drawer";
import { MoneyInput } from "./money-input";
import { SearchableSelect } from "./searchable-select";
import { useIdempotencyKey } from "./use-idempotency-key";
import { useProblem } from "./use-problem";
import { zodErrorMap } from "./zod-messages";

/**
 * One drawer form for every module mutation: the fields are described as
 * data, validated with the same Zod schema the service uses, and the server
 * action's problem lands on the fields it names (or in a toast). Hidden
 * values such as ids travel in `defaults`, read once on mount: callers mount
 * the form when it opens, so each opening starts from fresh defaults.
 */
export type FieldKind =
  | "text"
  | "email"
  | "tel"
  /** Write-only secret: never prefilled, not autocompleted. */
  | "password"
  | "textarea"
  | "select"
  | "search"
  | "date"
  | "month"
  | "money"
  | "int"
  | "checkbox"
  /** Direct uploads (FileUploader); the value is the list of file ids. */
  | "files";

export interface FieldSpec {
  name: string;
  label: string;
  kind?: FieldKind;
  required?: boolean;
  hint?: string;
  options?: readonly { value: string; label: string; hint?: string }[];
  /** For "files": the upload purpose, picker filter, camera button and cap. */
  upload?: {
    purpose: string;
    accept: string;
    camera?: boolean;
    maxFiles?: number;
    /** Tests only: a fake transport. */
    transport?: UploadTransport;
  };
  /** Shown only when this returns true for the current values. */
  when?: (values: FieldValues) => boolean;
}

export interface SchemaFormDrawerProps<T> {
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
  action: (values: unknown) => Promise<ActionResult<T>>;
  success: string;
  /** After a success, before the page refreshes (warnings, navigation). */
  onDone?: (value: T) => void;
  /** Send an idempotency key: for actions marked idempotent (money, documents). */
  idempotent?: boolean;
}

export function SchemaFormDrawer<T>({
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
}: SchemaFormDrawerProps<T>) {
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
  // Uploads still running: the submit waits for them (their ids aren't final yet).
  const uploading = useRef(new Set<string>());
  const tUi = useTranslations("ui");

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
          if (uploading.current.size > 0) {
            for (const name of uploading.current) {
              form.setError(name, { message: tUi("files.wait") });
            }
            return;
          }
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
          .map((f) =>
            f.kind === "files" ? (
              <FilesInput
                key={f.name}
                spec={f}
                onBusy={(busy) => {
                  if (busy) uploading.current.add(f.name);
                  else uploading.current.delete(f.name);
                }}
              />
            ) : (
              <FieldInput key={f.name} spec={f} />
            ),
          )}
      </Form>
    </FormDrawer>
  );
}

/** Uploads straight to the storage; the form value is the ids of the files that arrived. */
function FilesInput({ spec, onBusy }: { spec: FieldSpec; onBusy: (busy: boolean) => void }) {
  const { field, fieldState } = useController({ name: spec.name });
  const error = useFieldError(fieldState.error?.message);
  const upload = spec.upload;
  if (!upload) throw new Error(`files field "${spec.name}" needs an upload spec`);
  const onChange = field.onChange;
  // Unmounted mid-upload (the field hidden by `when`): its uploads are aborted, so not busy.
  const onBusyRef = useRef(onBusy);
  useEffect(() => {
    onBusyRef.current = onBusy;
  });
  useEffect(() => () => onBusyRef.current(false), []);
  return (
    <div className="flex flex-col gap-1">
      <FileUploader
        label={spec.label}
        hint={spec.hint}
        purpose={upload.purpose}
        accept={upload.accept}
        camera={upload.camera}
        maxFiles={upload.maxFiles}
        transport={upload.transport}
        onChange={({ fileIds, busy }) => {
          onBusy(busy);
          onChange(fileIds);
        }}
      />
      {error ? (
        <p role="alert" className="text-secondary text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function FieldInput({ spec }: { spec: FieldSpec }) {
  const t = useTranslations("ui");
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
                placeholder={t("choose")}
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
                        : kind === "password"
                          ? "password"
                          : "text"
                }
                inputMode={kind === "tel" ? "tel" : undefined}
                autoComplete={kind === "password" ? "new-password" : "off"}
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
export function useActionRunner() {
  const toast = useToast();
  const report = useProblem();
  const router = useRouter();
  return async function run<T>(call: () => Promise<ActionResult<T>>, success: string) {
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
