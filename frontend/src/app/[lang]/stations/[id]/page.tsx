import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FreshnessTag, LowCostTag, Notice } from "@/components/bits";
import { C, ctx, sourceName } from "@/components/sections/common";
import { Widget } from "@/components/Widget";
import { getDict, localePath, type Locale } from "@/i18n";
import { api, type Series, type StationCollection } from "@/lib/api";
import type { BarSpec, TimeSpec } from "@/lib/charts";
import { naiveMs } from "@/lib/format";

type Params = Promise<{ lang: Locale; id: string }>;
type Completeness = { month: string; hours_with_data: number; completeness: number }[];

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { lang, id } = await params;
  return { title: getDict(lang).station.fallbackTitle(id) };
}

const DAY_MS = 86400000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export default async function StationPage({ params, searchParams }: { params: Params; searchParams: Promise<{ view?: string }> }) {
  const { lang, id } = await params;
  const c = ctx(lang);
  const { t, f } = c;
  const k = t.station;
  const { view } = await searchParams;
  if (!/^\d{1,9}$/.test(id)) notFound();
  const hourly = view === "hour";
  const stations = await api<StationCollection>("/stations");
  const st = stations.ok ? stations.data.features.find((x) => String(x.properties.id) === id) : undefined;
  if (stations.ok && !st) notFound();
  const p = st?.properties;
  if (p?.sensor_class === "weather") return <WeatherStation lang={lang} id={id} st={st!} />;
  const [series, comp] = await Promise.all([
    api<Series>(`/stations/${id}/series?resolution=${hourly ? "hour" : "day"}`),
    api<Completeness>(`/stations/${id}/completeness`),
  ]);
  const lastMs = p?.freshness.last_observation_utc ? Date.parse(p.freshness.last_observation_utc) : null;
  const self = localePath(lang, `/stations/${id}`);
  const name = p?.name ?? k.fallbackTitle(id);
  const low = p?.sensor_class === "low_cost";
  const title = hourly ? k.hourlyTitle : k.dailyTitle;

  let chart: TimeSpec | null = null;
  if (series.ok) {
    const pts = series.data.points;
    chart = {
      kind: "time",
      step: hourly ? "hour" : "day",
      locale: f.tag,
      ariaLabel: k.aria(hourly, name),
      unit: "PM2.5, µg/m³",
      maxGapMs: (hourly ? 3.6e6 : DAY_MS) * 1.5,
      lines: [{ id: "v", label: hourly ? k.seriesHourly : k.seriesDaily, ink: low ? "series-low" : "series-ref", symbol: hourly ? "none" : low ? "rect" : "circle", points: pts.map((q) => [naiveMs(q.t), q.value]) }],
      yRefs: [{ y: 15, label: t.ui.dash.whoLine(15) }],
      source: p ? `${t.ui.source}: ${sourceName(p.source)}, ${p.provider}, ${name}${low ? `. ${t.ui.lowCostTag}` : ""}` : undefined,
      table: {
        columns: [hourly ? `${t.ui.hour}` : t.ui.day, "PM2.5, µg/m³", "n"],
        numeric: [false, true, true],
        rows: [...pts].reverse().map((q) => [hourly ? f.wall(q.t) : f.day(q.t.slice(0, 10)), q.value == null ? t.noValue : f.num(q.value), String(q.n_valid)]),
      },
    };
  }

  let strip: BarSpec | null = null;
  if (comp.ok && comp.data.length) {
    const byMonth = new Map(comp.data.map((r) => [r.month, r]));
    const first = comp.data[0].month, last = comp.data[comp.data.length - 1].month;
    const months: string[] = [];
    for (let y = +first.slice(0, 4), m = +first.slice(5); `${y}-${String(m).padStart(2, "0")}` <= last; m === 12 ? (y++, m = 1) : m++) {
      months.push(`${y}-${String(m).padStart(2, "0")}`);
    }
    const label = (m: string) => `${f.month(Number(m.slice(5)))} ${m.slice(0, 4)}`;
    strip = {
      kind: "bar",
      locale: f.tag,
      ariaLabel: k.compAria,
      unit: k.compCols.share,
      height: 200,
      categories: months.map(label),
      series: [{ label: k.compCols.share, ink: low ? "series-low" : "series-ref", values: months.map((m) => byMonth.get(m)?.completeness ?? null) }],
      percent: true,
      yMax: 1,
      table: {
        columns: [k.compCols.month, k.compCols.hours, k.compCols.share],
        numeric: [false, true, true],
        rows: months.map((m) => { const r = byMonth.get(m); return [label(m), r ? f.int(r.hours_with_data) : "0", r ? f.pct(r.completeness) : t.noValue]; }),
      },
    };
  }

  return (
    <main className="page">
      <header className="page-head">
        <p className="label"><Link href={localePath(lang, "/map")}>{k.crumb}</Link>{p ? ` / ${t.classes[p.sensor_class]}` : ""}</p>
        <h1>{name}</h1>
        {p && <p className="lede">{k.provider(p.provider, p.provider_verified)} {k.sourceId(p.source_station_id, p.source)} {t.ui.tz} {low ? <LowCostTag t={t} /> : null}</p>}
      </header>
      {low && <Notice kind="info" title={k.lowCostTitle}><p>{k.lowCostBody}</p></Notice>}

      <div className="dash__grid">
        {p && st && (
          <dl className="facts span-12">
            <div className="fact"><dt className="label">{k.facts.status}</dt><dd className="fact__note"><FreshnessTag lang={lang} f={p.freshness} t={t} /></dd></div>
            <div className="fact"><dt className="label">{k.facts.last}</dt><dd className="fact__note mono">{f.dateTime(p.freshness.last_observation_utc)}</dd></div>
            <div className="fact"><dt className="label">{k.facts.first}</dt><dd className="fact__note mono">{f.date(p.first_observation_utc)}</dd></div>
            <div className="fact"><dt className="label">{k.facts.rows}</dt><dd className="fact__note mono">{f.int(p.observations)}</dd></div>
            <div className="fact"><dt className="label">{k.facts.coords}</dt><dd className="fact__note mono">{st.geometry.coordinates[1].toFixed(5)}, {st.geometry.coordinates[0].toFixed(5)}</dd></div>
          </dl>
        )}
        {series.ok && chart ? (
          <Widget t={t} lang={lang} title={title} state={p ? (p.freshness.status === "stale" ? "stale" : series.data.points.length ? "ready" : "partial") : "partial"}
            freshness={p?.freshness} span={12} meta={series.data.note} partialNote={series.data.points.length ? undefined : t.chart.empty}>
            <nav aria-label={k.resolution}>
              <ul className="segmented">
                <li><Link href={self} aria-current={!hourly ? "true" : undefined}>{k.daily}</Link></li>
                <li><Link href={`${self}?view=hour`} aria-current={hourly ? "true" : undefined}>{k.hourly}</Link></li>
              </ul>
            </nav>
            <C spec={chart} t={t} />
          </Widget>
        ) : !series.ok ? (
          <Widget t={t} lang={lang} title={title} state="error" error={series.error} span={12} />
        ) : null}
        {strip ? (
          <Widget t={t} lang={lang} title={k.compTitle} state="ready" span={12} meta={k.compNote}><C spec={strip} t={t} /></Widget>
        ) : (
          <Widget t={t} lang={lang} title={k.compTitle} state="partial" span={12} partialNote={k.compNone} />
        )}
        {p && lastMs != null && (
          <section className="card span-12" aria-labelledby="csv">
            <h3 id="csv" className="widget__title">{k.csvTitle}</h3>
            <p className="widget__meta">{k.csvBody}</p>
            <form className="download csv-form" method="get" action={`/api/v1/stations/${id}/readings.csv`}>
              <label>{k.csvFrom}<input type="date" name="start" defaultValue={isoDay(lastMs - 30 * DAY_MS)} required /></label>
              <label>{k.csvTo}<input type="date" name="end" defaultValue={isoDay(lastMs + DAY_MS)} required /></label>
              <button type="submit" className="btn btn--primary">{k.csvButton}</button>
            </form>
          </section>
        )}
      </div>
    </main>
  );
}

