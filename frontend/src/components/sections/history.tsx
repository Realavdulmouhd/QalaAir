import "server-only";
import { Widget } from "@/components/Widget";
import { api, type HistoryDaily, type HourByMonth, type Monthly, type WeekdayHour } from "@/lib/api";
import { PM25_EDGES, type BoxSpec, type CalendarSpec, type CatLineSpec, type HeatSpec, type Ink, type LegendKey } from "@/lib/charts";
import { C, type Ctx } from "./common";

const SRC = "OpenAQ archive, AirNow station 8876 (U.S. Department of State)";

function rampLegend(c: Ctx, missing: string): LegendKey[] {
  const e = PM25_EDGES;
  const n = c.f.num;
  const labels = [`0–${n(e[0])}`, ...e.slice(1).map((v, i) => `${n(e[i] + 0.1)}–${n(v)}`), `${n(e[e.length - 1] + 0.1)}+`];
  return [
    ...labels.map((l, i) => ({ label: l, ink: `ramp-${i}` as Ink, key: "square" as const })),
    { label: missing, ink: "muted" as const, key: "hatch" as const },
  ];
}

export async function StripesChart({ c, span = 12 }: { c: Ctx; span?: 4 | 6 | 8 | 12 }) {
  const { t, f, lang } = c;
  const h = t.ui.history;
  const d = await api<HistoryDaily>("/history/daily");
  if (!d.ok) return <Widget t={t} lang={lang} title={h.stripes} state="error" error={d.error} span={span} />;
  const days = d.data.days;
  if (!days.length) return <Widget t={t} lang={lang} title={h.stripes} state="partial" partialNote={t.history.empty} span={span} />;
  const years = [...new Set(days.map((x) => Number(x.day.slice(0, 4))))].sort();
  const doy = (s: string) => Math.round((Date.parse(`${s}T00:00:00Z`) - Date.UTC(Number(s.slice(0, 4)), 0, 1)) / 864e5);
  const xLabels = Array.from({ length: 366 }, (_, i) => f.shortDay(new Date(Date.UTC(2000, 0, 1 + i)).toISOString().slice(0, 10)));
  const monthStart = new Set(Array.from({ length: 12 }, (_, m) => doy(`2000-${String(m + 1).padStart(2, "0")}-01`)));
  const cells: HeatSpec["cells"] = days.map((x) => [doy(x.day), years.indexOf(Number(x.day.slice(0, 4))), x.mean]);
  const withMean = days.filter((x) => x.mean != null).length;
  const spec: HeatSpec = {
    kind: "heat",
    locale: f.tag,
    ariaLabel: t.history.stripesAria(f.day(days[0].day), f.day(days.at(-1)!.day), f.int(withMean), f.int(days.length - withMean)),
    unit: h.legend,
    height: 48 + years.length * 34,
    xLabels,
    xTicks: xLabels.map((l, i) => (monthStart.has(i) ? f.month(Number(new Date(Date.UTC(2000, 0, 1 + i)).getUTCMonth()) + 1) : "")),
    yLabels: years.map(String),
    cells,
    edges: PM25_EDGES,
    missingText: h.missing,
    source: SRC,
    legend: rampLegend(c, h.missing),
    table: {
      columns: [t.ui.day, `PM2.5, µg/m³`, t.ui.history.missing],
      numeric: [false, true, true],
      rows: [...days].reverse().map((x) => [f.day(x.day), x.mean == null ? t.noValue : f.num(x.mean), String(x.valid_hours)]),
    },
  };
  return (
    <Widget t={t} lang={lang} title={h.stripes} state="ready" span={span} meta={<>{h.stripesNote} {t.history.stripesCaption}</>}>
      <C spec={spec} t={t} />
    </Widget>
  );
}

