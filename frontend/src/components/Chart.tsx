"use client";
import { Table2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ChartSpec, Ink, LegendKey } from "@/lib/charts";
import { isolated, withGaps } from "@/lib/charts";

/* One chart: an ECharts SVG drawing with an aria description, an HTML legend, the unit above
   the plot, and a switch that shows the same numbers as a table. Straight segments only, no
   animation, 12 px text at every width. */

type Theme = Record<string, string>;
const INKS: (Ink | "band" | "line" | "bg" | "raised" | "surface")[] = [
  "series-ref", "series-fc", "series-low", "muted", "text", "primary", "secondary", "accent", "warning", "critical",
  "ramp-0", "ramp-1", "ramp-2", "ramp-3", "ramp-4", "ramp-5", "band", "line", "bg", "raised", "surface",
];

function readTheme(): Theme {
  const cs = getComputedStyle(document.documentElement);
  return Object.fromEntries(INKS.map((k) => [k, cs.getPropertyValue(`--${k}`).trim()]));
}

function useTheme(): Theme | null {
  const [theme, setTheme] = useState<Theme | null>(null);
  useEffect(() => {
    const update = () => setTheme(readTheme());
    update();
    const mo = new MutationObserver(update);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => mo.disconnect();
  }, []);
  return theme;
}

/* True once the element comes within 300 px of the viewport. ECharts is a large download, so a
   page whose first screen has no chart does not fetch it until the reader scrolls. */
function useNear(ref: React.RefObject<HTMLElement | null>): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setNear(true);
        io.disconnect();
      }
    }, { rootMargin: "300px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [ref, near]);
  return near;
}

