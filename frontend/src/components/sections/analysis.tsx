import "server-only";
import { FreshnessTag, Notice } from "@/components/bits";
import { Widget } from "@/components/Widget";
import { api, type Coverage, type Flags, type Latest, type Meta, type Missingness, type Pollution, type Rejected, type Source, type Wind } from "@/lib/api";
import type { BarSpec, BoxSpec, CatLineSpec, HeatSpec, Ink, RoseSpec, ScatterSpec, TimeSpec } from "@/lib/charts";
import { naiveMs } from "@/lib/format";
import { C, type Ctx } from "./common";

type Span = 4 | 6 | 8 | 12;
const REF_SRC = "OpenAQ archive, AirNow station 8876";
const WX_SRC = "NOAA NCEI GHCNh, WMO 36870";

/* Weather */

export type Season = "all" | "heating" | "non_heating";

export async function WindRose({ c, season = "all", span = 6 }: { c: Ctx; season?: Season; span?: Span }) {
  const { t, f, lang } = c;
  const w = t.ui.weather;
  const title = `${w.rose}: ${season === "all" ? w.all : season === "heating" ? w.heating : w.nonHeating}`;
  const d = await api<Wind>(`/analysis/wind?season=${season}`);
  if (!d.ok) return <Widget t={t} lang={lang} title={title} state="error" error={d.error} span={span} />;
  const r = d.data.rose;
  if (!r.hours) return <Widget t={t} lang={lang} title={title} state="partial" partialNote={t.chart.empty} span={span} />;
  const inks: Ink[] = ["ramp-1", "ramp-2", "ramp-3", "ramp-4", "ramp-5"];
  const classes = r.pm25_classes.map(([lo, hi], i) => ({ label: hi == null ? `${f.num(lo)}+ µg/m³` : `${f.num(lo)}–${f.num(hi - 0.1)} µg/m³`, ink: inks[i] }));
  const shares = r.counts.map((row) => row.map((n) => n / r.hours));
  const spec: RoseSpec = {
    kind: "rose",
    locale: f.tag,
    ariaLabel: w.roseAria,
    unit: "%",
    height: 380,
    sectors: w.sectors,
    classes,
    shares,
    source: `${WX_SRC}; ${REF_SRC}`,
    legend: classes.map((x) => ({ label: x.label, ink: x.ink, key: "square" })),
    table: {
      columns: [w.windAxis.split(",")[0], ...classes.map((x) => x.label)],
      numeric: [false, ...classes.map(() => true)],
      rows: w.sectors.map((s, i) => [s, ...shares[i].map((v) => f.pct(v, 1))]),
    },
  };
  return (
    <Widget t={t} lang={lang} title={title} state="ready" span={span} meta={<>{w.roseNote(f.pct(r.calm_hours / r.hours))} {d.data.weather_source}.</>}>
      <C spec={spec} t={t} />
    </Widget>
  );
}

