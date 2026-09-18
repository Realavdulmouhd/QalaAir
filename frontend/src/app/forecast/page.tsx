import type { Metadata } from "next";
import Link from "next/link";
import { FreshnessTag, PageHead, Unavailable } from "@/components/bits";
import { TimeChart } from "@/components/TimeChart";
import { api, type Backtest, type EvalReport, type Freshness, type Metric } from "@/lib/api";
import { MISSING, MODEL_LABEL, calendarDay, naiveMs, num, pct } from "@/lib/format";

export const metadata: Metadata = { title: "Forecast" };

const MODELS = Object.keys(MODEL_LABEL);
const SEASONS = [["season_DJF", "Dec to Feb"], ["season_MAM", "Mar to May"], ["season_JJA", "Jun to Aug"], ["season_SON", "Sep to Nov"]] as const;

export default async function ForecastPage({ searchParams }: { searchParams: Promise<{ model?: string; h?: string }> }) {
  const sp = await searchParams;
  const h = ["1", "2", "3"].includes(sp.h ?? "") ? sp.h! : "1";
  const [latest, rep] = await Promise.all([
    api<{ status: string; reason?: string; freshness: Freshness }>("/forecast/latest"),
    api<EvalReport>("/forecast/evaluation"),
  ]);
  const chosen = rep.ok ? rep.data.chosen_on_validation[h] : "lightgbm";
  const model = MODELS.includes(sp.model ?? "") ? sp.model! : chosen;
  const bt = await api<Backtest>(`/forecast/backtest?model=${model}&horizon=${h}`);
  const q = (m: string, h2 = h) => (rep.ok ? rep.data.models[m]?.by_horizon[h2] : undefined);
  const lvl = rep.ok ? rep.data.interval_level : 0.8;

  return (
    <>
      <PageHead
        title="Forecast"
        lede="Daily mean PM2.5 at the reference monitor, one to three days ahead, from its own history and observed
        weather. Every model is scored on 16 months of data it never saw, against simple baselines."
      />

      <section className="section" aria-labelledby="now">
        <div className="section__head">
          <h2 id="now">Today&rsquo;s forecast</h2>
          {latest.ok && <FreshnessTag f={latest.data.freshness} />}
        </div>
        {latest.ok && latest.data.status === "unavailable" ? (
          <div className="notice notice--bad">
            <strong>No forecast is issued.</strong>
            <p>{latest.data.reason} A forecast from stale inputs would look precise and be wrong, so none is shown.</p>
          </div>
        ) : latest.ok ? <p>The API reports current inputs but does not issue operational forecasts yet.</p> : <Unavailable what="Forecast status" error={latest.error} />}
      </section>

      <section className="section" aria-labelledby="bt">
        <div className="section__head">
          <h2 id="bt">Hindcast on held-out data</h2>
          <p className="section__note">
            Each forecast below used only data available at the end of its issue day. Shaded: the {pct(lvl)} interval.
          </p>
        </div>
        <div className="controls">
          <span>Model</span>
          <nav className="segmented" aria-label="Model">
            {MODELS.map((m) => (
              <Link key={m} href={`/forecast?model=${m}&h=${h}`} aria-current={m === model ? "true" : undefined}>{MODEL_LABEL[m]}</Link>
            ))}
          </nav>
          <span>Lead</span>
          <nav className="segmented" aria-label="Lead time">
            {["1", "2", "3"].map((x) => (
              <Link key={x} href={`/forecast?model=${model}&h=${x}`} aria-current={x === h ? "true" : undefined}>{x} d</Link>
            ))}
          </nav>
        </div>
        {bt.ok && bt.data.points.length ? (
          <TimeChart
            ariaLabel={`${MODEL_LABEL[model]} ${h}-day hindcast against measured daily PM2.5`}
            unit="µg/m³"
            height={320}
            maxGapMs={1.5 * 86400000}
            bands={[{ id: "pi", label: `${pct(lvl)} interval`, fill: "var(--band-1)",
              points: bt.data.points.map((p) => ({ x: naiveMs(p.target_day), lo: p.lower, hi: p.upper })) }]}
            lines={[
              { id: "obs", label: "Measured daily mean", color: "var(--ink)", marker: "circle", width: 1.5,
                points: bt.data.points.map((p) => ({ x: naiveMs(p.target_day), y: p.observed })) },
              { id: "fc", label: `${MODEL_LABEL[model]} forecast`, color: "var(--series-1)", marker: "square", width: 1.5, dash: "5 3",
                points: bt.data.points.map((p) => ({ x: naiveMs(p.target_day), y: p.forecast })) },
            ]}
          />
        ) : bt.ok ? <p className="chart__empty">No hindcast stored for this model.</p> : <Unavailable what="The hindcast" error={bt.error} />}
        {bt.ok && bt.data.points.length > 0 && (
          <p className="chart__foot">
            {bt.data.points.length} days, {calendarDay(bt.data.points[0].target_day)} to {calendarDay(bt.data.points.at(-1)!.target_day)}.
            Days without a valid measured mean on either the issue or the target day are excluded.
          </p>
        )}
      </section>

      {rep.ok && (
        <>
          <section className="section" aria-labelledby="scores">
            <div className="section__head">
              <h2 id="scores">Scores, {h}-day lead, test period</h2>
              <p className="section__note">
                Test period {rep.data.data.date_ranges.test?.join(" to ")}. MAE and RMSE in µg/m³. Skill = 1 - MAE ÷
                persistence MAE; negative means worse than &ldquo;tomorrow equals today&rdquo;. The chosen model had the
                lowest validation MAE for this lead.
              </p>
            </div>
            <div className="table-wrap" tabIndex={0}>
              <table>
                <thead><tr><th>Model</th><th className="num">Validation MAE</th><th className="num">MAE</th><th className="num">RMSE</th><th className="num">R²</th><th className="num">Bias</th><th className="num">Skill</th><th className="num">Interval hit rate</th><th className="num">Mean width</th></tr></thead>
                <tbody>
                  {MODELS.map((m) => {
                    const a = q(m)?.all as Metric | undefined;
                    const v = q(m)?.validation as Metric | undefined;
                    if (!a) return null;
                    return (
                      <tr key={m} className={m === model ? "is-selected" : undefined} aria-current={m === model ? "true" : undefined}>
                        <td><Link href={`/forecast?model=${m}&h=${h}`}>{MODEL_LABEL[m]}</Link>{m === chosen ? " (chosen)" : ""}</td>
                        <td className="num">{num(v?.mae, 2)}</td><td className="num">{num(a.mae, 2)}</td><td className="num">{num(a.rmse, 2)}</td>
                        <td className="num">{num(a.r2 ?? null, 2)}</td><td className="num">{num(a.bias, 2)}</td>
                        <td className="num">{pct(a.skill_vs_persistence)}</td>
                        <td className="num">{pct(a.coverage)}</td><td className="num">{num(a.mean_width)}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <caption>
                  Target interval hit rate is {pct(lvl)}. Intervals come from split-conformal calibration on the
                  validation year, in log space, so they widen when levels are high. n = {(q("persistence")?.all as Metric)?.n} days.
                </caption>
              </table>
            </div>
          </section>

          <section className="section grid grid--2" aria-label="Breakdowns">
            <div>
              <h3>{MODEL_LABEL[model]} by season ({h}-day lead)</h3>
              <div className="table-wrap" tabIndex={0} style={{ marginTop: ".75rem" }}>
                <table>
                  <thead><tr><th>Season</th><th className="num">Days</th><th className="num">Mean level</th><th className="num">MAE</th><th className="num">Hit rate</th></tr></thead>
                  <tbody>
                    {SEASONS.map(([k, label]) => {
                      const s = q(model)?.[k] as Metric | undefined;
                      return s ? (
                        <tr key={k}><td>{label}</td><td className="num">{s.n}</td><td className="num">{num(s.obs_mean)}</td><td className="num">{num(s.mae, 2)}</td><td className="num">{pct(s.coverage)}</td></tr>
                      ) : null;
                    })}
                  </tbody>
                  <caption>Winter errors are larger in µg/m³ because winter levels are higher.</caption>
                </table>
              </div>
            </div>
            <div>
              <h3>When the past week has gaps</h3>
              <div className="table-wrap" tabIndex={0} style={{ marginTop: ".75rem" }}>
                <table>
                  <thead><tr><th>Input history</th><th className="num">Days</th><th className="num">MAE</th><th className="num">Hit rate</th></tr></thead>
                  <tbody>
                    {[["lags_complete", "All 7 prior days measured"], ["lags_incomplete", "One or more prior days missing"]].map(([k, label]) => {
                      const s = q(model)?.[k] as Metric | undefined;
                      return s?.n ? <tr key={k}><td>{label}</td><td className="num">{s.n}</td><td className="num">{num(s.mae, 2)}</td><td className="num">{pct(s.coverage)}</td></tr> : null;
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          <WeatherValue rep={rep.data} />

          <section className="section prose" aria-labelledby="method">
            <h2 id="method">How these numbers were made</h2>
            <ul>
              <li>Target: mean of valid hourly PM2.5 over an Almaty calendar day, only for days with at least 18 valid hours.</li>
              <li>Chronological split. Train: issue days to {rep.data.data.date_ranges.train?.[1]}. Validation: {rep.data.data.date_ranges.validation?.join(" to ")}. Test: {rep.data.data.date_ranges.test?.join(" to ")}. Nothing is shuffled. Model choice and interval width come from the validation year; test data informed no choice.</li>
              <li>Inputs at issue time: the last seven daily means, 7- and 14-day averages, the evening level, observed weather on the issue day and the day before, and the target day&rsquo;s calendar position. No weather forecast is used yet, so no future weather leaks in.</li>
              <li>Baselines: persistence, same weekday last week, and a day-of-year climatology from the training years.</li>
              <li>MAPE is not reported: summer daily means near zero make percentage errors unstable.</li>
              <li>Training data is thin. Hourly completeness was 37% to 39% in 2021 and 2022, so the training years hold {rep.data.data.rows.train} rows across three lead times.</li>
            </ul>
            <p><Link href="/sources#forecast">Limits of the forecast</Link></p>
          </section>
        </>
      )}
      {!rep.ok && <Unavailable what="The evaluation report" error={rep.error} />}
    </>
  );
}

function WeatherValue({ rep }: { rep: EvalReport }) {
  const a = (m: string, h: string) => rep.models[m]?.by_horizon[h]?.all as Metric | undefined;
  return (
    <section className="section" aria-labelledby="wx">
      <div className="section__head">
        <h2 id="wx">What observed weather adds</h2>
        <p className="section__note">Same LightGBM setup, trained with and without the weather inputs.</p>
      </div>
      <div className="table-wrap" tabIndex={0}>
        <table>
          <thead><tr><th>Lead</th><th className="num">MAE with weather</th><th className="num">MAE without</th><th className="num">Change</th></tr></thead>
          <tbody>
            {["1", "2", "3"].map((h) => {
              const w = a("lightgbm", h)?.mae, n = a("lightgbm_no_weather", h)?.mae;
              return (
                <tr key={h}><td>{h} d</td><td className="num">{num(w, 2)}</td><td className="num">{num(n, 2)}</td>
                  <td className="num">{w != null && n != null ? pct((w - n) / n, 1) : MISSING}</td></tr>
              );
            })}
          </tbody>
          <caption>Negative change means lower error with weather. One test period, so read it as a hint for this monitor only.</caption>
        </table>
      </div>
    </section>
  );
}
