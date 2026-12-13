"use client";
import {
  formatDate,
  formatDateTime,
  formatListDate,
  formatRelative,
  type UiLocale,
} from "@/platform/dates";
import { useLocale, useNow } from "next-intl";
import { cn } from "../lib/cn";

export interface DateTextProps {
  value: string | Date;
  format?: "date" | "datetime" | "relative" | "list";
  className?: string;
}

/**
 * Dates in Europe/Chisinau as dd.MM.yyyy; relative and list (Gmail style:
 * time today, "12 Dec" this year) show the exact time on hover.
 */
export function DateText({ value, format = "date", className }: DateTextProps) {
  const locale = useLocale() as UiLocale;
  const now = useNow({ updateInterval: format === "relative" ? 60_000 : undefined });
  const iso = typeof value === "string" ? value : value.toISOString();
  const text =
    format === "date"
      ? formatDate(value)
      : format === "datetime"
        ? formatDateTime(value)
        : format === "list"
          ? formatListDate(value, now, locale)
          : formatRelative(value, now, locale);
  return (
    <time
      dateTime={iso}
      title={format === "relative" || format === "list" ? formatDateTime(value) : undefined}
      className={cn("whitespace-nowrap numeric", className)}
    >
      {text}
    </time>
  );
}
