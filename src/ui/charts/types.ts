export type ChartFormat = "money" | "number" | "percent";

export interface ChartSeries {
  key: string;
  /** Translated name for legend and tooltip. */
  label: string;
}

export type ChartDatum = Record<string, string | number>;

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
