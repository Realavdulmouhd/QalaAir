import "server-only";
import { AqiTag, FreshnessTag, LowCostTag, Notice, Unavailable } from "@/components/bits";
import { LatestTable, type LatestRow } from "@/components/LatestTable";
import { StationMap, type MapStation, type MapText, type MapTimeline } from "@/components/StationMap";
import { Widget, stateOf } from "@/components/Widget";
import { api, type Latest, type Overview, type Recent, type Series, type StationCollection, type Timeline } from "@/lib/api";
import type { TimeSpec } from "@/lib/charts";
import { age, naiveMs, wallMs } from "@/lib/format";
import { C, PM_LABEL, sourceName, standardLines, type Ctx, type Param } from "./common";

/* The hero snapshot: the reference monitor only. Low-cost sensors never feed it. */
export async function Snapshot({ c }: { c: Ctx }) {
  const { t, f, lang } = c;
  const s = t.ui.snapshot;
  const [ov, lt] = await Promise.all([api<Overview>("/overview"), api<Latest>("/latest")]);
  if (!ov.ok) return <div className="snapshot" data-state="error"><Unavailable what={s.label} error={ov.error} t={t} /></div>;
  const ref = ov.data.reference;
  const st = lt.ok ? lt.data.stations.find((x) => x.sensor_class === "reference") : undefined;
  const r = st?.pm25;
  if (!ref || !r || r.value == null) {
    return (
      <div className="snapshot" data-state="partial">
        <p className="label">{s.label}</p>
        <Notice kind="partial" title={s.noReading} />
      </div>
    );
  }
  const state = stateOf(r.freshness);
  return (
    <div className="snapshot" data-state={state} data-testid="snapshot">
      <div className="widget__head">
        <p className="label">{s.label}</p>
        <FreshnessTag f={r.freshness} t={t} lang={lang} />
      </div>
      <p className="snapshot__value">
        <span className="figure" data-testid="snapshot-value">{f.num(r.value)}</span>
        <span className="snapshot__unit">µg/m³</span>
      </p>
      <p className="small muted">{s.hourly}</p>
      {ref.aqi ? (
        <p>
          <AqiTag category={ref.aqi.category} t={t} /> <span className="small muted">{s.category}, AQI <span className="mono">{ref.aqi.index}</span>. {s.categoryNote}</span>
        </p>
      ) : null}
      <dl>
        <dt>{s.measured}</dt>
        <dd><span className="mono">{f.dateTime(r.measured_at_utc)}</span></dd>
        <dt>{s.pm10}</dt>
        <dd>{st.pm10 && st.pm10.value != null ? <><span className="mono">{f.num(st.pm10.value)}</span> µg/m³</> : s.noPm10}</dd>
        <dt>{s.station}</dt>
        <dd>{st.name}, {st.provider}</dd>
        <dt>{s.source}</dt>
        <dd>{sourceName(st.source)}</dd>
      </dl>
      {state === "stale" ? <Notice kind="stale" title={s.notToday(f.dateTime(r.measured_at_utc))} /> : null}
    </div>
  );
}

export function mapText(c: Ctx): MapText {
  const { t, lang } = c;
  const m = t.ui.map;
  return {
    aria: m.aria,
    layersTitle: m.layers,
    legendTitle: m.legend,
    pollutant: m.pollutant,
    classes: t.classes,
    lowCostNote: m.lowCostPopup,
    categories: t.aqi,
    scaleNote: { pm25: m.scaleNote("PM2.5"), pm10: m.scaleNote("PM10") },
    unit: "µg/m³",
    basemapMissing: m.basemapMissing,
    noSurface: m.noSurface,
    fresh: t.fresh,
    ageShort: m.ageShort,
    popup: m.popup,
    timeline: { ...m.timeline, nowAfter: m.timeline.nowAfter("{gap}") },
    stationPrefix: lang === "en" ? "" : `/${lang}`,
    locale: c.f.tag,
  };
}

