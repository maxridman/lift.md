"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { formatMonth, type UiLocale } from "@/platform/dates";
import { BarChart, Card, Tabs } from "@/ui";

import type { ActivityBucket } from "../db/review";
import { ACTIVITY_BUCKETS, type ActivityPoint } from "../service/activity";

/**
 * The problems chart (Max, 2026-12-14): field reports and lift stops per
 * day, week, month, quarter or year, so the office sees when issues pile up.
 */
export function QueriesActivity({
  activity,
}: {
  activity: Record<ActivityBucket, ActivityPoint[]>;
}) {
  const t = useTranslations("telegram.queries.activity");
  const locale = useLocale() as UiLocale;
  const [bucket, setBucket] = useState<ActivityBucket>("day");
  const label = (start: string) => periodLabel(bucket, start, locale);
  return (
    <Card title={t("title")} description={t("hint")}>
      <Tabs
        panels={false}
        value={bucket}
        onValueChange={setBucket}
        items={ACTIVITY_BUCKETS.map((b) => ({ value: b, label: t(`by.${b}`) }))}
      />
      <div className="mt-4">
        <BarChart
          label={t("chart", { by: t(`by.${bucket}`) })}
          data={activity[bucket].map((p) => ({
            period: label(p.start),
            reports: p.reports,
            stops: p.stops,
          }))}
          categoryKey="period"
          series={[
            { key: "reports", label: t("reports") },
            { key: "stops", label: t("stops") },
          ]}
          height={220}
        />
      </div>
    </Card>
  );
}

/** Pure: how a period is named on the chart axis. */
export function periodLabel(bucket: ActivityBucket, start: string, locale: UiLocale): string {
  const [y, m, d] = start.split("-");
  switch (bucket) {
    case "day":
    case "week":
      return `${d}.${m}`;
    case "month":
      return formatMonth(start.slice(0, 7), locale);
    case "quarter":
      return `Q${Math.floor((Number(m) - 1) / 3) + 1} ${y}`;
    case "year":
      return y ?? start;
  }
}
