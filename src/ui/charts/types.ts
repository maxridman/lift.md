/** A figure the three common formats don't cover (an exchange rate). */
export interface ChartNumberFormat {
  value: (value: number) => string;
  axis: (value: number) => string;
}

export type ChartFormat = "money" | "number" | "percent" | ChartNumberFormat;

export interface ChartSeries {
  key: string;
  /** Translated name for legend and tooltip. */
  label: string;
  /** Fixes the colour (0-4), so a series keeps it when others are left out. */
  slot?: number;
}

/** Null where there is no figure: a line runs on to the next one. */
export type ChartDatum = Record<string, string | number | null>;

export interface CartesianChartProps {
  /** Accessible name; also the caption of the data table fallback. */
  label: string;
  data: readonly ChartDatum[];
  categoryKey: string;
  series: readonly ChartSeries[];
  /** money = values in bani (safe integers); percent = basis points. */
  format?: ChartFormat;
  height?: number;
  stacked?: boolean;
  /** Lines only: "data" starts the axis near the lowest figure, for small changes. */
  baseline?: "zero" | "data";
}

export interface DonutChartProps {
  label: string;
  data: readonly { key: string; label: string; value: number }[];
  format?: ChartFormat;
  height?: number;
  /** Text in the hole, e.g. the total. */
  centerLabel?: string;
}

export interface SparklineProps {
  label: string;
  values: readonly number[];
  height?: number;
}
