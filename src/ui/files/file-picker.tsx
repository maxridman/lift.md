"use client";

import { FileText } from "lucide-react";

import { cn } from "../lib/cn";
import { buttonVariants } from "../primitives/button";
import { Field } from "../primitives/field";

/**
 * One file chosen for a server-side upload (imports): a native file input
 * shown as a button, with the chosen name read out politely. The caller
 * checks size and type and passes `error`; the server checks again.
 */
export function FilePicker({
  label,
  accept,
  file,
  onPick,
  error,
  disabled = false,
  chooseLabel,
  noFileLabel,
  guideId,
  icon = <FileText aria-hidden="true" />,
}: {
  label: React.ReactNode;
  /** For the file dialog, e.g. ".xml,application/xml". */
  accept: string;
  file: File | null;
  onPick(file: File | null): void;
  error?: string | null;
  disabled?: boolean;
  chooseLabel: React.ReactNode;
  noFileLabel: React.ReactNode;
  /** Name for on-screen guides (ADR-105). */
  guideId?: string;
  icon?: React.ReactNode;
}) {
  return (
    <Field label={label} error={error ?? undefined} required guideId={guideId}>
      {(control) => (
        <div className="flex flex-wrap items-center gap-3">
          <input
            {...control}
            type="file"
            className="peer sr-only"
            accept={accept}
            onChange={(e) => onPick(e.currentTarget.files?.[0] ?? null)}
            disabled={disabled}
          />
          <label
            htmlFor={control.id}
            aria-hidden="true"
            className={cn(
              buttonVariants({ variant: "secondary" }),
              "cursor-pointer peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary peer-disabled:opacity-50",
            )}
          >
            {icon}
            {chooseLabel}
          </label>
          <span aria-live="polite" className="min-w-0 truncate text-body text-text-muted">
            {file ? file.name : noFileLabel}
          </span>
        </div>
      )}
    </Field>
  );
}