/* A weather station has no PM series: say what it measures and where it is used. */
function WeatherStation({ lang, id, st }: { lang: Locale; id: string; st: StationCollection["features"][number] }) {
  const { t, f } = ctx(lang);
  const k = t.station;
  const p = st.properties;
  return (
    <main className="page">
      <header className="page-head">
        <p className="label"><Link href={localePath(lang, "/map")}>{k.crumb}</Link> / {t.classes.weather}</p>
        <h1>{p.name}</h1>
        <p className="lede">{k.provider(p.provider, p.provider_verified)} {k.sourceId(p.source_station_id, p.source)} {t.ui.tz}</p>
      </header>
      <Notice kind="info" title={k.weatherTitle}>
        <p>{k.weatherBody} <Link href={localePath(lang, "/dashboard/weather")}>{k.weatherLink}</Link></p>
      </Notice>
      <dl className="facts" data-station={id}>
        <div className="fact"><dt className="label">{k.facts.status}</dt><dd className="fact__note"><FreshnessTag lang={lang} f={p.freshness} t={t} /></dd></div>
        <div className="fact"><dt className="label">{k.facts.last}</dt><dd className="fact__note mono">{f.dateTime(p.freshness.last_observation_utc)}</dd></div>
        <div className="fact"><dt className="label">{k.facts.first}</dt><dd className="fact__note mono">{f.date(p.first_observation_utc)}</dd></div>
        <div className="fact"><dt className="label">{k.facts.rows}</dt><dd className="fact__note mono">{f.int(p.observations)}</dd></div>
        <div className="fact"><dt className="label">{k.facts.coords}</dt><dd className="fact__note mono">{st.geometry.coordinates[1].toFixed(5)}, {st.geometry.coordinates[0].toFixed(5)}</dd></div>
      </dl>
    </main>
  );
}
