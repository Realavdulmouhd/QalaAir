/* Plain-data chart descriptions. Pages build these on the server from API data; the Chart
   component turns them into ECharts options in the browser. Colours are token names, resolved
   against the current theme, so a theme switch redraws every chart in its own inks. */

export type Ink =
  | "series-ref" | "series-fc" | "series-low" | "muted" | "text" | "primary" | "secondary" | "accent" | "warning" | "critical"
  | "ramp-0" | "ramp-1" | "ramp-2" | "ramp-3" | "ramp-4" | "ramp-5";

export type LegendKey = { label: string; ink: Ink | "band"; key: "line" | "dash" | "band" | "dot" | "square" | "triangle" | "hatch" };

export type TableView = { columns: string[]; numeric?: boolean[]; rows: string[][] };

type Common = {
  ariaLabel: string;
  /** Unit of the value axis, written above the plot. */
  unit?: string;
  height?: number;
  legend?: LegendKey[];
  table: TableView;
  /** Shown in every tooltip: source and station, so they are one hover or tap away. */
  source?: string;
  /** BCP 47 tag for numbers and dates in labels and tooltips. */
  locale: string;
};

export type TimeLine = {
  id: string;
  label: string;
  ink: Ink;
  dash?: boolean;
  symbol?: "circle" | "rect" | "triangle" | "none";
  /** [wall-clock ms in Almaty, value]; null values are gaps. */
  points: [number, number | null][];
};

export type TimeSpec = Common & {
  kind: "time";
  step: "hour" | "day";
  lines: TimeLine[];
  /** An interval band, drawn as a filled area between lower and upper. */
  band?: { label: string; points: [number, number, number][] };
  yRefs?: { y: number; label: string }[];
  xMarks?: { x: number; label: string }[];
  /** Points further apart than this are not joined. */
  maxGapMs: number;
};

export type BarSpec = Common & {
  kind: "bar";
  categories: string[];
  series: { label: string; ink: Ink; values: (number | null)[] }[];
  stack?: boolean;
  yRefs?: { y: number; label: string }[];
  yMax?: number;
  percent?: boolean;
};

export type HeatSpec = Common & {
  kind: "heat";
  xLabels: string[];
  yLabels: string[];
  /** [x index, y index, value or null]; null cells are hatched and say why in the tooltip. */
  cells: [number, number, number | null][];
  /** Upper edges of ramp steps 0..n-2; the last step is open. */
  edges: number[];
  missingText: string;
  /** When set, cells use ink by value step from this list instead of the PM ramp. */
  inks?: Ink[];
  /** Axis text per column, when it differs from the full label used in tooltips; "" hides a tick. */
  xTicks?: string[];
  /** Per cell, in the order of cells: a second tooltip line such as the count behind a median. */
  notes?: string[];
};

export type CalendarSpec = Common & {
  kind: "calendar";
  years: number[];
  days: [string, number | null][];
  edges: number[];
  missingText: string;
};

export type BoxSpec = Common & {
  kind: "box";
  categories: string[];
  boxes: ([number, number, number, number, number] | null)[];
  ink: Ink;
  yRefs?: { y: number; label: string }[];
};

export type RoseSpec = Common & {
  kind: "rose";
  sectors: string[];
  classes: { label: string; ink: Ink }[];
  /** counts[sector][class], as shares of all hours. */
  shares: number[][];
};

export type ScatterSpec = Common & {
  kind: "scatter";
  xName: string;
  groups: { label: string; ink: Ink; symbol: "circle" | "triangle" | "rect"; points: [number, number][] }[];
  yRefs?: { y: number; label: string }[];
};

export type CatLineSpec = Common & {
  kind: "catline";
  categories: string[];
  series: { label: string; ink: Ink; values: (number | null)[]; width?: number; dash?: boolean }[];
  yRefs?: { y: number; label: string }[];
  percent?: boolean;
};

export type DotsSpec = Common & {
  kind: "dots";
  rows: { label: string; value: number | null; lo: number | null; hi: number | null; ink: Ink }[];
  xMin: number;
  xMax: number;
  xName: string;
};

export type ChartSpec = DotsSpec | TimeSpec | BarSpec | HeatSpec | CalendarSpec | BoxSpec | RoseSpec | ScatterSpec | CatLineSpec;

/** Upper edges of the PM2.5 ramp, µg/m³: the US EPA 24-hour category edges. */
export const PM25_EDGES = [9, 35.4, 55.4, 125.4, 225.4];
export const PM10_EDGES = [54, 154, 254, 354, 424];

/** Insert a null wherever two points are further apart than maxGap, so lines break at gaps. */
/** Indices in a gapped series whose value has no neighbour on either side: a line alone would not show them. */
export function isolated(points: [number, number | null][]): number[] {
  return points.flatMap((p, i) => (p[1] != null && points[i - 1]?.[1] == null && points[i + 1]?.[1] == null ? [i] : []));
}

export function withGaps(points: [number, number | null][], maxGap: number): [number, number | null][] {
  const out: [number, number | null][] = [];
  for (let i = 0; i < points.length; i++) {
    if (i > 0 && points[i][0] - points[i - 1][0] > maxGap) out.push([points[i - 1][0] + 1, null]);
    out.push(points[i]);
  }
  return out;
}