export function Chart({ spec, tableLabel, hideLabel }: { spec: ChartSpec; tableLabel: string; hideLabel: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const near = useNear(box);
  const theme = useTheme();
  const [asTable, setAsTable] = useState(false);
  const height = spec.height ?? 280;
  const option = useMemo(() => (theme ? build(spec, theme) : null), [spec, theme]);
  const alone = useMemo(() => (spec.kind === "time" ? spec.lines.reduce((n, l) => n + isolated(withGaps(l.points, spec.maxGapMs)).length, 0) : null), [spec]);

  useEffect(() => {
    const el = ref.current;
    if (!el || !option || asTable || !near) return;
    let disposed = false;
    let chart: { setOption: (o: object, n?: boolean) => void; resize: () => void; dispose: () => void } | null = null;
    let ro: ResizeObserver | null = null;
    import("@/lib/echarts-setup").then(({ init }) => {
      if (disposed) return;
      chart = init(el, undefined, { renderer: "svg" });
      chart.setOption(option, true);
      el.setAttribute("data-ready", "true");
      if (alone != null) el.setAttribute("data-isolated", String(alone));
      ro = new ResizeObserver(() => chart?.resize());
      ro.observe(el);
    });
    return () => {
      disposed = true;
      ro?.disconnect();
      chart?.dispose();
    };
  }, [option, asTable, alone, near]);

  return (
    <div ref={box} className="chart" data-kind={spec.kind} data-name={spec.ariaLabel}>
      <div className="chart__bar">
        {spec.unit ? <span className="chart__unit">{spec.unit}</span> : <span />}
        <button type="button" className="btn table-toggle" aria-pressed={asTable} onClick={() => setAsTable((v) => !v)}>
          <Table2 size={14} aria-hidden />
          {asTable ? hideLabel : tableLabel}
        </button>
      </div>
      {asTable ? (
        <div key="table" className="chart__table table-wrap" tabIndex={0} role="region" aria-label={spec.ariaLabel}>
          <table aria-label={spec.ariaLabel}>
            <thead>
              <tr>{spec.table.columns.map((c, i) => <th key={c} scope="col" className={spec.table.numeric?.[i] ? "num" : undefined}>{c}</th>)}</tr>
            </thead>
            <tbody>
              {spec.table.rows.map((r, i) => (
                <tr key={i}>{r.map((c, j) => <td key={j} className={spec.table.numeric?.[j] ? "num" : undefined}>{c}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div key="plot" ref={ref} className={`chart__plot ${heightClass(height)}`} role="img" aria-label={spec.ariaLabel} />
      )}
      {spec.legend && spec.legend.length > 0 && <Legend items={spec.legend} />}
    </div>
  );
}

function Legend({ items }: { items: LegendKey[] }) {
  return (
    <ul className="chart__legend">
      {items.map((l) => (
        <li key={l.label} data-legend={l.label}>
          <span
            className={`chart__key chart__key--${l.key === "line" ? "line" : l.key} ink--${l.ink}`}
            data-ink={l.ink}
            aria-hidden
          />
          {l.label}
        </li>
      ))}
    </ul>
  );
}

/** Plot heights come in 40 px steps so the server can size the box with a class: the CSP allows no inline style. */
export function heightClass(h: number): string {
  return `h-${Math.min(1600, Math.max(160, Math.ceil(h / 40) * 40))}`;
}

/* Option builders */

const FONT = "IBM Plex Sans, Segoe UI, Arial, sans-serif";
const MONO = "IBM Plex Mono, Consolas, monospace";

function base(spec: ChartSpec, t: Theme) {
  return {
    animation: false,
    aria: { enabled: true, label: { description: spec.ariaLabel } },
    textStyle: { fontFamily: FONT, fontSize: 12, color: t.text },
    tooltip: {
      confine: true,
      backgroundColor: t.raised,
      borderColor: t.line,
      textStyle: { color: t.text, fontSize: 13, fontFamily: FONT },
      extraCssText: "border-radius:8px;box-shadow:none;",
    },
  };
}

const axisCommon = (t: Theme) => ({
  axisLine: { lineStyle: { color: t.line } },
  axisTick: { lineStyle: { color: t.line } },
  axisLabel: { color: t.muted, fontSize: 12, fontFamily: MONO },
  splitLine: { lineStyle: { color: t.line, width: 1 } },
});

function numFmt(locale: string, digits = 1) {
  const f = new Intl.NumberFormat(locale, { maximumFractionDigits: digits });
  return (v: number) => f.format(v);
}

function refLines(refs: { y: number; label: string }[] | undefined, t: Theme, at: "insideEndTop" | "insideStartTop" = "insideEndTop") {
  if (!refs?.length) return undefined;
  return {
    silent: true,
    symbol: "none",
    lineStyle: { color: t.muted, type: [4, 4], width: 1 },
    label: { color: t.muted, fontSize: 12, position: at, formatter: "{b}", backgroundColor: t.raised, padding: [1, 4] },
    data: refs.map((r) => ({ yAxis: r.y, name: r.label })),
  };
}

function tooltipBox(title: string, rows: string[], source?: string) {
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  return `<div class="tip__title">${esc(title)}</div>${rows.map((r) => `<div>${esc(r)}</div>`).join("")}${
    source ? `<div class="tip__source">${esc(source)}</div>` : ""
  }`;
}

function build(spec: ChartSpec, t: Theme): object {
  switch (spec.kind) {
    case "time": return buildTime(spec, t);
    case "bar": return buildBar(spec, t);
    case "heat": return buildHeat(spec, t);
    case "calendar": return buildCalendar(spec, t);
    case "box": return buildBox(spec, t);
    case "rose": return buildRose(spec, t);
    case "scatter": return buildScatter(spec, t);
    case "catline": return buildCatLine(spec, t);
    case "dots": return buildDots(spec, t);
  }
}

function buildTime(spec: Extract<ChartSpec, { kind: "time" }>, t: Theme) {
  const nf = numFmt(spec.locale);
  const when = new Intl.DateTimeFormat(spec.locale, spec.step === "hour"
    ? { timeZone: "UTC", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }
    : { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
  const axisDay = new Intl.DateTimeFormat(spec.locale, { timeZone: "UTC", day: "numeric", month: "short" });
  const axisHour = new Intl.DateTimeFormat(spec.locale, { timeZone: "UTC", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const unit = spec.unit ? ` ${spec.unit}` : "";
  const series: object[] = [];
  if (spec.band) {
    // One bar per forecast day from its lower to its upper bound: the forecast is a daily mean,
    // so nothing is drawn between days, and a single day keeps a visible width.
    const lower = spec.band.points.map(([x, lo]) => [x, lo]);
    const width = spec.band.points.map(([x, lo, hi]) => [x, hi - lo]);
    const bar = { type: "bar", stack: "band", barMaxWidth: 16, barMinWidth: 6, silent: true, tooltip: { show: false }, emphasis: { disabled: true } };
    series.push(
      { ...bar, name: "__lower", data: lower, itemStyle: { color: "transparent" } },
      { ...bar, name: spec.band.label, id: "band", data: width, itemStyle: { color: t.band, borderRadius: 2 } },
    );
  }
  const bandAt = new Map(spec.band?.points.map(([x, lo, hi]) => [x, [lo, hi]]) ?? []);
  spec.lines.forEach((l, i) => {
    const pts = withGaps(l.points, spec.maxGapMs);
    const alone = new Set(isolated(pts));
    // A reading with no neighbour gets a marker even on a line drawn without markers.
    const data = pts.map((p, j) => (alone.has(j) && l.symbol === "none" ? { value: p, symbol: "circle", symbolSize: 6 } : p));
    series.push({
      type: "line",
      name: l.label,
      id: l.id,
      data,
      connectNulls: false,
      smooth: false,
      showSymbol: l.symbol !== "none" || alone.size > 0,
      symbol: l.symbol === "rect" ? "rect" : l.symbol === "triangle" ? "triangle" : l.symbol === "none" ? "none" : "circle",
      symbolSize: l.symbol === "none" ? 0 : 5,
      lineStyle: { color: t[l.ink], width: 2, type: l.dash ? [6, 4] : "solid" },
      itemStyle: { color: t[l.ink] },
      emphasis: { disabled: true },
      markLine: i === 0 ? mergeMarks(refLines(spec.yRefs, t), spec.xMarks, t) : undefined,
    });
  });
  return {
    ...base(spec, t),
    grid: { left: 8, right: 16, top: spec.xMarks?.length ? 32 : 16, bottom: 8, containLabel: true },
    xAxis: {
      type: "time",
      ...axisCommon(t),
      splitLine: { show: false },
      axisLabel: {
        ...axisCommon(t).axisLabel,
        hideOverlap: true,
        formatter: (v: number) => {
          const d = new Date(v);
          return spec.step === "hour" && d.getUTCHours() !== 0 ? axisHour.format(d) : axisDay.format(d);
        },
      },
    },
    yAxis: { type: "value", min: 0, ...axisCommon(t), axisLabel: { ...axisCommon(t).axisLabel, formatter: nf } },
    tooltip: {
      ...base(spec, t).tooltip,
      trigger: "axis",
      axisPointer: { type: "line", lineStyle: { color: t.muted } },
      formatter: (items: { seriesName: string; value: [number, number | null] }[]) => {
        const shown = items.filter((p) => !p.seriesName.startsWith("__") && p.seriesName !== spec.band?.label && p.value[1] != null);
        if (!shown.length) return "";
        const x = shown[0].value[0];
        const rows = shown.map((p) => `${p.seriesName}: ${nf(p.value[1] as number)}${unit}`);
        const b = bandAt.get(x);
        if (b && spec.band) rows.push(`${spec.band.label}: ${nf(b[0])} to ${nf(b[1])}${unit}`);
        return tooltipBox(when.format(new Date(x)), rows, spec.source);
      },
    },
    series,
  };
}

function mergeMarks(refs: ReturnType<typeof refLines>, xMarks: { x: number; label: string }[] | undefined, t: Theme) {
  if (!refs && !xMarks?.length) return undefined;
  const data: object[] = [...(refs?.data ?? []), ...(xMarks ?? []).map((m) => ({ xAxis: m.x, name: m.label, label: { position: "end", rotate: 0, align: "right", color: t.text, fontSize: 12, formatter: "{b}" } }))];
  return {
    silent: true,
    symbol: "none",
    lineStyle: { color: t.muted, type: [4, 4], width: 1 },
    label: { color: t.text, fontSize: 12, position: "insideEndTop", formatter: "{b}" },
    data,
  };
}

function buildBar(spec: Extract<ChartSpec, { kind: "bar" }>, t: Theme) {
  const nf = spec.percent ? (v: number) => new Intl.NumberFormat(spec.locale, { style: "percent", maximumFractionDigits: 0 }).format(v) : numFmt(spec.locale);
  const unit = spec.unit && !spec.percent ? ` ${spec.unit}` : "";
  return {
    ...base(spec, t),
    grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
    xAxis: { type: "category", data: spec.categories, ...axisCommon(t), splitLine: { show: false }, axisLabel: { ...axisCommon(t).axisLabel, hideOverlap: true } },
    yAxis: { type: "value", min: 0, max: spec.yMax, ...axisCommon(t), axisLabel: { ...axisCommon(t).axisLabel, formatter: nf } },
    tooltip: {
      ...base(spec, t).tooltip,
      trigger: "axis",
      axisPointer: { type: "shadow", shadowStyle: { color: t.surface, opacity: 0.6 } },
      formatter: (items: { name: string; seriesName: string; value: number | null }[]) =>
        tooltipBox(items[0]?.name ?? "", items.filter((p) => p.value != null).map((p) => `${p.seriesName}: ${nf(p.value as number)}${unit}`), spec.source),
    },
    series: spec.series.map((s, i) => ({
      type: "bar",
      name: s.label,
      data: s.values,
      stack: spec.stack ? "all" : undefined,
      barMaxWidth: 28,
      itemStyle: { color: t[s.ink], borderColor: t.raised, borderWidth: spec.stack ? 1 : 0, borderRadius: spec.stack ? 0 : [3, 3, 0, 0] },
      emphasis: { disabled: true },
      markLine: i === 0 ? refLines(spec.yRefs, t) : undefined,
    })),
  };
}

const hatch = (t: Theme) => ({ color: t.line, dashArrayX: [1, 0], dashArrayY: [2, 3], rotation: Math.PI / 4, symbol: "rect", symbolSize: 1 });

function stepOf(v: number, edges: number[]) {
  const i = edges.findIndex((e) => v <= e);
  return i < 0 ? edges.length : i;
}

function buildHeat(spec: Extract<ChartSpec, { kind: "heat" }>, t: Theme) {
  const nf = numFmt(spec.locale);
  const unit = spec.unit ? ` ${spec.unit}` : "";
  const inks = spec.inks ?? (["ramp-0", "ramp-1", "ramp-2", "ramp-3", "ramp-4", "ramp-5"] as Ink[]);
  return {
    ...base(spec, t),
    grid: { left: 8, right: 8, top: 8, bottom: 8, containLabel: true },
    xAxis: {
      type: "category", data: spec.xLabels, ...axisCommon(t), splitLine: { show: false }, axisTick: { show: false },
      axisLabel: { ...axisCommon(t).axisLabel, interval: spec.xTicks ? 0 : "auto", formatter: spec.xTicks ? (_: string, i: number) => spec.xTicks![i] : undefined },
    },
    yAxis: { type: "category", data: spec.yLabels, inverse: true, ...axisCommon(t), splitLine: { show: false }, axisTick: { show: false } },
    tooltip: {
      ...base(spec, t).tooltip,
      formatter: (p: { value: [number, number, number | null]; dataIndex: number }) =>
        tooltipBox(`${spec.yLabels[p.value[1]]}, ${spec.xLabels[p.value[0]]}`, [p.value[2] == null ? spec.missingText : `${nf(p.value[2])}${unit}`, spec.notes?.[p.dataIndex] ?? ""].filter(Boolean), spec.source),
    },
    series: [{
      type: "heatmap",
      data: spec.cells.map(([x, y, v]) => ({
        value: [x, y, v],
        itemStyle: v == null
          ? { color: t.surface, decal: hatch(t), borderColor: t.raised, borderWidth: 1 }
          : { color: t[inks[Math.min(stepOf(v, spec.edges), inks.length - 1)]], borderColor: t.raised, borderWidth: 1 },
      })),
      emphasis: { itemStyle: { borderColor: t.text, borderWidth: 1 } },
    }],
  };
}

function buildCalendar(spec: Extract<ChartSpec, { kind: "calendar" }>, t: Theme) {
  const nf = numFmt(spec.locale);
  const unit = spec.unit ? ` ${spec.unit}` : "";
  const fmtDay = new Intl.DateTimeFormat(spec.locale, { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "numeric" });
  const monthNames = Array.from({ length: 12 }, (_, m) => new Intl.DateTimeFormat(spec.locale, { timeZone: "UTC", month: "short" }).format(new Date(Date.UTC(2001, m, 1))));
  const dayNames = Array.from({ length: 7 }, (_, d) => new Intl.DateTimeFormat(spec.locale, { timeZone: "UTC", weekday: "narrow" }).format(new Date(Date.UTC(2001, 0, 7 + d))));
  const inks = ["ramp-0", "ramp-1", "ramp-2", "ramp-3", "ramp-4", "ramp-5"];
  const rowH = 132;
  return {
    ...base(spec, t),
    tooltip: {
      ...base(spec, t).tooltip,
      formatter: (p: { value: [string, number | null] }) =>
        tooltipBox(fmtDay.format(new Date(`${p.value[0]}T00:00:00Z`)), [p.value[1] == null ? spec.missingText : `${nf(p.value[1])}${unit}`], spec.source),
    },
    calendar: spec.years.map((y, i) => ({
      top: 28 + i * rowH,
      left: 44,
      right: 8,
      cellSize: ["auto", 13],
      range: String(y),
      firstDay: 1,
      itemStyle: { color: t.surface, borderColor: t.raised, borderWidth: 1 },
      splitLine: { lineStyle: { color: t.line, width: 1 } },
      yearLabel: { show: true, position: "left", color: t.text, fontSize: 12, fontFamily: MONO, margin: 28 },
      monthLabel: { color: t.muted, fontSize: 12, nameMap: monthNames },
      dayLabel: { color: t.muted, fontSize: 12, firstDay: 1, nameMap: [dayNames[1], dayNames[2], dayNames[3], dayNames[4], dayNames[5], dayNames[6], dayNames[0]], margin: 6 },
    })),
    series: spec.years.map((y, i) => ({
      type: "heatmap",
      coordinateSystem: "calendar",
      calendarIndex: i,
      data: spec.days.filter(([d]) => d.startsWith(String(y))).map(([d, v]) => ({
        value: [d, v],
        itemStyle: v == null ? { color: t.surface, decal: hatch(t) } : { color: t[inks[Math.min(stepOf(v, spec.edges), 5)]] },
      })),
    })),
  };
}

function buildBox(spec: Extract<ChartSpec, { kind: "box" }>, t: Theme) {
  const nf = numFmt(spec.locale);
  const unit = spec.unit ? ` ${spec.unit}` : "";
  return {
    ...base(spec, t),
    grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
    xAxis: { type: "category", data: spec.categories, ...axisCommon(t), splitLine: { show: false } },
    yAxis: { type: "value", min: 0, ...axisCommon(t), axisLabel: { ...axisCommon(t).axisLabel, formatter: nf } },
    tooltip: {
      ...base(spec, t).tooltip,
      formatter: (p: { name: string; value: number[] }) => {
        const [, lo, q1, med, q3, hi] = p.value;
        return tooltipBox(p.name, [`max ${nf(hi)}${unit}`, `Q3 ${nf(q3)}`, `median ${nf(med)}`, `Q1 ${nf(q1)}`, `min ${nf(lo)}`], spec.source);
      },
    },
    series: [{
      type: "boxplot",
      data: spec.boxes.map((b) => b ?? []),
      itemStyle: { color: t.raised, borderColor: t[spec.ink], borderWidth: 1.5 },
      emphasis: { disabled: true },
      markLine: refLines(spec.yRefs, t),
    }],
  };
}

function buildRose(spec: Extract<ChartSpec, { kind: "rose" }>, t: Theme) {
  const pf = new Intl.NumberFormat(spec.locale, { style: "percent", maximumFractionDigits: 1 });
  return {
    ...base(spec, t),
    polar: { radius: ["6%", "78%"] },
    angleAxis: {
      type: "category", data: spec.sectors, startAngle: 90 + 360 / spec.sectors.length / 2, clockwise: true,
      axisLine: { lineStyle: { color: t.line } }, axisTick: { show: false },
      axisLabel: { color: t.muted, fontSize: 12, fontFamily: MONO, interval: 1 },
      splitLine: { show: true, lineStyle: { color: t.line } },
    },
    radiusAxis: {
      axisLine: { show: false }, axisTick: { show: false },
      axisLabel: { color: t.muted, fontSize: 12, formatter: (v: number) => pf.format(v) },
      splitLine: { lineStyle: { color: t.line } },
    },
    tooltip: {
      ...base(spec, t).tooltip,
      trigger: "item",
      formatter: (p: { name: string; seriesName: string; value: number }) => tooltipBox(p.name, [`${p.seriesName}: ${pf.format(p.value)}`], spec.source),
    },
    series: spec.classes.map((c, ci) => ({
      type: "bar",
      coordinateSystem: "polar",
      name: c.label,
      stack: "rose",
      data: spec.shares.map((row) => row[ci]),
      itemStyle: { color: t[c.ink], borderColor: t.raised, borderWidth: 1 },
      emphasis: { disabled: true },
    })),
  };
}

function buildScatter(spec: Extract<ChartSpec, { kind: "scatter" }>, t: Theme) {
  const nf = numFmt(spec.locale);
  const unit = spec.unit ? ` ${spec.unit}` : "";
  return {
    ...base(spec, t),
    grid: { left: 8, right: 16, top: 16, bottom: 28, containLabel: true },
    xAxis: {
      type: "value", scale: true, name: spec.xName, nameLocation: "middle", nameGap: 28, nameTextStyle: { color: t.muted, fontSize: 12 },
      ...axisCommon(t), axisLabel: { ...axisCommon(t).axisLabel, formatter: nf },
    },
    yAxis: { type: "value", min: 0, ...axisCommon(t), axisLabel: { ...axisCommon(t).axisLabel, formatter: nf } },
    tooltip: {
      ...base(spec, t).tooltip,
      trigger: "item",
      formatter: (p: { seriesName: string; value: [number, number] }) =>
        tooltipBox(p.seriesName, [`${spec.xName}: ${nf(p.value[0])}`, `PM2.5: ${nf(p.value[1])}${unit}`], spec.source),
    },
    series: spec.groups.map((g, i) => ({
      type: "scatter",
      name: g.label,
      data: g.points,
      symbol: g.symbol,
      symbolSize: 6,
      itemStyle: { color: t[g.ink], opacity: 0.7 },
      emphasis: { disabled: true },
      markLine: i === 0 ? refLines(spec.yRefs, t, "insideStartTop") : undefined,
    })),
  };
}

function buildCatLine(spec: Extract<ChartSpec, { kind: "catline" }>, t: Theme) {
  const nf = spec.percent ? (v: number) => new Intl.NumberFormat(spec.locale, { style: "percent", maximumFractionDigits: 0 }).format(v) : numFmt(spec.locale);
  const unit = spec.unit && !spec.percent ? ` ${spec.unit}` : "";
  return {
    ...base(spec, t),
    grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
    xAxis: { type: "category", data: spec.categories, boundaryGap: false, ...axisCommon(t), splitLine: { show: false }, axisLabel: { ...axisCommon(t).axisLabel, hideOverlap: true } },
    yAxis: { type: "value", min: 0, ...axisCommon(t), axisLabel: { ...axisCommon(t).axisLabel, formatter: nf } },
    tooltip: {
      ...base(spec, t).tooltip,
      trigger: "axis",
      axisPointer: { type: "line", lineStyle: { color: t.muted } },
      formatter: (items: { name: string; seriesName: string; value: number | null }[]) =>
        tooltipBox(items[0]?.name ?? "", items.filter((p) => p.value != null).map((p) => `${p.seriesName}: ${nf(p.value as number)}${unit}`), spec.source),
    },
    series: spec.series.map((s, i) => ({
      type: "line",
      name: s.label,
      data: s.values,
      smooth: false,
      connectNulls: false,
      symbol: "circle",
      symbolSize: 5,
      lineStyle: { color: t[s.ink], width: s.width ?? 2, type: s.dash ? [6, 4] : "solid" },
      itemStyle: { color: t[s.ink] },
      emphasis: { disabled: true },
      markLine: i === 0 ? refLines(spec.yRefs, t) : undefined,
    })),
  };
}

function buildDots(spec: Extract<ChartSpec, { kind: "dots" }>, t: Theme) {
  const nf = numFmt(spec.locale, 2);
  const labels = spec.rows.map((r) => r.label);
  const segs: ([number, number] | [null, null])[] = [];
  spec.rows.forEach((r, i) => { if (r.lo != null && r.hi != null) segs.push([r.lo, i], [r.hi, i], [null, null]); });
  return {
    ...base(spec, t),
    grid: { left: 8, right: 16, top: 8, bottom: 28, containLabel: true },
    xAxis: { type: "value", min: spec.xMin, max: spec.xMax, name: spec.xName, nameLocation: "middle", nameGap: 28, nameTextStyle: { color: t.muted, fontSize: 12 }, ...axisCommon(t), axisLabel: { ...axisCommon(t).axisLabel, formatter: nf } },
    yAxis: { type: "category", data: labels, inverse: true, ...axisCommon(t), splitLine: { show: false }, axisTick: { show: false } },
    tooltip: {
      ...base(spec, t).tooltip,
      trigger: "item",
      formatter: (p: { dataIndex: number; seriesType: string }) => {
        const r = spec.rows[p.dataIndex];
        if (!r || p.seriesType !== "scatter") return "";
        return tooltipBox(r.label, [`${spec.xName}: ${r.value == null ? "" : nf(r.value)}`, r.lo != null && r.hi != null ? `${nf(r.lo)} to ${nf(r.hi)}` : ""], spec.source);
      },
    },
    series: [
      { type: "line", data: segs, connectNulls: false, symbol: "none", lineStyle: { color: t.muted, width: 2 }, silent: true, tooltip: { show: false },
        markLine: { silent: true, symbol: "none", lineStyle: { color: t.line, width: 1 }, label: { show: false }, data: [{ xAxis: 0 }] } },
      { type: "scatter", data: spec.rows.map((r, i) => ({ value: [r.value, i], itemStyle: { color: t[r.ink] } })), symbolSize: 10, emphasis: { disabled: true } },
    ],
  };
}
