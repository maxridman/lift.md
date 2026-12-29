"use client";
/*
 * Public chart components. The library is lazy-loaded on the client only
 * (next/dynamic, ssr:false); each chart also renders a visually hidden data
 * table so the numbers are never colour- or pointer-only.
 */
import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { cn } from "../lib/cn";
import { formatValue, seriesColor } from "./format";
import type { CartesianChartProps, DonutChartProps, SparklineProps } from "./types";

function Placeholder({ height }: { height: number }) {
  return (
    <div
      aria-hidden="true"
      className="w-full animate-pulse rounded-md bg-surface-muted"
      style={{ height }}
    />
  );
}

const LineImpl = dynamic(() => import("./adapter").then((m) => m.LineChartImpl), {
  ssr: false,
  loading: () => <Placeholder height={280} />,
});
const BarImpl = dynamic(() => import("./adapter").then((m) => m.BarChartImpl), {
  ssr: false,
  loading: () => <Placeholder height={280} />,
});
const DonutImpl = dynamic(() => import("./adapter").then((m) => m.DonutChartImpl), {
  ssr: false,
  loading: () => <Placeholder height={220} />,
});
const SparkImpl = dynamic(() => import("./adapter").then((m) => m.SparklineImpl), {
  ssr: false,
  loading: () => <Placeholder height={40} />,
});

export function ChartLegend({
  items,
}: {
  items: readonly { key: string; label: ReactNode; value?: ReactNode; slot?: number }[];
}) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-secondary text-text-muted">
      {items.map((it, i) => (
        <li key={it.key} className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="size-2.5 rounded-sm border border-chart-stroke"
            style={{ background: seriesColor(it.slot ?? i) }}
          />
          <span>{it.label}</span>
          {it.value !== undefined ? <span className="text-text numeric">{it.value}</span> : null}
        </li>
      ))}
    </ul>
  );
}

function DataTableFallback({ label, data, categoryKey, series, format }: CartesianChartProps) {
  return (
    <table className="sr-only">
      <caption>{label}</caption>
      <thead>
        <tr>
          <th scope="col">{categoryKey}</th>
          {series.map((s) => (
            <th key={s.key} scope="col">
              {s.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {data.map((d, i) => (
          <tr key={i}>
            <th scope="row">{String(d[categoryKey])}</th>
            {series.map((s) => (
              <td key={s.key}>
                {d[s.key] === null ? "—" : formatValue(Number(d[s.key] ?? 0), format)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Frame({
  label,
  legend,
  table,
  children,
  className,
}: {
  label: string;
  legend?: ReactNode;
  /** The figures for a screen reader, outside the hidden drawing. */
  table: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <figure aria-label={label} className={cn("flex min-w-0 flex-col gap-3", className)}>
      {legend}
      <div aria-hidden="true">{children}</div>
      {table}
    </figure>
  );
}

export function LineChart(props: CartesianChartProps) {
  return (
    <Frame
      label={props.label}
      legend={props.series.length > 1 ? <ChartLegend items={props.series} /> : null}
      table={<DataTableFallback {...props} />}
    >
      <LineImpl {...props} />
    </Frame>
  );
}

export function BarChart(props: CartesianChartProps) {
  return (
    <Frame
      label={props.label}
      legend={props.series.length > 1 ? <ChartLegend items={props.series} /> : null}
      table={<DataTableFallback {...props} />}
    >
      <BarImpl {...props} />
    </Frame>
  );
}

export function DonutChart(props: DonutChartProps) {
  const total = props.data.reduce((a, d) => a + d.value, 0);
  return (
    <figure aria-label={props.label} className="@container">
      <div className="flex flex-col items-center justify-center gap-4 @xl:flex-row @xl:gap-10">
        <div aria-hidden="true" className="relative w-full max-w-48">
          <DonutImpl {...props} />
          {props.centerLabel ? (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-section-title text-text numeric">{props.centerLabel}</span>
            </div>
          ) : null}
        </div>
        <ul className="flex w-full max-w-sm flex-col gap-2">
          {props.data.map((d, i) => (
            <li key={d.key} className="flex items-center justify-between gap-3 text-body">
              <span className="flex min-w-0 items-center gap-2 text-text-muted">
                <span
                  aria-hidden="true"
                  className="size-2.5 shrink-0 rounded-sm border border-chart-stroke"
                  style={{ background: seriesColor(i) }}
                />
                {d.label}
              </span>
              <span className="whitespace-nowrap text-text numeric">
                {formatValue(d.value, props.format)}
                <span className="ms-2 text-secondary text-text-subtle">
                  {total ? Math.round((d.value / total) * 100) : 0}%
                </span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </figure>
  );
}

export function Sparkline(props: SparklineProps) {
  return (
    <div role="img" aria-label={props.label} className="w-full">
      <SparkImpl {...props} />
    </div>
  );
}
