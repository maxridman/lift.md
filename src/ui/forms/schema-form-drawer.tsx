"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import {
  type FieldValues,
  useController,
  useFieldArray,
  useForm,
  useFormContext,
  useFormState,
  useWatch,
} from "react-hook-form";
import type { z } from "zod";

import type { ActionResult } from "@/platform/action";
import type { IsoDate } from "@/platform/dates";

import { FileUploader } from "../files/file-uploader";
import type { UploadTransport } from "../files/upload-client";
import { Alert } from "../primitives/alert";
import { Button } from "../primitives/button";
import { Checkbox } from "../primitives/checkbox";
import { Input, Textarea } from "../primitives/input";
import { Select } from "../primitives/select";
import { useToast } from "../primitives/toast";
import { DateInput } from "./date-input";
import { Form, FormField, useFieldError } from "./form";
import { FormDrawer } from "./form-drawer";
import { LookupInput, type LookupOption } from "./lookup-input";
import { MoneyInput } from "./money-input";
import { announceSaved } from "./saved-event";
import { MultiSelect } from "./multi-select";
import { SearchableSelect } from "./searchable-select";
import { useIdempotencyKey } from "./use-idempotency-key";
import { callAction, useProblem } from "./use-problem";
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
  /** Several picks from `options` (chips); the value is the list of picked values. */
  | "multi"
  | "date"
  | "month"
  | "money"
  | "int"
  | "checkbox"
  /** Direct uploads (FileUploader); the value is the list of file ids. */
  | "files"
  /** A server search (`lookup`); the value is the picked option, which sets other fields. */
  | "lookup"
  /** A list of rows, each with the fields in `rows.fields` (document lines). */
  | "rows";

export interface FieldSpec {
  name: string;
  label: string;
  kind?: FieldKind;
  required?: boolean;
  /** Required only together with another field (see FormField). */
  conditional?: boolean;
  hint?: string;
  /** For "date": the latest day the calendar offers (e.g. today). */
  maxDate?: IsoDate;
  options?: readonly { value: string; label: string; hint?: string }[];
  /** For "multi": at most this many picks. */
  max?: number;
  /** For "files": the upload purpose, picker filter, camera button and cap. */
  upload?: {
    purpose: string;
    accept: string;
    /** false hides "Add files" (only the camera or handed-over files). */
    picker?: boolean;
    camera?: boolean;
    /** A "Voice note" button that records and uploads audio. */
    voice?: boolean;
    /** Files to upload when the form opens (recorded before it opened). */
    initialFiles?: readonly File[];
    maxFiles?: number;
    /** Tests only: a fake transport. */
    transport?: UploadTransport;
  };
  /**
   * For "lookup": the server search, and the fields a Clear sets (e.g. both
   * ids to null). A picked option sets its own `values`. The field's own name
   * holds the option for display; give it a name the schema ignores.
   */
  lookup?: {
    load: (query: string) => Promise<readonly LookupOption[]>;
    clear: FieldValues;
    placeholder?: string;
  };
  /** Shown only when this returns true for the current values. */
  when?: (values: FieldValues) => boolean;
  /** For "rows": the fields of one row, its legend, and adding or removing rows. */
  rows?: {
    fields: readonly FieldSpec[];
    legend: (index: number, row: FieldValues) => string;
    /** Rows can be added up to `max` (starting as `row`) and removed down to one. */
    add?: { label: string; removeLabel: string; row: FieldValues; max: number };
  };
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
  /** Live read-out under the fields (e.g. document totals), from the current values. */
  summary?: (values: FieldValues) => ReactNode;
  /**
   * Content above the fields that can fill them in (e.g. a company search):
   * `setValues` sets the given fields as if typed; the user can still edit them.
   */
  lead?: (form: FormFiller) => ReactNode;
}

export interface FormFiller {
  values: FieldValues;
  setValues: (values: FieldValues) => void;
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
  summary,
  lead,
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
          const result = await callAction(() =>
            action(idempotent ? submission.withKey(data) : data),
          );
          if (!result.ok) return report(result.problem, form.setError);
          submission.renew();
          announceSaved();
          toast.add({ tone: "success", title: success });
          onOpenChange(false);
          router.refresh();
          onDone?.(result.data);
        }}
      >
        {lead
          ? lead({
              values,
              setValues: (next) => {
                for (const [name, value] of Object.entries(next)) {
                  form.setValue(name, value, { shouldDirty: true, shouldValidate: false });
                }
                form.clearErrors(Object.keys(next));
              },
            })
          : null}
        {intro ? <Alert tone="info">{intro}</Alert> : null}
        {fields
          .filter((f) => !f.when || f.when(values))
          .map((f) =>
            f.kind === "rows" ? (
              <RowsInput key={f.name} spec={f} guideId={`${formId}.${f.name}`} />
            ) : f.kind === "files" ? (
              <FilesInput
                key={f.name}
                spec={f}
                guideId={`${formId}.${f.name}`}
                onBusy={(busy) => {
                  if (busy) uploading.current.add(f.name);
                  else uploading.current.delete(f.name);
                }}
              />
            ) : (
              // Named for on-screen guides (ADR-105): "<formId>.<field>".
              <FieldInput key={f.name} spec={f} guideId={`${formId}.${f.name}`} />
            ),
          )}
        {summary ? (
          <div role="status" aria-atomic="true" className="rounded-md bg-surface-muted p-3">
            {summary(values)}
          </div>
        ) : null}
      </Form>
    </FormDrawer>
  );
}

