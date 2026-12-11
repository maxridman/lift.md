"use client";
/*
 * Adapted from TailAdmin free v2.5.2 (MIT) select.tsx. Restyled with tokens
 * and wrapped in an options-based API per docs/UI-COMPONENTS.md.
 */
import { Select as SelectPrimitive } from "@base-ui/react/select";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "../lib/cn";
import { controlBase, controlHeight, type ControlSize } from "./control";

export interface SelectOption<V extends string = string> {
  value: V;
  label: string;
  disabled?: boolean;
}

export interface SelectProps<V extends string = string> {
  options: readonly SelectOption<V>[];
  value?: V | null;
  defaultValue?: V | null;
  onChange?: (value: V | null) => void;
  placeholder?: string;
  invalid?: boolean;
  disabled?: boolean;
  required?: boolean;
  name?: string;
  size?: ControlSize;
  id?: string;
  className?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
  "aria-required"?: boolean;
}

export function Select<V extends string = string>({
  options,
  value,
  defaultValue,
  onChange,
  placeholder,
  invalid,
  disabled,
  required,
  name,
  size = "md",
  id,
  className,
  ...aria
}: SelectProps<V>) {
  const items = options.map((o) => ({ value: o.value, label: o.label }));
  return (
    <SelectPrimitive.Root<V>
      items={items}
      value={value}
      defaultValue={defaultValue}
      onValueChange={(v) => onChange?.(v)}
      disabled={disabled}
      required={required}
      name={name}
    >
      <SelectPrimitive.Trigger
        id={id}
        data-slot="select-trigger"
        aria-label={aria["aria-label"]}
        aria-describedby={aria["aria-describedby"]}
        aria-invalid={invalid || aria["aria-invalid"] || undefined}
        aria-required={aria["aria-required"]}
        className={cn(
          controlBase,
          controlHeight[size],
          "group flex items-center justify-between gap-2 text-start data-popup-open:border-primary",
          className,
        )}
      >
        <SelectPrimitive.Value
          className="truncate data-placeholder:text-text-subtle"
          placeholder={placeholder}
        />
        <SelectPrimitive.Icon className="flex text-text-subtle transition-transform group-data-popup-open:rotate-180">
          <ChevronDown className="size-4" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Positioner
          sideOffset={4}
          alignItemWithTrigger={false}
          className="z-50 outline-none"
        >
          <SelectPrimitive.Popup
            data-slot="select-content"
            className={cn(
              "max-h-(--available-height) min-w-(--anchor-width) overflow-y-auto rounded-md border border-border bg-surface-raised p-1 shadow-overlay outline-none",
              "origin-(--transform-origin) data-closed:animate-out data-closed:fade-out-0 data-open:animate-in data-open:fade-in-0",
            )}
          >
            <SelectPrimitive.List>
              {options.map((o) => (
                <SelectPrimitive.Item
                  key={o.value}
                  value={o.value}
                  disabled={o.disabled}
                  className={cn(
                    "relative flex cursor-default items-center rounded-sm py-1.5 ps-2 pe-8 text-body text-text outline-none select-none",
                    "data-disabled:opacity-50 data-highlighted:bg-surface-hover max-md:min-h-touch",
                  )}
                >
                  <SelectPrimitive.ItemText>{o.label}</SelectPrimitive.ItemText>
                  <SelectPrimitive.ItemIndicator className="absolute end-2 flex text-primary">
                    <Check className="size-4" />
                  </SelectPrimitive.ItemIndicator>
                </SelectPrimitive.Item>
              ))}
            </SelectPrimitive.List>
          </SelectPrimitive.Popup>
        </SelectPrimitive.Positioner>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
