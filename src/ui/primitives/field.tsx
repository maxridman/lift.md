"use client";
/*
 * lift.md Field: label + control + hint + error, wiring ids and
 * aria-describedby. The child must accept `id`, `aria-describedby`,
 * `aria-invalid` and `aria-required`; pass a render function for anything else.
 */
import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from "react";
import { cn } from "../lib/cn";

export interface FieldControlProps {
  id: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
  "aria-required"?: boolean;
}

export interface FieldProps {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  /** Text shown after the label when the field is optional, e.g. "(optional)". */
  optionalLabel?: ReactNode;
  id?: string;
  className?: string;
  /** Name for on-screen guides (ADR-105), listed in the help module's GUIDE_TARGETS. */
  guideId?: string;
  children: ReactElement<FieldControlProps> | ((props: FieldControlProps) => ReactNode);
}

export function Field({
  label,
  hint,
  error,
  required,
  optionalLabel,
  id: idProp,
  className,
  guideId,
  children,
}: FieldProps) {
  const autoId = useId();
  const id = idProp ?? `f${autoId}`;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(" ") || undefined;
  const controlProps: FieldControlProps = {
    id,
    "aria-describedby": describedBy,
    "aria-invalid": error ? true : undefined,
    "aria-required": required || undefined,
  };

  return (
    <div
      data-slot="field"
      data-guide={guideId}
      data-invalid={error ? true : undefined}
      className={cn("flex flex-col gap-1.5", className)}
    >
      <Label htmlFor={id}>
        {label}
        {required ? (
          <span aria-hidden="true" className="text-danger">
            *
          </span>
        ) : optionalLabel ? (
          <span className="font-normal text-text-subtle">{optionalLabel}</span>
        ) : null}
      </Label>
      {typeof children === "function"
        ? children(controlProps)
        : isValidElement(children)
          ? cloneElement(children, controlProps)
          : children}
      {error ? (
        <p id={errorId} className="text-secondary text-danger">
          {error}
        </p>
      ) : null}
      {hint ? (
        <p id={hintId} className="text-secondary text-text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function Label({ className, ...props }: React.ComponentProps<"label">) {
  return (
    <label
      data-slot="label"
      className={cn("inline-flex items-center gap-1 text-label text-text", className)}
      {...props}
    />
  );
}