export async function MapSection({ c, timelineHours, param = "pm25", tall }: { c: Ctx; timelineHours?: number; param?: Param; tall?: boolean }) {
  const { t, lang } = c;
  const [lt, st, tl] = await Promise.all([
    api<Latest>("/latest"),
    api<StationCollection>("/stations?sensor_class=weather"),
    timelineHours ? api<Timeline>(`/network/timeline?hours=${timelineHours}&parameter=${param}`) : Promise.resolve(null),
  ]);
  const title = t.ui.sections.map[0];
  if (!lt.ok) return <Widget t={t} lang={lang} title={title} state="error" error={lt.error} span={12} />;
  const toReading = (r: Latest["stations"][number]["pm25"]) =>
    r ? { value: r.value, measured_at_utc: r.measured_at_utc, status: r.freshness.status, age_hours: r.freshness.age_hours } : null;
  const stations: MapStation[] = lt.data.stations.map((s) => ({
    id: s.station_id,
    name: s.name,
    provider: s.provider,
    sensorClass: s.sensor_class,
    source: sourceName(s.source),
    lon: s.coordinates[0],
    lat: s.coordinates[1],
    pm25: toReading(s.pm25),
    pm10: toReading(s.pm10),
    reportsPm10: s.reports_pm10,
  }));
  if (st.ok) {
    for (const w of st.data.features) {
      stations.push({
        id: w.properties.id,
        name: w.properties.name,
        provider: w.properties.provider,
        sensorClass: "weather",
        source: sourceName(w.properties.source),
        lon: w.geometry.coordinates[0],
        lat: w.geometry.coordinates[1],
        pm25: null,
        pm10: null,
        reportsPm10: false,
      });
    }
  }
  let timeline: MapTimeline | undefined;
  if (tl && tl.ok && tl.data.hours_utc.length) {
    timeline = {
      parameter: tl.data.parameter,
      hoursUtc: tl.data.hours_utc,
      values: Object.fromEntries(tl.data.stations.map((s) => [s.station_id, s.values])),
    };
  }
  const ref = lt.data.stations.find((s) => s.sensor_class === "reference");
  const state = stateOf(ref?.pm25?.freshness ?? null, !st.ok || (tl != null && !tl.ok));
  return (
    <Widget t={t} lang={lang} title={title} state={state} freshness={ref?.pm25?.freshness} span={12}
      meta={t.ui.map.lowCostNote}
      partialNote={!st.ok ? t.unavailable(t.classes.weather) : tl && !tl.ok ? t.unavailable(t.ui.map.timeline.label) : undefined}>
      <StationMap stations={stations} text={mapText(c)} timeline={timeline} tall={tall} />
    </Widget>
  );
}

export async function LatestSection({ c }: { c: Ctx }) {
  const { t, f, lang } = c;
  const lt = await api<Latest>("/latest");
  const title = t.ui.sections.latest[0];
  if (!lt.ok) return <Widget t={t} lang={lang} title={title} state="error" error={lt.error} span={12} />;
  const cell = (r: Latest["stations"][number]["pm25"], reports: boolean) =>
    !reports ? { text: t.ui.latest.notReported, sort: null } : !r || r.value == null ? { text: t.ui.latest.noValue, sort: null } : { text: f.num(r.value), sort: r.value };
  const rows: LatestRow[] = lt.data.stations.map((s) => {
    const newest = [s.pm25, s.pm10].filter(Boolean).sort((a, b) => Date.parse(b!.measured_at_utc) - Date.parse(a!.measured_at_utc))[0];
    return {
      id: s.station_id,
      name: s.name,
      cls: s.sensor_class,
      clsLabel: t.classes[s.sensor_class],
      pm25: cell(s.pm25, s.reports_pm25),
      pm10: cell(s.pm10, s.reports_pm10),
      measured: newest ? { text: f.dateTime(newest.measured_at_utc), sort: Date.parse(newest.measured_at_utc) } : { text: t.noValue, sort: null },
      status: newest?.freshness.status ?? "no_data",
      statusLabel: t.fresh[newest?.freshness.status ?? "no_data"],
      age: newest && newest.freshness.status !== "live" ? age(newest.freshness.age_hours, t.age) : "",
    };
  });
  const ref = lt.data.stations.find((s) => s.sensor_class === "reference");
  return (
    <Widget t={t} lang={lang} title={title} state={stateOf(ref?.pm25?.freshness)} freshness={ref?.pm25?.freshness} span={12}
      meta={t.ui.sections.latest[1]}>
      <LatestTable rows={rows} cols={t.ui.latest.cols} sortBy={t.ui.latest.sortBy("{col}")} caption={t.ui.latest.caption(rows.length)}
        lowCost={t.ui.lowCostTag} stationPrefix={lang === "en" ? "" : `/${lang}`} />
    </Widget>
  );
}

