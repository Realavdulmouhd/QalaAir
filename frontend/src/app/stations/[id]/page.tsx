import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FreshnessTag, Unavailable } from "@/components/bits";
import { TimeChart } from "@/components/TimeChart";
import { api, type Series, type StationCollection } from "@/lib/api";
import { CLASS_LABEL, int, localDate, localDateTime, naiveMs, pct } from "@/lib/format";

export const metadata: Metadata = { title: "Station" };

type Completeness = { month: string; hours_with_data: number; completeness: number }[];

export default async function StationPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ view?: string }>;
}) {
  const { id } = await params;
  const { view } = await searchParams;
  if (!/^\d{1,9}$/.test(id)) notFound();
  const hourly = view === "hour";
  const [stations, series, comp] = await Promise.all([
    api<StationCollection>("/stations"),
    api<Series>(`/stations/${id}/series?resolution=${hourly ? "hour" : "day"}`),
    api<Completeness>(`/stations/${id}/completeness`),
  ]);
  const st = stations.ok ? stations.data.features.find((f) => String(f.properties.id) === id) : undefined;
  if (stations.ok && !st) notFound();
  const p = st?.properties;

  return (
    <>
      <header>
        <p className="crumb"><Link href="/stations">Stations</Link>{p ? ` / ${CLASS_LABEL[p.sensor_class]}` : ""}</p>
        <h1>{p?.name ?? `Station ${id}`}</h1>
        {p && (
          <p className="lede">
            {p.provider}{p.provider_verified ? "" : " (provider not yet verified)"}. Source ID {p.source_station_id} in {p.source}.
          </p>
        )}
      </header>
      {p?.sensor_class === "low_cost" && (
        <div className="notice notice--info">
          <strong>Low-cost optical sensor.</strong>
          <p>
            These read particles by light scattering and are sensitive to humidity. Values here are as reported, with no
            correction applied. Compare trends, not absolute levels, with the reference monitor.
          </p>
        </div>
      )}

      <section className="section grid grid--main">
        <div>
          <div className="section__head">
            <h2>PM2.5, {hourly ? "hourly, last 14 days of record" : "daily mean, last year of record"}</h2>
            <nav className="segmented" aria-label="Resolution">
              <Link href={`/stations/${id}`} aria-current={!hourly ? "true" : undefined}>Daily</Link>
              <Link href={`/stations/${id}?view=hour`} aria-current={hourly ? "true" : undefined}>Hourly</Link>
            </nav>
          </div>
          {series.ok ? (
            <>
              <TimeChart
                ariaLabel={`PM2.5 ${hourly ? "hourly" : "daily"} at ${p?.name ?? id}`}
                unit="µg/m³"
                dateFmt={hourly ? "hour" : "day"}
                maxGapMs={(hourly ? 3600000 : 86400000) * 1.5}
                lines={[{ id: "v", label: hourly ? "Hourly mean, measured" : "Daily mean, measured",
                  color: p?.sensor_class === "low_cost" ? "var(--series-2)" : "var(--series-1)",
                  marker: p?.sensor_class === "low_cost" ? "diamond" : "circle", width: 1.5,
                  points: series.data.points.map((q) => ({ x: naiveMs(q.t), y: q.value })) }]}
              />
              <p className="chart__foot">{series.data.note}</p>
            </>
          ) : <Unavailable what="This station's series" error={series.error} />}
        </div>
        <aside>
          {p && (
            <dl className="facts">
              <dt>Status</dt><dd><FreshnessTag f={p.freshness} /></dd>
              <dt>Last record</dt><dd>{localDateTime(p.freshness.last_observation_utc)}</dd>
              <dt>First record</dt><dd>{localDate(p.first_observation_utc)}</dd>
              <dt>Raw rows</dt><dd>{int(p.observations)}</dd>
              <dt>Coordinates</dt><dd className="figure">{st!.geometry.coordinates[1].toFixed(5)}, {st!.geometry.coordinates[0].toFixed(5)}</dd>
            </dl>
          )}
        </aside>
      </section>

      <section className="section">
        <div className="section__head">
          <h2>Monthly completeness</h2>
          <p className="section__note">Share of hours in each month with at least one valid reading. Dashed: no data.</p>
        </div>
        {comp.ok && comp.data.length ? <MonthStrip rows={comp.data} /> : <p>No completeness data.</p>}
      </section>
    </>
  );
}

function MonthStrip({ rows }: { rows: Completeness }) {
  const byMonth = new Map(rows.map((r) => [r.month, r]));
  const first = rows[0].month, last = rows[rows.length - 1].month;
  const months: string[] = [];
  for (let y = +first.slice(0, 4), m = +first.slice(5); `${y}-${String(m).padStart(2, "0")}` <= last; m === 12 ? (y++, m = 1) : m++) {
    months.push(`${y}-${String(m).padStart(2, "0")}`);
  }
  return (
    <figure style={{ margin: 0 }}>
      <div className="strip" role="img" aria-label="Monthly data completeness bars">
        {months.map((m) => {
          const r = byMonth.get(m);
          return r ? (
            <span key={m} style={{ height: `${Math.max(r.completeness * 100, 3)}%` }} title={`${m}: ${pct(r.completeness)} of hours`} />
          ) : <span key={m} className="is-empty" title={`${m}: no data`} />;
        })}
      </div>
      <figcaption style={{ display: "flex", justifyContent: "space-between", fontSize: ".75rem", color: "var(--ink-3)", marginTop: ".35rem" }}>
        <span>{first}</span><span>{last}</span>
      </figcaption>
      <details style={{ marginTop: ".75rem", fontSize: "var(--step--1)" }}>
        <summary>Table view</summary>
        <div className="table-wrap" tabIndex={0} style={{ marginTop: ".5rem" }}>
          <table>
            <thead><tr><th>Month</th><th className="num">Hours with data</th><th className="num">Completeness</th></tr></thead>
            <tbody>{months.map((m) => { const r = byMonth.get(m); return (
              <tr key={m}><td>{m}</td><td className="num">{r ? r.hours_with_data : 0}</td><td className="num">{r ? pct(r.completeness) : "0%"}</td></tr>
            ); })}</tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