export async function CalendarChart({ c, span = 12, years = 2 }: { c: Ctx; span?: 4 | 6 | 8 | 12; years?: number }) {
  const { t, f, lang } = c;
  const h = t.ui.history;
  const d = await api<HistoryDaily>("/history/daily");
  if (!d.ok) return <Widget t={t} lang={lang} title={h.calendar} state="error" error={d.error} span={span} />;
  const all = d.data.days;
  if (!all.length) return <Widget t={t} lang={lang} title={h.calendar} state="partial" partialNote={t.history.empty} span={span} />;
  const ys = [...new Set(all.map((x) => Number(x.day.slice(0, 4))))].sort().slice(-years);
  const days = all.filter((x) => ys.includes(Number(x.day.slice(0, 4))));
  const spec: CalendarSpec = {
    kind: "calendar",
    locale: f.tag,
    ariaLabel: `${h.calendar}: ${ys.join(", ")}`,
    unit: h.legend,
    height: 40 + ys.length * 132,
    years: ys,
    days: days.map((x) => [x.day, x.mean]),
    edges: PM25_EDGES,
    missingText: h.missing,
    source: SRC,
    legend: rampLegend(c, h.missing),
    table: {
      columns: [t.ui.day, "PM2.5, µg/m³"],
      numeric: [false, true],
      rows: [...days].reverse().map((x) => [f.day(x.day), x.mean == null ? t.noValue : f.num(x.mean)]),
    },
  };
  const last = all.at(-1)!.day;
  return (
    <Widget t={t} lang={lang} title={h.calendar} state="ready" span={span} meta={<>{h.stripesNote} {t.ui.recent.window(f.day(days[0].day), f.day(last))}</>}>
      <div className="chart-scroll"><C spec={spec} t={t} /></div>
    </Widget>
  );
}

export async function HourMonthChart({ c, span = 12 }: { c: Ctx; span?: 4 | 6 | 8 | 12 }) {
  const { t, f, lang } = c;
  const h = t.ui.history;
  const d = await api<HourByMonth>("/history/hour-by-month");
  if (!d.ok) return <Widget t={t} lang={lang} title={h.hourMonth} state="error" error={d.error} span={span} />;
  const months = Array.from({ length: 12 }, (_, i) => f.monthLong(i + 1));
  const hours = Array.from({ length: 24 }, (_, i) => `${String(i).padStart(2, "0")}:00`);
  const cells: HeatSpec["cells"] = d.data.cells.map((x) => [x.hour, x.month - 1, x.median]);
  const spec: HeatSpec = {
    kind: "heat",
    locale: f.tag,
    ariaLabel: t.history.gridAria,
    unit: `PM2.5, µg/m³`,
    height: 360,
    xLabels: hours,
    xTicks: hours.map((x, i) => (i % 3 === 0 ? x : "")),
    yLabels: months,
    cells,
    edges: PM25_EDGES,
    missingText: h.missing,
    notes: d.data.cells.map((x) => h.cellCount(f.int(x.valid_hours))),
    source: SRC,
    legend: rampLegend(c, t.history.gridLegendBlank),
    table: {
      columns: [t.ui.month, t.ui.hour, "PM2.5, µg/m³", h.validHours],
      numeric: [false, false, true, true],
      rows: d.data.cells.map((x) => [months[x.month - 1], hours[x.hour], x.median == null ? t.noValue : f.num(x.median), String(x.valid_hours)]),
    },
  };
  return (
    <Widget t={t} lang={lang} title={h.hourMonth} state="ready" span={span} meta={h.hourMonthNote}>
      <C spec={spec} t={t} />
    </Widget>
  );
}

export async function WeekdayHourChart({ c, span = 12 }: { c: Ctx; span?: 4 | 6 | 8 | 12 }) {
  const { t, f, lang } = c;
  const h = t.ui.history;
  const d = await api<WeekdayHour>("/history/weekday-hour");
  if (!d.ok) return <Widget t={t} lang={lang} title={h.weekdayHour} state="error" error={d.error} span={span} />;
  const hours = Array.from({ length: 24 }, (_, i) => `${String(i).padStart(2, "0")}:00`);
  const spec: HeatSpec = {
    kind: "heat",
    locale: f.tag,
    ariaLabel: h.weekdayHour,
    unit: "PM2.5, µg/m³",
    height: 260,
    xLabels: hours,
    xTicks: hours.map((x, i) => (i % 3 === 0 ? x : "")),
    yLabels: h.weekdays,
    cells: d.data.cells.map((x) => [x.hour, x.weekday, x.median]),
    edges: PM25_EDGES,
    missingText: h.missing,
    notes: d.data.cells.map((x) => h.cellCount(f.int(x.valid_hours))),
    source: SRC,
    legend: rampLegend(c, t.history.gridLegendBlank),
    table: {
      columns: [t.ui.day, t.ui.hour, "PM2.5, µg/m³", h.validHours],
      numeric: [false, false, true, true],
      rows: d.data.cells.map((x) => [h.weekdays[x.weekday], hours[x.hour], x.median == null ? t.noValue : f.num(x.median), String(x.valid_hours)]),
    },
  };
  return (
    <Widget t={t} lang={lang} title={h.weekdayHour} state="ready" span={span} meta={h.weekdayHourNote}>
      <C spec={spec} t={t} />
    </Widget>
  );
}