export async function RecentChart({ c, param, hours = 72, std = "who", span = 6 }: { c: Ctx; param: Param; hours?: number; std?: "who" | "epa"; span?: 4 | 6 | 8 | 12 }) {
  const { t, f, lang } = c;
  const r = t.ui.recent;
  const p = PM_LABEL[param];
  const title = hours === 72 ? r.title(p) : `${p}, ${t.ui.dash.periods[hours === 24 ? "24h" : hours === 168 ? "7d" : "72h"]}`;
  const [rec, lt] = await Promise.all([api<Recent>(`/recent?parameter=${param}&hours=${hours}`), api<Latest>("/latest")]);
  if (!rec.ok) return <Widget t={t} lang={lang} title={title} state="error" error={rec.error} span={span} />;
  const d = rec.data;
  if (!d.end_utc) {
    return <Widget t={t} lang={lang} title={title} state="partial" partialNote={r.none} span={span} />;
  }
  const refLatest = lt.ok ? lt.data.stations.find((s) => s.sensor_class === "reference") : undefined;
  const missingRef = !d.reference || d.reference.points.length === 0;
  const partialNote = !missingRef
    ? undefined
    : param === "pm10" && refLatest && !refLatest.reports_pm10
      ? r.noReferencePm10
      : refLatest?.pm25
        ? r.noReference(f.dateTime(refLatest.pm25.measured_at_utc))
        : r.noReference(t.noValue);
  const lines: TimeSpec["lines"] = [];
  if (d.reference?.points.length) {
    lines.push({ id: "ref", label: r.reference, ink: "series-ref", symbol: "none", points: d.reference.points.map((x) => [wallMs(x.t_utc), x.value]) });
  }
  if (d.low_cost_median.length) {
    lines.push({ id: "lc", label: `${r.median} (${t.ui.lowCostTag})`, ink: "series-low", dash: true, symbol: "none", points: d.low_cost_median.map((x) => [wallMs(x.t_utc), x.value]) });
  }
  const first = d.low_cost_median[0]?.t_utc ?? d.reference?.points[0]?.t_utc;
  const spec: TimeSpec = {
    kind: "time",
    step: "hour",
    locale: f.tag,
    ariaLabel: r.aria(p),
    unit: `${p}, µg/m³`,
    lines,
    maxGapMs: 3 * 3.6e6,
    yRefs: standardLines(c, param, std),
    source: `${t.ui.source}: OpenAQ. ${r.medianNote(d.low_cost_stations)}`,
    legend: lines.map((l) => ({ label: l.label, ink: l.ink, key: l.dash ? "dash" : "line" })),
    table: {
      columns: [`${t.ui.hour}`, r.reference, r.median, "n"],
      numeric: [false, true, true, true],
      rows: mergeHours(d).map(([iso, a, b, n]) => [f.dateTime(iso), a == null ? t.noValue : f.num(a), b == null ? t.noValue : f.num(b), n == null ? "" : String(n)]),
    },
  };
  return (
    <Widget t={t} lang={lang} title={title} state={stateOf(d.freshness, missingRef)} freshness={d.freshness} span={span}
      meta={<>{first ? r.window(f.dateTime(first), f.dateTime(d.end_utc)) : null}. {r.medianNote(d.low_cost_stations)}</>}
      partialNote={partialNote}>
      <C spec={spec} t={t} />
      {param === "pm25" ? null : <p className="widget__foot"><LowCostTag t={t} /></p>}
    </Widget>
  );
}

function mergeHours(d: Recent): [string, number | null, number | null, number | null][] {
  const m = new Map<string, [string, number | null, number | null, number | null]>();
  for (const x of d.reference?.points ?? []) m.set(x.t_utc, [x.t_utc, x.value, null, null]);
  for (const x of d.low_cost_median) {
    const row = m.get(x.t_utc) ?? [x.t_utc, null, null, null];
    row[2] = x.value;
    row[3] = x.n;
    m.set(x.t_utc, row);
  }
  return [...m.values()].sort((a, b) => a[0].localeCompare(b[0])).reverse();
}

