"use client";
/* Adapted from TailAdmin free v2.5.2 (MIT). Restyled with tokens. */
import { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox";
import { Switch as SwitchPrimitive } from "@base-ui/react/switch";
import { Check, Minus } from "lucide-react";
import { useId, type ReactNode } from "react";
import { cn } from "../lib/cn";

export interface CheckboxProps extends CheckboxPrimitive.Root.Props {
  label?: ReactNode;
  description?: ReactNode;
}

export function Checkbox({ className, label, description, id: idProp, ...props }: CheckboxProps) {
  const autoId = useId();
  const id = idProp ?? `cb${autoId}`;
  const box = (
    <CheckboxPrimitive.Root
      id={id}
      data-slot="checkbox"
      aria-describedby={description ? `${id}-desc` : undefined}
      className={cn(
        "peer flex size-4 shrink-0 items-center justify-center rounded-sm border border-border-strong bg-surface",
        "transition-colors duration-(--duration-fast) outline-none",
        // Border in `primary` (black in light, yellow in dark) keeps the checked state at 3:1+ against the surface.
        "data-checked:border-primary data-checked:bg-primary-solid data-checked:text-on-primary",
        "data-indeterminate:border-primary data-indeterminate:bg-primary-solid data-indeterminate:text-on-primary",
        "aria-invalid:border-danger data-disabled:cursor-not-allowed data-disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator
        className="flex"
        render={(p, state) => (
          <span {...p}>
            {state.indeterminate ? <Minus className="size-3" /> : <Check className="size-3" />}
          </span>
        )}
      />
    </CheckboxPrimitive.Root>
  );
  if (!label) return box;
  return (
    <div className="flex items-start gap-2">
      <span className="flex h-5 items-center">{box}</span>
      <div className="flex flex-col">
        <label htmlFor={id} className="text-body text-text select-none">
          {label}
        </label>
        {description ? (
          <p id={`${id}-desc`} className="text-secondary text-text-muted">
            {description}
          </p>
        ) : null}
      </div>
    </div>
  );
}

export interface SwitchProps extends SwitchPrimitive.Root.Props {
  label?: ReactNode;
  description?: ReactNode;
}

export function Switch({ className, label, description, id: idProp, ...props }: SwitchProps) {
  const autoId = useId();
  const id = idProp ?? `sw${autoId}`;
  const control = (
    <SwitchPrimitive.Root
      id={id}
      data-slot="switch"
      aria-describedby={description ? `${id}-desc` : undefined}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full bg-border-strong p-0.5",
        "transition-colors duration-(--duration-fast) outline-none data-checked:bg-primary-solid",
        "data-checked:ring-1 data-checked:ring-primary data-checked:ring-inset",
        "data-disabled:cursor-not-allowed data-disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="size-4 rounded-full bg-white shadow-sticky transition-transform duration-(--duration-fast) data-checked:translate-x-4 data-checked:bg-on-primary rtl:data-checked:-translate-x-4" />
    </SwitchPrimitive.Root>
  );
  if (!label) return control;
  return (
    <div className="flex items-start gap-3">
      {control}
      <div className="flex flex-col">
        <label htmlFor={id} className="text-body text-text select-none">
          {label}
        </label>
        {description ? (
          <p id={`${id}-desc`} className="text-secondary text-text-muted">
            {description}
          </p>
        ) : null}
      </div>
    </div>
  );
}
