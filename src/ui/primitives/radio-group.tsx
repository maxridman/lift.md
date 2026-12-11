"use client";
/* Adapted from TailAdmin free v2.5.2 (MIT). Restyled with tokens. */
import { Radio as RadioPrimitive } from "@base-ui/react/radio";
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group";
import { useId, type ReactNode } from "react";
import { cn } from "../lib/cn";

export interface RadioOption<V extends string = string> {
  value: V;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
}

export interface RadioGroupProps<V extends string = string> extends Omit<
  RadioGroupPrimitive.Props,
  "value" | "defaultValue" | "onValueChange"
> {
  options: readonly RadioOption<V>[];
  value?: V;
  defaultValue?: V;
  onValueChange?: (value: V) => void;
  orientation?: "vertical" | "horizontal";
}

export function RadioGroup<V extends string = string>({
  options,
  className,
  orientation = "vertical",
  onValueChange,
  ...props
}: RadioGroupProps<V>) {
  const base = useId();
  return (
    <RadioGroupPrimitive
      data-slot="radio-group"
      className={cn(
        "flex gap-3",
        orientation === "vertical" ? "flex-col" : "flex-row flex-wrap",
        className,
      )}
      onValueChange={(v) => onValueChange?.(v as V)}
      {...props}
    >
      {options.map((o) => {
        const id = `r${base}${o.value}`;
        return (
          <div key={o.value} className="flex items-start gap-2">
            <RadioPrimitive.Root
              id={id}
              value={o.value}
              disabled={o.disabled}
              className={cn(
                "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border border-border-strong bg-surface outline-none",
                "data-checked:border-primary-solid data-disabled:cursor-not-allowed data-disabled:opacity-50",
              )}
            >
              <RadioPrimitive.Indicator className="size-2 rounded-full bg-primary-solid" />
            </RadioPrimitive.Root>
            <div className="flex flex-col">
              <label htmlFor={id} className="text-body text-text select-none">
                {o.label}
              </label>
              {o.description ? (
                <p className="text-secondary text-text-muted">{o.description}</p>
              ) : null}
            </div>
          </div>
        );
      })}
    </RadioGroupPrimitive>
  );
}