export type Period = "24h" | "72h" | "7d" | "30d" | "1y" | "custom";
export const PERIOD_HOURS: Record<Exclude<Period, "custom">, number> = { "24h": 24, "72h": 72, "7d": 168, "30d": 720, "1y": 8760 };

/* The reference monitor over any period, ending at its own newest reading or at a chosen range. */
export async function RefSeries({ c, param, period, from, to, std = "who" }: { c: Ctx; param: Param; period: Period; from?: string; to?: string; std?: "who" | "epa" }) {
  const { t, f, lang } = c;
  const d = t.ui.dash;
  const p = PM_LABEL[param];
  const title = d.refSeries(p);
  const lt = await api<Latest>("/latest");
  if (!lt.ok) return <Widget t={t} lang={lang} title={title} state="error" error={lt.error} span={12} />;
  const ref = lt.data.stations.find((s) => s.sensor_class === "reference");
  if (!ref) return <Widget t={t} lang={lang} title={title} state="partial" partialNote={t.ui.snapshot.noReading} span={12} />;
  if (param === "pm10" && !ref.reports_pm10) return <Widget t={t} lang={lang} title={title} state="partial" partialNote={d.refNoPm10} span={12} />;
  const reading = param === "pm25" ? ref.pm25 : ref.pm10;
  const endIso = period === "custom" && to ? `${to}T23:59:59+05:00` : reading?.measured_at_utc;
  if (!endIso) return <Widget t={t} lang={lang} title={title} state="partial" partialNote={t.ui.snapshot.noReading} span={12} />;
  const hours = period === "custom" && from ? (Date.parse(endIso) - Date.parse(`${from}T00:00:00+05:00`)) / 3.6e6 : PERIOD_HOURS[period as Exclude<Period, "custom">];
  const daily = hours > 62 * 24;
  const start = new Date(Date.parse(endIso) - hours * 3.6e6).toISOString();
  const q = new URLSearchParams({ parameter: param, resolution: daily ? "day" : "hour", start, end: new Date(Date.parse(endIso)).toISOString() });
  const s = await api<Series>(`/stations/${ref.station_id}/series?${q}`);
  if (!s.ok) return <Widget t={t} lang={lang} title={title} state="error" error={s.error} span={12} />;
  const pts = s.data.points;
  const missing = pts.filter((x) => x.value == null).length;
  const spec: TimeSpec = {
    kind: "time",
    step: daily ? "day" : "hour",
    locale: f.tag,
    ariaLabel: title,
    unit: `${p}, µg/m³${daily ? `, ${t.ui.day}` : `, ${t.ui.hour}`}`,
    lines: [{ id: "ref", label: t.ui.recent.reference, ink: "series-ref", symbol: daily ? "circle" : "none", points: pts.map((x) => [naiveMs(x.t), x.value]) }],
    maxGapMs: daily ? 1.5 * 864e5 : 3 * 3.6e6,
    yRefs: standardLines(c, param, std),
    source: `${t.ui.source}: ${sourceName(ref.source)}, ${ref.provider}, ${ref.name}`,
    table: {
      columns: [daily ? t.ui.day : `${t.ui.hour}`, `${p}, µg/m³`, "n"],
      numeric: [false, true, true],
      rows: [...pts].reverse().map((x) => [daily ? f.day(x.t.slice(0, 10)) : f.wall(x.t), x.value == null ? t.noValue : f.num(x.value), String(x.n_valid)]),
    },
  };
  return (
    <Widget t={t} lang={lang} title={title} state={reading ? stateOf(reading.freshness, missing > 0) : "partial"} freshness={reading?.freshness} span={12}
      meta={<>{t.ui.recent.window(f.dateTime(start), f.dateTime(new Date(Date.parse(endIso)).toISOString()))}. {period === "custom" ? d.customRange : null}</>}
      partialNote={pts.length === 0 ? t.chart.empty : undefined}>
      <C spec={spec} t={t} />
    </Widget>
  );
}
