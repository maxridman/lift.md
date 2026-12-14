"use client";
/*
 * Date input on flatpickr (as in TailAdmin's date picker) with ro/ru locales:
 * type dd.MM.yyyy or pick from the calendar. Value is an ISO date string.
 */
import flatpickr from "flatpickr";
import { Russian } from "flatpickr/dist/l10n/ru.js";
import { Romanian } from "flatpickr/dist/l10n/ro.js";
import type { Instance } from "flatpickr/dist/types/instance";
import { CalendarDays } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, type ComponentProps } from "react";
import type { IsoDate } from "@/platform/dates";
import { cn } from "../lib/cn";
import { controlBase, controlHeight } from "../primitives/control";

const LOCALES = { ro: Romanian, ru: Russian } as const;

/** Local calendar date (flatpickr gives local midnight) to ISO yyyy-MM-dd. */
export function toIsoDate(d: Date): IsoDate {
  const y = d.getFullYear().toString().padStart(4, "0");
  const m = (d.getMonth() + 1).toString().padStart(2, "0");
  const day = d.getDate().toString().padStart(2, "0");
  return `${y}-${m}-${day}` as IsoDate;
}

export interface DateInputProps extends Omit<
  ComponentProps<"input">,
  "value" | "defaultValue" | "onChange" | "type" | "size" | "min" | "max"
> {
  value: IsoDate | null;
  onChange: (value: IsoDate | null) => void;
  min?: IsoDate;
  max?: IsoDate;
  invalid?: boolean;
}

function localDay(day: IsoDate): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y!, m! - 1, d!);
}

export function DateInput({
  value,
  onChange,
  min,
  max,
  invalid,
  className,
  disabled,
  ...props
}: DateInputProps) {
  const t = useTranslations("ui");
  const ref = useRef<HTMLInputElement>(null);
  const fp = useRef<Instance | null>(null);
  const locale = useLocale();
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });

  useEffect(() => {
    if (!ref.current) return;
    const instance = flatpickr(ref.current, {
      dateFormat: "d.m.Y",
      allowInput: true,
      disableMobile: true,
      locale: { ...(LOCALES[locale as keyof typeof LOCALES] ?? {}), firstDayOfWeek: 1 },
      onChange: (dates) => onChangeRef.current(dates[0] ? toIsoDate(dates[0]) : null),
      onClose: (_dates, str, self) => {
        if (str.trim() === "") onChangeRef.current(null);
        else self.setDate(str, true, "d.m.Y");
      },
    });
    fp.current = instance;
    return () => {
      instance.destroy();
      fp.current = null;
    };
  }, [locale]);

  useEffect(() => {
    // As local midnights: a plain "2026-12-14" would be parsed with the d.m.Y display format.
    fp.current?.set("minDate", min ? localDay(min) : undefined);
    fp.current?.set("maxDate", max ? localDay(max) : undefined);
    // locale: the flatpickr instance is recreated on a language switch.
  }, [min, max, locale]);

  useEffect(() => {
    if (!fp.current) return;
    const current = fp.current.selectedDates[0];
    if (value === null) {
      if (current) fp.current.clear(false);
    } else if (!current || toIsoDate(current) !== value) {
      fp.current.setDate(value, false, "Y-m-d");
    }
  }, [value, locale]);

  return (
    <div data-slot="date-input" className="relative w-full">
      <input
        ref={ref}
        type="text"
        inputMode="numeric"
        placeholder={t("datePlaceholder")}
        autoComplete="off"
        disabled={disabled}
        aria-invalid={invalid || props["aria-invalid"] || undefined}
        className={cn(controlBase, controlHeight.md, "pe-9 numeric", className)}
        {...props}
      />
      <CalendarDays
        aria-hidden="true"
        className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-text-subtle"
      />
    </div>
  );
}
