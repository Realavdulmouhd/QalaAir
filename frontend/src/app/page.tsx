import Link from "next/link";
import { AqiChip, FreshnessTag, Unavailable } from "@/components/bits";
import { TimeChart } from "@/components/TimeChart";
import { api, type EvalReport, type Metric, type Overview, type Series, type Source } from "@/lib/api";
import { MODEL_LABEL, age, int, localDate, localDateTime, naiveMs, num, pct, wallMs } from "@/lib/format";

export default async function Home() {
  const [ov, sources, evalr] = await Promise.all([
    api<Overview>("/overview"),
    api<Source[]>("/sources"),
    api<EvalReport>("/forecast/evaluation"),
  ]);
  const ref = ov.ok ? ov.data.reference : null;
  const daily = ref ? await api<Series>(`/stations/${ref.station_id}/series?resolution=day`) : null;
  const who24 = ov.ok ? ov.data.guidelines.who_2021.pm25["24h"] : 15;

  return (
    <>
      <header>
        <h1>PM2.5 in Almaty</h1>
        <p className="lede">
          Every reading here carries its source, its age and its quality flag. Model output is drawn apart from
          measurements, and a missing hour stays missing.
        </p>
      </header>

      {!ov.ok && <Unavailable what="The overview" error={ov.error} />}

      {ref && !ref.is_current && (
        <div className="notice" role="status">
          <h2 className="notice__title">Last reading: {localDate(ref.freshness.last_observation_utc)}</h2>
          <p>
            The newest reference-monitor data QalaAir holds is from {localDateTime(ref.freshness.last_observation_utc)},{" "}
            {age(ref.freshness.age_hours)}. The OpenAQ public archive stops there for this monitor, and the live
            OpenAQ API is not connected yet. For today&rsquo;s air, use a live service.
          </p>
        </div>
      )}

      {ref && (
        <section className="section grid grid--main" aria-labelledby="latest">
          <div>
            <div className="section__head">
              <h2 id="latest">Reference monitor, last reported hours</h2>
              <FreshnessTag f={ref.freshness} />
            </div>
            <div className="reading">
              <span className="reading__label">NowCast PM2.5 at {localDateTime(ref.freshness.last_observation_utc)}</span>
              <span className="reading__value">
                {num(ref.nowcast_pm25)}
                <span className="reading__unit">µg/m³</span>
              </span>
              {ref.aqi && (
                <span className="reading__meta">
                  <AqiChip category={ref.aqi.category} label={ref.aqi.label} />, AQI {ref.aqi.index} on the {ref.aqi_scale}
                </span>
              )}
            </div>
            <div style={{ marginTop: "1.5rem" }}>
              <TimeChart
                ariaLabel="Hourly PM2.5 at the reference monitor over its last reported 24 hours"
                unit="µg/m³"
                dateFmt="hour"
                height={200}
                maxGapMs={60 * 60 * 1000 * 1.5}
                lines={[{ id: "obs", label: "Measured hourly PM2.5", color: "var(--series-1)", marker: "circle",
                  points: ref.last_24h.map((p) => ({ x: wallMs(p.t_utc), y: p.value })) }]}
              />
            </div>
          </div>
          <aside>
            <h3>About this monitor</h3>
            <dl className="facts" style={{ marginTop: ".75rem" }}>
              <dt>Station</dt><dd>{ref.name}</dd>
              <dt>Operator</dt><dd>{ref.provider}</dd>
              <dt>Data path</dt><dd>AirNow, then OpenAQ, then the OpenAQ archive on AWS</dd>
              <dt>Scale</dt><dd>US EPA AQI (2024). Chosen because this monitor reports on it; see <Link href="/sources#aqi">why</Link>.</dd>
            </dl>
            {ov.ok && ov.data.network && (
              <>
                <h3 style={{ marginTop: "1.75rem" }}>Low-cost network</h3>
                <p style={{ fontSize: "var(--step--1)" }}>
                  {ov.data.network.stations} sensors held. {ov.data.network.live} reporting in the last 3 hours. Newest
                  reading: {localDate(ov.data.network.newest)}. Low-cost optical sensors are uncorrected and read
                  differently from the reference monitor, so QalaAir never averages the two together.
                </p>
              </>
            )}
          </aside>
        </section>
      )}

      {daily?.ok && daily.data.points.length > 0 && (
        <section className="section" aria-labelledby="year">
          <div className="section__head">
            <h2 id="year">Daily mean PM2.5, final year of the record</h2>
            <p className="section__note">
              Each point is the mean of the valid hours that day. Breaks are days with no data. The dashed line is
              the WHO 2021 24-hour guideline ({who24} µg/m³), shown for reference, not as a category.
            </p>
          </div>
          <TimeChart
            ariaLabel="Daily mean PM2.5 at the reference monitor over the last year of data"
            unit="µg/m³"
            maxGapMs={1.5 * 86400000}
            refs={[{ y: who24, label: `WHO 24-h guideline ${who24}` }]}
            lines={[{ id: "d", label: "Daily mean, measured", color: "var(--series-1)", marker: "circle", width: 1.5,
              points: daily.data.points.map((p) => ({ x: naiveMs(p.t), y: p.value })) }]}
          />
          <WinterNote points={daily.data.points} who={who24} />
        </section>
      )}

      {evalr.ok && <SkillSummary r={evalr.data} />}

      <section className="section" aria-labelledby="src">
        <div className="section__head">
          <h2 id="src">Sources behind this page</h2>
          <Link href="/sources">Full source register</Link>
        </div>
        {sources.ok ? (
          <div className="table-wrap" tabIndex={0}>
            <table>
              <thead><tr><th>Source</th><th>Provider</th><th>Status</th><th>Newest record</th></tr></thead>
              <tbody>
                {sources.data.map((s) => (
                  <tr key={s.id}>
                    <td>{s.name}</td><td>{s.provider}</td>
                    <td><FreshnessTag f={s.freshness} /></td>
                    <td>{localDateTime(s.freshness.last_observation_utc)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Unavailable what="The source register" error={sources.error} />}
      </section>
    </>
  );
}

function WinterNote({ points, who }: { points: Series["points"]; who: number }) {
  const valid = points.filter((p) => p.value != null);
  const over = valid.filter((p) => (p.value as number) > who).length;
  return (
    <p style={{ fontSize: "var(--step--1)", color: "var(--ink-2)", marginTop: ".75rem" }}>
      {int(valid.length)} days with data in this window; {int(over)} of them ({pct(over / Math.max(valid.length, 1))})
      above the WHO 24-hour guideline.
    </p>
  );
}

function SkillSummary({ r }: { r: EvalReport }) {
  const rows = ["1", "2", "3"].map((h) => {
    const p = r.models.persistence.by_horizon[h].all as Metric;
    const chosen = r.chosen_on_validation[h];
    return { h, p, chosen, b: r.models[chosen].by_horizon[h].all as Metric };
  });
  return (
    <section className="section" aria-labelledby="skill">
      <div className="section__head">
        <h2 id="skill">Forecast skill, tested on data the models never saw</h2>
        <Link href="/forecast">Method and full results</Link>
      </div>
      <p>
        Daily mean PM2.5 at the reference monitor, {r.data.date_ranges.test[0]} to {r.data.date_ranges.test[1]}.
        Persistence (&ldquo;tomorrow equals today&rdquo;) is the bar to beat. Each lead uses the model with the
        lowest error on the validation year; test scores played no part in the choice.
      </p>
      <div className="table-wrap" tabIndex={0}>
        <table>
          <thead>
            <tr><th>Horizon</th><th className="num">Persistence MAE</th><th>Model chosen on validation</th><th className="num">Its MAE</th><th className="num">Skill</th><th className="num">80% interval hit rate</th></tr>
          </thead>
          <tbody>
            {rows.map(({ h, p, chosen, b }) => (
              <tr key={h}>
                <td>{h} day{h === "1" ? "" : "s"} ahead</td>
                <td className="num">{num(p.mae)}</td>
                <td>{MODEL_LABEL[chosen]}</td>
                <td className="num">{num(b.mae)}</td>
                <td className="num">{pct(b.skill_vs_persistence)}</td>
                <td className="num">{pct(b.coverage)}</td>
              </tr>
            ))}
          </tbody>
          <caption>MAE in µg/m³. Skill = 1 - model MAE ÷ persistence MAE. About {rows[0].b.n} days per horizon.</caption>
        </table>
      </div>
    </section>
  );
}