/** Uploads straight to the storage; the form value is the ids of the files that arrived. */
function FilesInput({
  spec,
  guideId,
  onBusy,
}: {
  spec: FieldSpec;
  guideId: string;
  onBusy: (busy: boolean) => void;
}) {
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
        picker={upload.picker}
        camera={upload.camera}
        voice={upload.voice}
        initialFiles={upload.initialFiles}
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

/** Repeating rows (lines of a document): a fieldset per row, named `<name>.<i>.<field>`. */
function RowsInput({ spec, guideId }: { spec: FieldSpec; guideId: string }) {
  const { fields, append, remove } = useFieldArray({ name: spec.name });
  const values = (useWatch({ name: spec.name }) ?? []) as FieldValues[];
  const { errors } = useFormState({ name: spec.name });
  const addRef = useRef<HTMLButtonElement>(null);
  const rows = spec.rows;
  if (!rows) throw new Error(`rows field "${spec.name}" needs a rows spec`);
  // A problem with the list itself (too few, too many), not with one field.
  const listError = errors[spec.name] as
    { message?: string; root?: { message?: string } } | undefined;
  const error = useFieldError(listError?.message ?? listError?.root?.message);
  const add = rows.add;
  const labelId = `${spec.name}-rows-label`;
  return (
    <div
      role="group"
      aria-labelledby={labelId}
      data-guide={guideId}
      className="flex flex-col gap-field"
    >
      <p id={labelId} className="text-label font-medium text-text">
        {spec.label}
      </p>
      {fields.map((row, i) => {
        const legend = rows.legend(i, values[i] ?? {});
        return (
          <fieldset
            key={row.id}
            className="flex flex-col gap-field rounded-md border border-border p-3"
          >
            <legend className="px-1 text-label text-text">{legend}</legend>
            {rows.fields.map((f) => (
              <FieldInput key={f.name} spec={{ ...f, name: `${spec.name}.${i}.${f.name}` }} />
            ))}
            {add && fields.length > 1 ? (
              <div className="flex justify-end">
                <Button
                  size="sm"
                  variant="ghost"
                  iconLeft={<Trash2 />}
                  aria-label={`${add.removeLabel}: ${legend}`}
                  onClick={() => {
                    remove(i);
                    addRef.current?.focus();
                  }}
                >
                  {add.removeLabel}
                </Button>
              </div>
            ) : null}
          </fieldset>
        );
      })}
      {error ? (
        <p role="alert" className="text-secondary text-danger">
          {error}
        </p>
      ) : null}
      {add ? (
        <div>
          <Button
            ref={addRef}
            variant="secondary"
            iconLeft={<Plus />}
            disabled={fields.length >= add.max}
            onClick={() => append({ ...add.row })}
          >
            {add.label}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function FieldInput({ spec, guideId }: { spec: FieldSpec; guideId?: string }) {
  const t = useTranslations("ui");
  const { setValue } = useFormContext();
  const kind = spec.kind ?? "text";
  return (
    <FormField<FieldValues, string>
      name={spec.name}
      label={spec.label}
      hint={spec.hint}
      required={spec.required}
      conditional={spec.conditional}
      guideId={guideId}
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
                // "" is a real option ("none"); only a cleared selection (null) is ignored.
                onChange={(v) => v !== null && onChange(v)}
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
          case "multi":
            return (
              <MultiSelect
                {...aria}
                invalid={invalid}
                value={Array.isArray(value) ? (value as string[]) : []}
                onChange={onChange}
                placeholder={t("choose")}
                options={spec.options ?? []}
                {...(spec.max !== undefined ? { max: spec.max } : {})}
              />
            );
          case "lookup": {
            const lookup = spec.lookup;
            if (!lookup) throw new Error(`lookup field "${spec.name}" needs a lookup spec`);
            return (
              <LookupInput
                {...aria}
                value={(value as LookupOption | null) ?? null}
                load={lookup.load}
                placeholder={lookup.placeholder}
                onChange={(picked) => {
                  const set = picked ? picked.values : lookup.clear;
                  for (const [field, v] of Object.entries(set)) {
                    setValue(field, v, { shouldDirty: true });
                  }
                  onChange(picked);
                }}
              />
            );
          }
          case "date":
            return (
              <DateInput
                {...aria}
                name={name}
                max={spec.maxDate}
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
  /** `success` may be built from the action's result (e.g. "1 updated, 2 unchanged"). */
  return async function run<T>(
    call: () => Promise<ActionResult<T>>,
    success: string | ((data: T) => string),
  ) {
    const result = await callAction(call);
    if (!result.ok) {
      report(result.problem);
      throw new Error(result.problem.code);
    }
    announceSaved();
    toast.add({
      tone: "success",
      title: typeof success === "function" ? success(result.data) : success,
    });
    router.refresh();
    return result.data;
  };
}