export async function WeatherScatter({ c, x, span = 6 }: { c: Ctx; x: "t_mean" | "wind_mean" | "rh_mean"; span?: Span }) {
  const { t, f, lang } = c;
  const w = t.ui.weather;
  const title = x === "t_mean" ? w.temp : x === "wind_mean" ? w.wind : w.humidity;
  const axis = x === "t_mean" ? w.tempAxis : x === "wind_mean" ? w.windAxis : w.rhAxis;
  const d = await api<Wind>("/analysis/wind");
  if (!d.ok) return <Widget t={t} lang={lang} title={title} state="error" error={d.error} span={span} />;
  const days = d.data.daily.filter((p) => p[x] != null);
  const missing = d.data.daily.length - days.length;
  const groups: ScatterSpec["groups"] = [
    { label: w.heating, ink: "series-fc", symbol: "triangle", points: days.filter((p) => p.heating).map((p) => [p[x] as number, p.pm25]) },
    { label: w.nonHeating, ink: "series-ref", symbol: "circle", points: days.filter((p) => !p.heating).map((p) => [p[x] as number, p.pm25]) },
  ];
  const spec: ScatterSpec = {
    kind: "scatter",
    locale: f.tag,
    ariaLabel: title,
    unit: "PM2.5, µg/m³",
    height: 320,
    xName: axis,
    groups,
    yRefs: [{ y: 15, label: t.ui.dash.whoLine(15) }],
    source: `${WX_SRC}; ${REF_SRC}`,
    legend: [
      { label: w.heating, ink: "series-fc", key: "triangle" },
      { label: w.nonHeating, ink: "series-ref", key: "dot" },
    ],
    table: {
      columns: [t.ui.day, axis, "PM2.5, µg/m³", w.heating],
      numeric: [false, true, true, false],
      rows: [...days].reverse().map((p) => [f.day(p.day), f.num(p[x]), f.num(p.pm25), p.heating ? w.heating : w.nonHeating]),
    },
  };
  return (
    <Widget t={t} lang={lang} title={title} state={missing > days.length ? "partial" : "ready"} span={span}
      meta={<>{w.tempNote} {w.association}</>} partialNote={missing ? w.dropped(f.int(missing), f.int(d.data.daily.length)) : undefined}>
      <C spec={spec} t={t} />
    </Widget>
  );
}

export async function UpperAirNote({ c }: { c: Ctx }) {
  const d = await api<Wind>("/analysis/wind");
  return (
    <div className="span-12">
      <Notice kind="info" title={c.t.ui.weather.upperAir}>
        <p>{d.ok ? d.data.upper_air : c.t.ui.weather.association}</p>
      </Notice>
    </div>
  );
}

/* Pollution */

export async function SideBySide({ c, span = 12 }: { c: Ctx; span?: Span }) {
  const { t, f, lang } = c;
  const p = t.ui.pollution;
  const d = await api<Pollution>("/analysis/pollution");
  if (!d.ok) return <Widget t={t} lang={lang} title={p.sideBySide} state="error" error={d.error} span={span} />;
  const pair = [...d.data.pm25_pm10_pairs].sort((a, b) => b.days.length - a.days.length)[0];
  if (!pair) return <Widget t={t} lang={lang} title={p.sideBySide} state="partial" partialNote={p.noPairs} span={span} />;
  const spec: TimeSpec = {
    kind: "time",
    step: "day",
    locale: f.tag,
    ariaLabel: `${p.sideBySide}: ${pair.name}`,
    unit: "µg/m³",
    maxGapMs: 1.5 * 864e5,
    lines: [
      { id: "pm25", label: "PM2.5", ink: "series-ref", symbol: "circle", points: pair.days.map((x) => [naiveMs(x.day), x.pm25]) },
      { id: "pm10", label: "PM10", ink: "series-fc", dash: true, symbol: "rect", points: pair.days.map((x) => [naiveMs(x.day), x.pm10]) },
    ],
    yRefs: [{ y: 15, label: "WHO PM2.5 15" }, { y: 45, label: "WHO PM10 45" }],
    source: `OpenAQ, ${pair.name}, ${t.ui.lowCostTag}`,
    legend: [{ label: "PM2.5", ink: "series-ref", key: "line" }, { label: "PM10", ink: "series-fc", key: "dash" }],
    table: {
      columns: [t.ui.day, "PM2.5", "PM10", "PM2.5 ÷ PM10"],
      numeric: [false, true, true, true],
      rows: [...pair.days].reverse().map((x) => [f.day(x.day), f.num(x.pm25), f.num(x.pm10), x.ratio == null ? t.noValue : f.num(x.ratio, 2)]),
    },
  };
  return (
    <Widget t={t} lang={lang} title={p.sideBySide} state={d.data.reference_reports_pm10 ? "ready" : "partial"} span={span}
      meta={p.sideNote(pair.name)} partialNote={d.data.reference_reports_pm10 ? undefined : p.noRefPm10}>
      <C spec={spec} t={t} />
    </Widget>
  );
}

