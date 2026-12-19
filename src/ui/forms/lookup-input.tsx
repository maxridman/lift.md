"use client";
/*
 * A form value picked by searching the server (e.g. the elevator or project a
 * task is about): `SearchCombobox` until something is picked, then the pick
 * with a Clear button. The value is the picked option; its `values` are the
 * ids the form sends (SchemaFormDrawer's `lookup` field copies them).
 */
import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";
import type { FieldValues } from "react-hook-form";

import { cn } from "../lib/cn";
import { IconButton } from "../primitives/button";
import { controlBase, controlHeight } from "../primitives/control";
import { SearchCombobox } from "./search-combobox";

export interface LookupOption {
  key: string;
  label: string;
  /** Secondary text on the right (e.g. the client, or "Project"). */
  hint?: string;
  /** The form fields this option sets when picked (e.g. `{ elevatorId, projectId: null }`). */
  values: FieldValues;
}

export interface LookupInputProps {
  value: LookupOption | null;
  onChange: (value: LookupOption | null) => void;
  load: (query: string) => Promise<readonly LookupOption[]>;
  minLength?: number;
  placeholder?: string;
  id?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
  disabled?: boolean;
}

export function LookupInput({
  value,
  onChange,
  load,
  minLength,
  placeholder,
  id,
  disabled,
  ...aria
}: LookupInputProps) {
  const t = useTranslations("ui.lookup");
  // After Clear, focus goes to the search box that replaces the pick.
  const cleared = useRef(false);
  useEffect(() => {
    if (value || !cleared.current || !id) return;
    cleared.current = false;
    document.getElementById(id)?.focus();
  }, [value, id]);

  if (value) {
    return (
      <div
        className={cn(
          controlBase,
          controlHeight.md,
          "flex items-center gap-2 pe-1",
          aria["aria-invalid"] && "border-danger",
        )}
      >
        <output
          id={id}
          aria-describedby={aria["aria-describedby"]}
          aria-invalid={aria["aria-invalid"]}
          className="flex-1 truncate"
        >
          {value.label}
        </output>
        {value.hint ? (
          <span className="truncate text-secondary text-text-muted">{value.hint}</span>
        ) : null}
        <IconButton
          size="sm"
          label={t("clear", { label: value.label })}
          disabled={disabled}
          onClick={() => {
            cleared.current = true;
            onChange(null);
          }}
        >
          <X aria-hidden="true" />
        </IconButton>
      </div>
    );
  }
  return (
    <SearchCombobox<LookupOption>
      id={id}
      aria-describedby={aria["aria-describedby"]}
      load={load}
      toOption={(o) => o}
      onSelect={onChange}
      minLength={minLength}
      placeholder={placeholder ?? t("placeholder")}
      disabled={disabled}
    />
  );
}
