"use client";
import { formatDate, formatDateTime, formatRelative, type UiLocale } from "@/platform/dates";
import { useLocale, useNow } from "next-intl";
import { cn } from "../lib/cn";

export interface DateTextProps {
  value: string | Date;
  format?: "date" | "datetime" | "relative";
  className?: string;
}

/** Dates in Europe/Chisinau as dd.MM.yyyy; relative shows the exact time on hover. */
export function DateText({ value, format = "date", className }: DateTextProps) {
  const locale = useLocale() as UiLocale;
  const now = useNow({ updateInterval: format === "relative" ? 60_000 : undefined });
  const iso = typeof value === "string" ? value : value.toISOString();
  const text =
    format === "date"
      ? formatDate(value)
      : format === "datetime"
        ? formatDateTime(value)
        : formatRelative(value, now, locale);
  return (
    <time
      dateTime={iso}
      title={format === "relative" ? formatDateTime(value) : undefined}
      className={cn("whitespace-nowrap numeric", className)}
    >
      {text}
    </time>
  );
}
