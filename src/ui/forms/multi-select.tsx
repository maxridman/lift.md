"use client";
/*
 * Searchable multiple select (ADR-099: meeting participants, reminders) on
 * base-ui Combobox in multiple mode. The picks show as chips inside the
 * field, each with its own remove button; typing filters the list.
 */
import { Combobox } from "@base-ui/react/combobox";
import { Check, X } from "lucide-react";
import { useTranslations } from "next-intl";

import { cn } from "../lib/cn";
import { controlBase } from "../primitives/control";
import type { SearchableOption } from "./searchable-select";

export interface MultiSelectProps {
  options: readonly SearchableOption[];
  value: readonly string[];
  onChange: (value: string[]) => void;
  placeholder?: string;
  invalid?: boolean;
  disabled?: boolean;
  /** At most this many picks; the rest of the list is disabled. */
  max?: number;
  id?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
  "aria-required"?: boolean;
  "aria-label"?: string;
}

export function MultiSelect({
  options,
  value,
  onChange,
  placeholder,
  invalid,
  disabled,
  max,
  id,
  ...aria
}: MultiSelectProps) {
  const t = useTranslations("shell.search");
  const tu = useTranslations("ui");
  const selected = value.flatMap((v) => options.find((o) => o.value === v) ?? []);
  const full = max !== undefined && selected.length >= max;
  return (
    <Combobox.Root<SearchableOption, true>
      multiple
      items={options as SearchableOption[]}
      value={selected}
      onValueChange={(picked) => onChange(picked.map((o) => o.value))}
      itemToStringLabel={(o) => o.label}
      isItemEqualToValue={(a, b) => a.value === b.value}
      disabled={disabled}
    >
      <Combobox.Chips
        className={cn(
          controlBase,
          "flex h-auto min-h-control-md flex-wrap items-center gap-1 py-1 max-md:min-h-touch",
        )}
      >
        <Combobox.Value>
          {(picked: SearchableOption[]) => (
            <>
              {picked.map((o) => (
                <Combobox.Chip
                  key={o.value}
                  aria-label={o.label}
                  className="inline-flex items-center gap-1 rounded-full bg-surface-muted ps-2 pe-1 text-label text-text"
                >
                  {o.label}
                  <Combobox.ChipRemove
                    aria-label={tu("removeItem", { item: o.label })}
                    className="flex size-5 items-center justify-center rounded-full text-text-muted hover:bg-surface-hover hover:text-text"
                  >
                    <X className="size-3" />
                  </Combobox.ChipRemove>
                </Combobox.Chip>
              ))}
              <Combobox.Input
                id={id}
                placeholder={picked.length === 0 ? placeholder : undefined}
                aria-invalid={invalid || aria["aria-invalid"] || undefined}
                aria-describedby={aria["aria-describedby"]}
                aria-required={aria["aria-required"]}
                aria-label={aria["aria-label"]}
                className="min-w-24 flex-1 bg-transparent text-body text-text outline-none placeholder:text-text-subtle"
              />
            </>
          )}
        </Combobox.Value>
      </Combobox.Chips>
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
                  disabled={full && !value.includes(o.value)}
                  className="relative flex cursor-default items-center gap-2 rounded-sm py-1.5 ps-2 pe-8 text-body text-text outline-none select-none data-disabled:opacity-50 data-highlighted:bg-surface-hover max-md:min-h-touch"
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
