"use client";
/*
 * The only module that imports the chart library (ADR-029, lint-enforced).
 * Recharts styled like TailAdmin's charts through tokens: thin marks, 2px
 * lines, rounded bar ends on the baseline, recessive grid, token colours.
 * Every filled mark and swatch has a 1px --chart-stroke outline (the card
 * colour, so neighbouring fills stay apart) and every line a 4px casing (ADR-050).
 */
import {
  Area,
  AreaChart,
  Bar,
  BarChart as RBarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart as RLineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatAxis, formatValue, seriesColor } from "./format";
import type { CartesianChartProps, ChartFormat, DonutChartProps, SparklineProps } from "./types";

const axisTick = { fill: "var(--text-muted)", fontSize: 12 };
const linePadding = { left: 16, right: 16 };
/** Every other category label once there are more than 6, so ticks stay evenly spaced. */
const tickInterval = (n: number) => (n > 6 ? 1 : 0);
/** More labels than months in a year: as many as fit, evenly spaced. */
const MANY = 12;

interface TooltipPayloadItem {
  name?: string | number;
  value?: number | string;
  color?: string;
  dataKey?: string | number;
}

function ChartTooltip({
  active,
  payload,
  label,
  format,
}: {
  active?: boolean;
  payload?: readonly TooltipPayloadItem[];
  label?: string | number;
  format?: ChartFormat;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="min-w-40 rounded-md border border-border bg-surface-raised px-3 py-2 text-secondary shadow-overlay">
      {label !== undefined ? <p className="mb-1 font-medium text-text">{label}</p> : null}
      <ul className="flex flex-col gap-1">
        {payload.map((p) => (
          <li key={String(p.dataKey ?? p.name)} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-text-muted">
              <span
                aria-hidden="true"
                className="size-2 rounded-full border border-chart-stroke"
                style={{ background: p.color }}
              />
              {p.name}
            </span>
            <span className="text-text numeric">{formatValue(Number(p.value), format)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function LineChartImpl({
  data,
  categoryKey,
  series,
  format,
  height = 280,
  baseline = "zero",
}: CartesianChartProps) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <RLineChart
        accessibilityLayer={false}
        data={data as object[]}
        margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
      >
        <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
        <XAxis
          dataKey={categoryKey}
          tick={axisTick}
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          interval={data.length > MANY ? "equidistantPreserveStart" : tickInterval(data.length)}
          minTickGap={24}
          padding={linePadding}
        />
        <YAxis
          tick={axisTick}
          tickLine={false}
          axisLine={false}
          width={56}
          domain={baseline === "data" ? ["auto", "auto"] : undefined}
          tickFormatter={(v: number) => formatAxis(v, format)}
        />
        <Tooltip
          cursor={{ stroke: "var(--border-strong)", strokeDasharray: "3 3" }}
          content={(p) => <ChartTooltip {...(p as object)} format={format} />}
        />
        {/* A 4px chart-stroke (card colour) casing under each 2px line keeps
            crossing lines apart. */}
        {series.flatMap((s, i) => [
          <Line
            key={`${s.key}-casing`}
            type="monotone"
            dataKey={s.key}
            connectNulls
            stroke="var(--chart-stroke)"
            strokeWidth={4}
            dot={false}
            activeDot={false}
            tooltipType="none"
            legendType="none"
            isAnimationActive={false}
          />,
          <Line
            key={s.key}
            type="monotone"
            dataKey={s.key}
            connectNulls
            name={s.label}
            stroke={seriesColor(s.slot ?? i)}
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--chart-stroke)" }}
            isAnimationActive={false}
          />,
        ])}
      </RLineChart>
    </ResponsiveContainer>
  );
}

export function BarChartImpl({
  data,
  categoryKey,
  series,
  format,
  height = 280,
  stacked,
}: CartesianChartProps) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <RBarChart
        accessibilityLayer={false}
        data={data as object[]}
        margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
        barGap={2}
        barCategoryGap="28%"
      >
        <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
        <XAxis
          dataKey={categoryKey}
          tick={axisTick}
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          interval={tickInterval(data.length)}
        />
        <YAxis
          tick={axisTick}
          tickLine={false}
          axisLine={false}
          width={56}
          tickFormatter={(v: number) => formatAxis(v, format)}
        />
        <Tooltip
          cursor={{ fill: "var(--surface-hover)" }}
          content={(p) => <ChartTooltip {...(p as object)} format={format} />}
        />
        {series.map((s, i) => (
          <Bar
            key={s.key}
            dataKey={s.key}
            name={s.label}
            fill={seriesColor(s.slot ?? i)}
            stackId={stacked ? "stack" : undefined}
            stroke="var(--chart-stroke)"
            strokeWidth={1}
            radius={!stacked || i === series.length - 1 ? [4, 4, 0, 0] : 0}
            maxBarSize={36}
            isAnimationActive={false}
          />
        ))}
      </RBarChart>
    </ResponsiveContainer>
  );
}

export function DonutChartImpl({ data, format, height = 220 }: DonutChartProps) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <PieChart accessibilityLayer={false}>
        <Tooltip content={(p) => <ChartTooltip {...(p as object)} format={format} />} />
        <Pie
          rootTabIndex={-1}
          data={data as object[]}
          dataKey="value"
          nameKey="label"
          innerRadius="64%"
          outerRadius="92%"
          paddingAngle={1}
          stroke="var(--chart-stroke)"
          strokeWidth={1}
          isAnimationActive={false}
        >
          {data.map((d, i) => (
            <Cell key={d.key} fill={seriesColor(i)} />
          ))}
        </Pie>
      </PieChart>
    </ResponsiveContainer>
  );
}

export function SparklineImpl({ values, height = 40 }: SparklineProps) {
  const data = values.map((v, i) => ({ i, v }));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart
        accessibilityLayer={false}
        data={data}
        margin={{ top: 2, right: 0, bottom: 2, left: 0 }}
      >
        <Area
          type="monotone"
          dataKey="v"
          stroke={seriesColor(0)}
          strokeWidth={2}
          fill={seriesColor(0)}
          fillOpacity={0.12}
          isAnimationActive={false}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