export async function RatioBox({ c, span = 6 }: { c: Ctx; span?: Span }) {
  const { t, f, lang } = c;
  const p = t.ui.pollution;
  const d = await api<Pollution>("/analysis/pollution");
  if (!d.ok) return <Widget t={t} lang={lang} title={p.ratio} state="error" error={d.error} span={span} />;
  const pairs = d.data.pm25_pm10_pairs.filter((x) => x.ratio && x.ratio.n);
  if (!pairs.length) return <Widget t={t} lang={lang} title={p.ratio} state="partial" partialNote={p.noPairs} span={span} />;
  const spec: BoxSpec = {
    kind: "box",
    locale: f.tag,
    ariaLabel: p.ratio,
    unit: "PM2.5 ÷ PM10",
    categories: pairs.map((x) => x.name.replace(/-\d+$/, "")),
    boxes: pairs.map((x) => [x.ratio!.min!, x.ratio!.q1!, x.ratio!.median!, x.ratio!.q3!, x.ratio!.max!]),
    ink: "series-fc",
    source: `OpenAQ, ${t.ui.lowCostTag}`,
    table: {
      columns: [t.ui.station, "n", "min", "Q1", t.ui.value, "Q3", "max"],
      numeric: [false, true, true, true, true, true, true],
      rows: pairs.map((x) => [x.name, String(x.ratio!.n), f.num(x.ratio!.min, 2), f.num(x.ratio!.q1, 2), f.num(x.ratio!.median, 2), f.num(x.ratio!.q3, 2), f.num(x.ratio!.max, 2)]),
    },
  };
  return (
    <Widget t={t} lang={lang} title={p.ratio} state="ready" span={span} meta={p.ratioNote}>
      <C spec={spec} t={t} />
    </Widget>
  );
}

export async function ExceedanceBars({ c, span = 6 }: { c: Ctx; span?: Span }) {
  const { t, f, lang } = c;
  const p = t.ui.pollution;
  const d = await api<Pollution>("/analysis/pollution");
  if (!d.ok) return <Widget t={t} lang={lang} title={p.exceed} state="error" error={d.error} span={span} />;
  const ys = d.data.exceedance_by_year;
  const spec: BarSpec = {
    kind: "bar",
    locale: f.tag,
    ariaLabel: p.exceed,
    unit: t.ui.day,
    categories: ys.map((y) => String(y.year)),
    stack: true,
    series: [
      { label: p.above, ink: "warning", values: ys.map((y) => y.days_above) },
      { label: p.within, ink: "series-low", values: ys.map((y) => y.days_with_mean - y.days_above) },
    ],
    source: REF_SRC,
    legend: [{ label: p.above, ink: "warning", key: "square" }, { label: p.within, ink: "series-low", key: "square" }],
    table: {
      columns: [t.ui.year, p.above, p.within, "%"],
      numeric: [false, true, true, true],
      rows: ys.map((y) => [String(y.year), String(y.days_above), String(y.days_with_mean - y.days_above), f.pct(y.days_above / Math.max(1, y.days_with_mean))]),
    },
  };
  return (
    <Widget t={t} lang={lang} title={p.exceed} state="ready" span={span} meta={<>{p.exceedNote(f.num(d.data.guideline.pm25, 0))} {p.standardNote}</>}>
      <C spec={spec} t={t} />
    </Widget>
  );
}