const box = (b: { min?: number; q1?: number; median?: number; q3?: number; max?: number; n: number }): [number, number, number, number, number] | null =>
  b.n && b.min != null ? [b.min!, b.q1!, b.median!, b.q3!, b.max!] : null;

export async function MonthlyBoxChart({ c, span = 6 }: { c: Ctx; span?: 4 | 6 | 8 | 12 }) {
  const { t, f, lang } = c;
  const h = t.ui.history;
  const d = await api<Monthly>("/history/monthly");
  if (!d.ok) return <Widget t={t} lang={lang} title={h.monthly} state="error" error={d.error} span={span} />;
  const cats = d.data.by_month.map((m) => f.month(m.month));
  const spec: BoxSpec = {
    kind: "box",
    locale: f.tag,
    ariaLabel: h.monthly,
    unit: "PM2.5, µg/m³",
    categories: cats,
    boxes: d.data.by_month.map(box),
    ink: "series-ref",
    yRefs: [{ y: 15, label: t.ui.dash.whoLine(15) }],
    source: SRC,
    table: {
      columns: [t.ui.month, "n", "min", "Q1", t.ui.value, "Q3", "max"],
      numeric: [false, true, true, true, true, true, true],
      rows: d.data.by_month.map((m, i) => [cats[i], String(m.n), f.num(m.min), f.num(m.q1), f.num(m.median), f.num(m.q3), f.num(m.max)]),
    },
  };
  return (
    <Widget t={t} lang={lang} title={h.monthly} state="ready" span={span} meta={h.monthlyNote}>
      <C spec={spec} t={t} />
    </Widget>
  );
}

export async function YearOnYearChart({ c, span = 6 }: { c: Ctx; span?: 4 | 6 | 8 | 12 }) {
  const { t, f, lang } = c;
  const h = t.ui.history;
  const d = await api<Monthly>("/history/monthly");
  if (!d.ok) return <Widget t={t} lang={lang} title={h.yoy} state="error" error={d.error} span={span} />;
  const years = [...new Set(d.data.by_year_month.map((x) => x.year))].sort();
  const cats = Array.from({ length: 12 }, (_, i) => f.month(i + 1));
  const recent = years.slice(-2);
  const series: CatLineSpec["series"] = years.map((y) => ({
    label: String(y),
    ink: y === recent.at(-1) ? "series-ref" : y === recent[0] && recent.length > 1 ? "series-fc" : "series-low",
    width: recent.includes(y) ? 2 : 1,
    values: cats.map((_, m) => {
      const r = d.data.by_year_month.find((x) => x.year === y && x.month === m + 1);
      return r && r.n >= 10 && r.median != null ? r.median : null;
    }),
  }));
  const older = years.filter((y) => !recent.includes(y));
  const spec: CatLineSpec = {
    kind: "catline",
    locale: f.tag,
    ariaLabel: h.yoy,
    unit: "PM2.5, µg/m³",
    categories: cats,
    series,
    source: SRC,
    legend: [
      ...recent.map((y) => ({ label: String(y), ink: series.find((s) => s.label === String(y))!.ink, key: "line" as const })),
      ...(older.length ? [{ label: `${older[0]}–${older.at(-1)}`, ink: "series-low" as const, key: "line" as const }] : []),
    ],
    table: {
      columns: [t.ui.month, ...years.map(String)],
      numeric: [false, ...years.map(() => true)],
      rows: cats.map((m, i) => [m, ...series.map((s) => (s.values[i] == null ? t.noValue : f.num(s.values[i])))]),
    },
  };
  return (
    <Widget t={t} lang={lang} title={h.yoy} state="ready" span={span} meta={h.yoyNote}>
      <C spec={spec} t={t} />
    </Widget>
  );
}
