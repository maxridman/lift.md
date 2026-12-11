"use client";
/*
 * Half-open range [from, to): `to` is the first day the state no longer
 * applies (e.g. "back in service on"). "Still ongoing" clears `to`.
 */
import { useTranslations } from "next-intl";
import { useId, type ReactNode } from "react";
import type { IsoDate } from "@/platform/dates";
import { Checkbox } from "../primitives/checkbox";
import { Label } from "../primitives/field";
import { DateInput } from "./date-input";

export interface DateRange {
  from: IsoDate | null;
  to: IsoDate | null;
}

export interface DateRangePickerProps {
  value: DateRange;
  onChange: (value: DateRange) => void;
  fromLabel: ReactNode;
  /** Label for the exclusive end, e.g. "Back in service on". */
  toLabel: ReactNode;
  /** Offer "still ongoing" (to = null). */
  allowOpenEnd?: boolean;
  error?: ReactNode;
}

/** True when the range is complete and well ordered (to after from). */
export function isValidRange(r: DateRange, allowOpenEnd: boolean): boolean {
  if (!r.from) return false;
  if (r.to === null) return allowOpenEnd;
  return r.to > r.from;
}

export function DateRangePicker({
  value,
  onChange,
  fromLabel,
  toLabel,
  allowOpenEnd = false,
  error,
}: DateRangePickerProps) {
  const t = useTranslations("ui");
  const id = useId();
  const ongoing = allowOpenEnd && value.to === null && value.from !== null;
  return (
    <fieldset className="flex flex-col gap-2" aria-describedby={error ? `${id}-err` : undefined}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-from`}>{fromLabel}</Label>
          <DateInput
            id={`${id}-from`}
            value={value.from}
            onChange={(from) => onChange({ ...value, from })}
            invalid={!!error}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-to`}>{toLabel}</Label>
          <DateInput
            id={`${id}-to`}
            value={value.to}
            min={value.from ?? undefined}
            disabled={ongoing}
            onChange={(to) => onChange({ ...value, to })}
            invalid={!!error}
          />
        </div>
      </div>
      {allowOpenEnd ? (
        <Checkbox
          label={t("stillOngoing")}
          checked={ongoing}
          onCheckedChange={(checked) => onChange({ ...value, to: checked ? null : value.to })}
        />
      ) : null}
      {error ? (
        <p id={`${id}-err`} className="text-secondary text-danger">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