export async function SeasonBox({ c, span = 6 }: { c: Ctx; span?: Span }) {
  const { t, f, lang } = c;
  const p = t.ui.pollution;
  const d = await api<Pollution>("/analysis/pollution");
  if (!d.ok) return <Widget t={t} lang={lang} title={p.bySeason} state="error" error={d.error} span={span} />;
  const order = ["DJF", "MAM", "JJA", "SON"];
  const ss = order.map((s) => d.data.by_season.find((x) => x.season === s)).filter((x) => x != null);
  const spec: BoxSpec = {
    kind: "box",
    locale: f.tag,
    ariaLabel: p.bySeason,
    unit: "PM2.5, µg/m³",
    categories: ss.map((x) => p.seasons[x.season]),
    boxes: ss.map((x) => (x.n ? [x.min!, x.q1!, x.median!, x.q3!, x.max!] : null)),
    ink: "series-ref",
    yRefs: [{ y: 15, label: t.ui.dash.whoLine(15) }],
    source: REF_SRC,
    table: {
      columns: [t.ui.season, "n", "min", "Q1", t.ui.value, "Q3", "max"],
      numeric: [false, true, true, true, true, true, true],
      rows: ss.map((x) => [p.seasons[x.season], String(x.n), f.num(x.min), f.num(x.q1), f.num(x.median), f.num(x.q3), f.num(x.max)]),
    },
  };
  return (
    <Widget t={t} lang={lang} title={p.bySeason} state="ready" span={span} meta={t.ui.history.monthlyNote}>
      <C spec={spec} t={t} />
    </Widget>
  );
}

/* Anomalies */

const RULE_INK: Record<string, Ink> = { spike: "critical", flatline: "warning", impossible: "accent", divergence: "secondary" };

