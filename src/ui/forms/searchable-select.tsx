"use client";
/* Searchable single select on base-ui Combobox (TailAdmin combobox, restyled). */
import { Combobox } from "@base-ui/react/combobox";
import { Check, ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "../lib/cn";
import { controlBase, controlHeight } from "../primitives/control";

export interface SearchableOption {
  value: string;
  label: string;
  hint?: string;
}

export interface SearchableSelectProps {
  options: readonly SearchableOption[];
  value: string | null;
  onChange: (value: string | null) => void;
  placeholder?: string;
  invalid?: boolean;
  disabled?: boolean;
  id?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
  "aria-required"?: boolean;
  "aria-label"?: string;
}

export function SearchableSelect({
  options,
  value,
  onChange,
  placeholder,
  invalid,
  disabled,
  id,
  ...aria
}: SearchableSelectProps) {
  const t = useTranslations("shell.search");
  const selected = options.find((o) => o.value === value) ?? null;
  return (
    <Combobox.Root<SearchableOption>
      items={options as SearchableOption[]}
      value={selected}
      onValueChange={(o) => onChange(o?.value ?? null)}
      itemToStringLabel={(o) => o.label}
      isItemEqualToValue={(a, b) => a.value === b.value}
      disabled={disabled}
    >
      <div className="relative w-full">
        <Combobox.Input
          id={id}
          placeholder={placeholder}
          aria-invalid={invalid || aria["aria-invalid"] || undefined}
          aria-describedby={aria["aria-describedby"]}
          aria-required={aria["aria-required"]}
          aria-label={aria["aria-label"]}
          className={cn(controlBase, controlHeight.md, "pe-9")}
        />
        <Combobox.Trigger
          aria-hidden="true"
          tabIndex={-1}
          className="absolute end-2 top-1/2 flex -translate-y-1/2 text-text-subtle"
        >
          <ChevronDown className="size-4" />
        </Combobox.Trigger>
      </div>
      <Combobox.Portal>
        <Combobox.Positioner sideOffset={4} className="z-50 outline-none">
          <Combobox.Popup className="max-h-72 w-(--anchor-width) overflow-y-auto rounded-md border border-border bg-surface-raised p-1 shadow-overlay outline-none">
            <Combobox.Empty className="px-2 py-3 text-center text-body text-text-muted empty:hidden">
              {t("empty")}
            </Combobox.Empty>
            <Combobox.List>
              {(o: SearchableOption) => (
                <Combobox.Item
                  key={o.value}
                  value={o}
                  className="relative flex cursor-default items-center gap-2 rounded-sm py-1.5 ps-2 pe-8 text-body text-text outline-none select-none data-highlighted:bg-surface-hover max-md:min-h-touch"
                >
                  <span className="flex-1 truncate">{o.label}</span>
                  {o.hint ? <span className="text-secondary text-text-muted">{o.hint}</span> : null}
                  <Combobox.ItemIndicator className="absolute end-2 flex text-primary">
                    <Check className="size-4" />
                  </Combobox.ItemIndicator>
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}