export async function FlagSummary({ c, span = 6 }: { c: Ctx; span?: Span }) {
  const { t, f, lang } = c;
  const a = t.ui.anomaly;
  const d = await api<Flags>("/flags?limit=50");
  if (!d.ok) return <Widget t={t} lang={lang} title={a.summary} state="error" error={d.error} span={span} />;
  return (
    <Widget t={t} lang={lang} title={a.summary} state="ready" span={span} meta={a.summaryNote}>
      <div className="table-wrap" tabIndex={0}>
        <table className="stack" data-testid="flag-summary">
          <thead><tr><th scope="col">{a.cols.rule}</th><th scope="col">{t.ui.latest.cols.cls}</th><th scope="col" className="num">{a.count}</th><th scope="col" className="num">{t.ui.stations}</th><th scope="col">{a.first}</th><th scope="col">{a.last}</th></tr></thead>
          <tbody>
            {d.data.summary.map((s) => (
              <tr key={`${s.rule}-${s.sensor_class}`}>
                <td data-label={a.cols.rule}>{a.rules[s.rule] ?? s.rule}</td>
                <td data-label={t.ui.latest.cols.cls}>{t.classes[s.sensor_class as keyof typeof t.classes] ?? s.sensor_class}</td>
                <td data-label={a.count} className="num">{f.int(s.n)}</td>
                <td data-label={t.ui.stations} className="num">{f.int(s.stations)}</td>
                <td data-label={a.first} className="mono">{f.date(s.first_utc)}</td>
                <td data-label={a.last} className="mono">{f.date(s.last_utc)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Widget>
  );
}

export async function FlagDaily({ c, span = 6 }: { c: Ctx; span?: Span }) {
  const { t, f, lang } = c;
  const a = t.ui.anomaly;
  const d = await api<Flags>("/flags?limit=1");
  if (!d.ok) return <Widget t={t} lang={lang} title={a.recent} state="error" error={d.error} span={span} />;
  const days = [...new Set(d.data.last_90_days.map((x) => x.day))].sort();
  const rules = ["spike", "flatline", "impossible", "divergence"];
  const series: BarSpec["series"] = rules.map((r) => ({
    label: a.rules[r],
    ink: RULE_INK[r],
    values: days.map((day) => d.data.last_90_days.find((x) => x.day === day && x.rule === r)?.n ?? 0),
  }));
  const spec: BarSpec = {
    kind: "bar",
    locale: f.tag,
    ariaLabel: a.recentAria,
    unit: a.count,
    categories: days.map((x) => f.shortDay(x)),
    stack: true,
    series,
    legend: series.map((s) => ({ label: s.label, ink: s.ink, key: "square" })),
    table: {
      columns: [t.ui.day, ...series.map((s) => s.label)],
      numeric: [false, true, true, true, true],
      rows: days.map((day, i) => [f.day(day), ...series.map((s) => String(s.values[i]))]).reverse(),
    },
  };
  return (
    <Widget t={t} lang={lang} title={a.recent} state={days.length ? "ready" : "partial"} span={span} meta={a.summaryNote} partialNote={days.length ? undefined : t.chart.empty}>
      <C spec={spec} t={t} />
    </Widget>
  );
}

export async function FlagItems({ c, span = 12 }: { c: Ctx; span?: Span }) {
  const { t, f, lang } = c;
  const a = t.ui.anomaly;
  const d = await api<Flags>("/flags?limit=40");
  if (!d.ok) return <Widget t={t} lang={lang} title={a.items} state="error" error={d.error} span={span} />;
  return (
    <Widget t={t} lang={lang} title={a.items} state="ready" span={span} meta={t.ui.methodology.flagsNote}>
      <div className="table-wrap chart__table" tabIndex={0} role="region" aria-label={a.items}>
        <table className="stack" data-testid="flag-items">
          <thead><tr>{(["when", "station", "rule", "value", "score"] as const).map((k) => <th key={k} scope="col" className={k === "value" || k === "score" ? "num" : undefined}>{a.cols[k]}</th>)}</tr></thead>
          <tbody>
            {d.data.items.map((x, i) => (
              <tr key={i}>
                <td data-label={a.cols.when} className="mono">{f.dateTime(x.hour)}</td>
                <td data-label={a.cols.station}>{x.name}{x.sensor_class === "low_cost" ? <> <span className="badge badge--lowcost">{t.ui.lowCostTag}</span></> : null}</td>
                <td data-label={a.cols.rule}>{a.rules[x.rule] ?? x.rule}</td>
                <td data-label={a.cols.value} className="num">{x.value == null ? t.noValue : `${f.num(x.value)} µg/m³`}</td>
                <td data-label={a.cols.score} className="num">{x.score == null ? t.noValue : f.num(x.score, 1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Widget>
  );
}

/* Data quality */

export async function CoverageLines({ c, span = 12 }: { c: Ctx; span?: Span }) {
  const { t, f, lang } = c;
  const q = t.ui.quality;
  const d = await api<Coverage>("/quality/coverage");
  if (!d.ok) return <Widget t={t} lang={lang} title={q.coverage} state="error" error={d.error} span={span} />;
  const months = [...new Set(d.data.months.map((m) => m.month))].sort();
  const val = (cls: string) => months.map((m) => d.data.months.find((x) => x.month === m && x.sensor_class === cls)?.share_of_station_hours ?? null);
  const series: CatLineSpec["series"] = [
    { label: t.classes.reference, ink: "series-ref", values: val("reference") },
    { label: `${t.classes.low_cost} (${t.ui.lowCostTag})`, ink: "series-low", dash: true, values: val("low_cost") },
  ];
  const label = (m: string) => `${f.month(Number(m.slice(5)))} ${m.slice(0, 4)}`;
  const spec: CatLineSpec = {
    kind: "catline",
    locale: f.tag,
    ariaLabel: q.coverageAria,
    unit: "%",
    categories: months.map(label),
    series,
    percent: true,
    legend: series.map((s) => ({ label: s.label, ink: s.ink, key: s.dash ? "dash" : "line" })),
    table: {
      columns: [t.ui.month, ...series.map((s) => s.label), t.ui.stations],
      numeric: [false, true, true, true],
      rows: months.map((m, i) => [label(m), ...series.map((s) => (s.values[i] == null ? t.noValue : f.pct(s.values[i]))), String(d.data.months.filter((x) => x.month === m).reduce((a, x) => a + x.stations, 0))]).reverse(),
    },
  };
  return (
    <Widget t={t} lang={lang} title={q.coverage} state="ready" span={span} meta={q.coverageNote}>
      <C spec={spec} t={t} />
    </Widget>
  );
}

export async function MissingnessGrid({ c, days = 30, span = 12, limit = 40 }: { c: Ctx; days?: number; span?: Span; limit?: number }) {
  const { t, f, lang } = c;
  const q = t.ui.quality;
  const d = await api<Missingness>(`/quality/missingness?days=${days}`);
  if (!d.ok) return <Widget t={t} lang={lang} title={q.missing} state="error" error={d.error} span={span} />;
  const all = d.data.stations;
  const st = [...all.filter((s) => s.sensor_class === "reference"), ...all.filter((s) => s.sensor_class !== "reference").sort((a, b) => b.valid_hours.reduce((x, y) => x + y, 0) - a.valid_hours.reduce((x, y) => x + y, 0))].slice(0, limit);
  const spec: HeatSpec = {
    kind: "heat",
    locale: f.tag,
    ariaLabel: q.missingAria,
    unit: t.ui.hour,
    height: 60 + st.length * 16,
    xLabels: d.data.days.map((x) => f.day(x)),
    xTicks: d.data.days.map((x, i) => (i % 5 === 0 ? f.shortDay(x) : "")),
    yLabels: st.map((s) => s.name.replace(/-\d+$/, "")),
    cells: st.flatMap((s, y) => s.valid_hours.map((h, x) => [x, y, h === 0 ? null : h] as [number, number, number | null])),
    edges: [11, 17],
    inks: ["warning", "secondary", "primary"],
    missingText: `0 ${t.ui.hour}`,
    legend: [
      { label: "1–11 h", ink: "warning", key: "square" },
      { label: "12–17 h", ink: "secondary", key: "square" },
      { label: "18–24 h", ink: "primary", key: "square" },
      { label: "0 h", ink: "muted", key: "hatch" },
    ],
    table: {
      columns: [t.ui.station, ...d.data.days.map((x) => f.shortDay(x))],
      numeric: [false, ...d.data.days.map(() => true)],
      rows: st.map((s) => [s.name, ...s.valid_hours.map(String)]),
    },
  };
  return (
    <Widget t={t} lang={lang} title={q.missing} state={d.data.freshness.status === "stale" ? "stale" : "ready"} freshness={d.data.freshness} span={span}
      meta={<>{q.missingNote(days)} {q.shown(st.length, all.length)}</>}>
      <C spec={spec} t={t} />
    </Widget>
  );
}

export async function RejectedTable({ c, span = 6 }: { c: Ctx; span?: Span }) {
  const { t, f, lang } = c;
  const q = t.ui.quality;
  const d = await api<Rejected>("/quality/rejected");
  if (!d.ok) return <Widget t={t} lang={lang} title={q.rejected} state="error" error={d.error} span={span} />;
  return (
    <Widget t={t} lang={lang} title={q.rejected} state="ready" span={span} meta={q.rejectedNote}>
      <div className="table-wrap" tabIndex={0}>
        <table className="stack" data-testid="rejected">
          <thead><tr><th scope="col">{q.cols.reason}</th><th scope="col">{q.cols.flag}</th><th scope="col">{q.cols.parameter}</th><th scope="col" className="num">{q.cols.n}</th></tr></thead>
          <tbody>
            {d.data.by_reason.map((r) => (
              <tr key={`${r.flag}-${r.reason}-${r.parameter}`} data-reason={r.reason}>
                <td data-label={q.cols.reason}>{q.reasons[r.reason] ?? r.reason}</td>
                <td data-label={q.cols.flag}>{q.flags[r.flag] ?? r.flag}</td>
                <td data-label={q.cols.parameter}>{r.parameter === "pm25" ? "PM2.5" : r.parameter === "pm10" ? "PM10" : r.parameter}</td>
                <td data-label={q.cols.n} className="num">{f.int(r.n)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Widget>
  );
}

export async function FreshnessSummary({ c, span = 6 }: { c: Ctx; span?: Span }) {
  const { t, f, lang } = c;
  const q = t.ui.quality;
  const d = await api<Latest>("/latest");
  if (!d.ok) return <Widget t={t} lang={lang} title={q.freshness} state="error" error={d.error} span={span} />;
  const statuses = ["live", "delayed", "stale", "no_data"] as const;
  const classes = ["reference", "low_cost"] as const;
  const count = (cls: string, st: string) => d.data.stations.filter((s) => s.sensor_class === cls && (s.pm25?.freshness.status ?? "no_data") === st).length;
  return (
    <Widget t={t} lang={lang} title={q.freshness} state="ready" span={span} meta={q.freshnessNote}>
      <div className="table-wrap" tabIndex={0}>
        <table data-testid="freshness-summary">
          <thead><tr><th scope="col">{t.ui.latest.cols.cls}</th>{statuses.map((s) => <th key={s} scope="col" className="num">{t.fresh[s]}</th>)}</tr></thead>
          <tbody>
            {classes.map((cls) => (
              <tr key={cls}>
                <th scope="row" className="th-plain">{t.classes[cls]}</th>
                {statuses.map((s) => <td key={s} className="num">{f.int(count(cls, s))}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Widget>
  );
}

/* Methodology and sources */

export async function SourcesTable({ c, span = 12 }: { c: Ctx; span?: Span }) {
  const { t, f, lang } = c;
  const m = t.ui.methodology;
  const d = await api<Source[]>("/sources");
  if (!d.ok) return <Widget t={t} lang={lang} title={m.sourcesTitle} state="error" error={d.error} span={span} />;
  return (
    <Widget t={t} lang={lang} title={m.sourcesTitle} state="ready" span={span}>
      <div className="table-wrap" tabIndex={0}>
        <table className="stack" data-testid="sources">
          <thead><tr>{(["source", "provider", "licence", "newest", "status"] as const).map((k) => <th key={k} scope="col">{m.cols[k]}</th>)}</tr></thead>
          <tbody>
            {d.data.map((s) => (
              <tr key={s.id}>
                <td data-label={m.cols.source}><span className="cell"><a href={s.url}>{s.name}</a></span></td>
                <td data-label={m.cols.provider}><span className="cell">{s.provider}</span></td>
                <td data-label={m.cols.licence}><span className="cell">{s.license}</span></td>
                <td data-label={m.cols.newest}><span className="cell mono">{s.freshness.last_observation_utc ? f.date(s.freshness.last_observation_utc) : t.noValue}</span></td>
                <td data-label={m.cols.status}><span className="cell"><FreshnessTag f={s.freshness} t={t} lang={lang} /></span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Widget>
  );
}

export async function RulesPanel({ c, span = 12 }: { c: Ctx; span?: Span }) {
  const { t, lang } = c;
  const m = t.ui.methodology;
  const d = await api<Meta>("/meta");
  if (!d.ok) return <Widget t={t} lang={lang} title={m.freshnessTitle} state="error" error={d.error} span={span} />;
  const fh = d.data.freshness_hours;
  const fl = d.data.flags;
  const rows = (r: string[][]) => (
    <dl className="rules">{r.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
  );
  return (
    <Widget t={t} lang={lang} title={m.rulesTitle} state="ready" span={span} meta={t.ui.fc.methodNote}>
      <div className="grid-2">
        <div data-testid="freshness-rules"><h3>{m.freshnessTitle}</h3>{rows(m.freshnessRows(fh.live_below, fh.delayed_below))}</div>
        <div data-testid="flag-rules">
          <h3>{m.flagsTitle}</h3>
          {rows(m.flagRows({ spike: fl.spike.mad_z_above, days: fl.spike.window_days, flat: fl.flatline.same_value_hours, noise: fl.impossible.pm25_above_pm10_by_more_than, div: fl.divergence.mad_z_above, divH: fl.divergence.min_hours, divN: fl.divergence.min_stations }))}
          <p className="small muted mt-3">{m.flagsNote}</p>
        </div>
      </div>
    </Widget>
  );
}
