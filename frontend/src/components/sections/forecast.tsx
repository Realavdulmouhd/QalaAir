import "server-only";
import { Notice } from "@/components/bits";
import { Widget } from "@/components/Widget";
import { api, type Backtest, type EvalReport, type ForecastLatest, type ForecastModel, type Metric } from "@/lib/api";
import type { BarSpec, TimeSpec } from "@/lib/charts";
import { MODEL_LABEL, age, naiveMs } from "@/lib/format";
import { C, type Ctx } from "./common";

const DAY = 864e5;
export type Lead = "1" | "2" | "3" | "all";

const label = (m: string) => MODEL_LABEL[m] ?? m;

/** The backtest is old by construction: it ends where the reference data ends. */
function staleAt(endUtc: string) {
  const iso = endUtc.replace(" ", "T");
  return { status: "stale" as const, last_observation_utc: iso, age_hours: (Date.now() - Date.parse(iso)) / 3.6e6 };
}

/* Whether a forecast is issued now, from what, by which model. */
export async function ForecastStatus({ c, span = 12 }: { c: Ctx; span?: 4 | 6 | 8 | 12 }) {
  const { t, f, lang } = c;
  const u = t.ui.fc;
  const [lt, md] = await Promise.all([api<ForecastLatest>("/forecast/latest"), api<ForecastModel>("/forecast/model")]);
  if (!lt.ok) return <Widget t={t} lang={lang} title={u.title} state="error" error={lt.error} span={span} />;
  const d = lt.data;
  const issued = d.status !== "unavailable" && d.forecasts.length > 0;
  const last = d.freshness.last_observation_utc;
  const versions = md.ok ? md.data.versions : [];
  const chosen = md.ok ? md.data.chosen_on_validation : {};
  return (
    <Widget t={t} lang={lang} title={u.title} state={issued ? "ready" : "stale"} freshness={d.freshness} span={span}
      meta={u.notHourly}>
      {!issued ? (
        <Notice kind="stale" title={u.noIssue} role="status">
          <p>{u.noIssueBody(d.max_input_age_hours, last ? f.dateTime(last) : t.noValue)}</p>
        </Notice>
      ) : (
        <div className="table-wrap" tabIndex={0}>
          <table className="stack">
            <thead><tr><th scope="col">{t.forecast.opCols.target}</th><th scope="col">{t.forecast.opCols.lead}</th><th scope="col" className="num">{t.forecast.opCols.value}</th><th scope="col" className="num">{u.interval}</th><th scope="col">{u.model}</th></tr></thead>
            <tbody>
              {d.forecasts.map((x) => (
                <tr key={x.horizon_days}>
                  <td data-label={t.forecast.opCols.target}>{f.day(x.target_day)}</td>
                  <td data-label={t.forecast.opCols.lead}>{u.lead(x.horizon_days)}</td>
                  <td data-label={t.forecast.opCols.value} className="num">{f.num(x.forecast)}</td>
                  <td data-label={u.interval} className="num">{f.num(x.lower)} – {f.num(x.upper)}</td>
                  <td data-label={u.model}>{label(x.model)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <dl className="facts" data-testid="forecast-facts">
        <div className="fact"><dt className="label">{u.lastInput}</dt><dd className="fact__note"><span className="mono">{last ? f.dateTime(last) : t.noValue}</span>, {age(d.freshness.age_hours, t.age)}</dd></div>
        {(["1", "2", "3"] as const).map((h) => {
          const name = chosen[h];
          const v = versions.find((x) => x.name === name);
          return (
            <div className="fact" key={h}>
              <dt className="label">{u.model}, {u.leadShort(Number(h))}</dt>
              <dd className="fact__note">{name ? label(name) : t.noValue}{v ? <>, {u.version} <span className="mono">{v.fingerprint}</span></> : null}</dd>
            </div>
          );
        })}
        {md.ok ? (
          <>
            <div className="fact"><dt className="label">{u.training}</dt><dd className="fact__note"><span className="mono">{f.day(md.data.splits.train[0])} – {f.day(md.data.splits.train[1])}</span></dd></div>
            <div className="fact"><dt className="label">{u.trained}</dt><dd className="fact__note"><span className="mono">{f.date(md.data.trained_at_utc)}</span></dd></div>
          </>
        ) : null}
      </dl>
    </Widget>
  );
}

/** The last issue day on which all three leads have a scored forecast. */
function commonIssueDay(bts: Backtest[]): string | null {
  const sets = bts.map((b) => new Set(b.points.map((p) => p.issued_for)));
  const days = [...sets[0]].filter((d) => sets.every((s) => s.has(d))).sort();
  return days.at(-1) ?? null;
}

/* Observed daily means turning into forecast days at the issue day, from the backtest: the model
   never saw these days. The page says plainly that this is not a current forecast. */
export async function BacktestChart({ c, lead, span = 12, days = 30 }: { c: Ctx; lead: Lead; span?: 4 | 6 | 8 | 12; days?: number }) {
  const { t, f, lang } = c;
  const u = t.ui.fc;
  const md = await api<ForecastModel>("/forecast/model");
  if (!md.ok) return <Widget t={t} lang={lang} title={u.backtestTitle} state="error" error={md.error} span={span} />;
  const chosen = md.data.chosen_on_validation;
  const leads = lead === "all" ? (["1", "2", "3"] as const) : ([lead] as const);
  const res = await Promise.all((["1", "2", "3"] as const).map((h) => api<Backtest>(`/forecast/backtest?model=${chosen[h]}&horizon=${h}`)));
  const bad = res.find((r) => !r.ok);
  if (bad && !bad.ok) return <Widget t={t} lang={lang} title={u.backtestTitle} state="error" error={bad.error} span={span} />;
  const bts = res.map((r) => (r.ok ? r.data : null)) as Backtest[];
  const issue = commonIssueDay(bts);
  if (!issue) return <Widget t={t} lang={lang} title={u.backtestTitle} state="partial" partialNote={t.forecast.btEmpty} span={span} />;
  const issueMs = naiveMs(issue);
  // Observed daily means up to the issue day come from the 1-day backtest, whose target days are consecutive.
  const observed = new Map<string, number>();
  for (const b of bts) for (const p of b.points) if (p.observed != null) observed.set(p.target_day, p.observed);
  const obsDays = [...observed.keys()].sort().filter((d) => naiveMs(d) <= issueMs && naiveMs(d) > issueMs - days * DAY);
  const inks = { "1": "series-fc", "2": "secondary", "3": "accent" } as const;
  const lines: TimeSpec["lines"] = [
    { id: "obs", label: u.observed, ink: "series-ref", symbol: "circle", points: obsDays.map((d) => [naiveMs(d), observed.get(d)!]) },
  ];
  const fcRows: string[][] = [];
  let band: TimeSpec["band"];
  let firstTarget: string | undefined, lastTarget: string | undefined;
  if (lead === "all") {
    const pts = leads.map((h) => bts[Number(h) - 1].points.find((p) => p.issued_for === issue)!);
    lines.push({ id: "fc", label: u.forecast, ink: "series-fc", dash: true, symbol: "rect",
      points: [[issueMs, observed.get(issue) ?? null], ...pts.map((p) => [naiveMs(p.target_day), p.forecast] as [number, number])] });
    lines.push({ id: "after", label: `${u.observed} (${u.forecast})`, ink: "muted", symbol: "circle", points: pts.map((p) => [naiveMs(p.target_day), p.observed]) });
    band = { label: u.interval, points: pts.map((p) => [naiveMs(p.target_day), p.lower, p.upper]) };
    pts.forEach((p, i) => fcRows.push([f.day(p.target_day), u.leadShort(i + 1), f.num(p.forecast), `${f.num(p.lower)} – ${f.num(p.upper)}`, p.observed == null ? t.noValue : f.num(p.observed)]));
  } else {
    const b = bts[Number(lead) - 1];
    const recent = b.points.filter((p) => naiveMs(p.issued_for) <= issueMs && naiveMs(p.target_day) > issueMs - days * DAY + Number(lead) * DAY);
    const tail = b.points.find((p) => p.issued_for === issue)!;
    const all = [...recent.filter((p) => p.issued_for !== issue), tail];
    lines.push({ id: "fc", label: `${u.forecast}, ${label(chosen[lead])}`, ink: inks[lead], dash: true, symbol: "rect", points: all.map((p) => [naiveMs(p.target_day), p.forecast]) });
    band = { label: u.interval, points: all.map((p) => [naiveMs(p.target_day), p.lower, p.upper]) };
    firstTarget = all[0].target_day;
    lastTarget = all[all.length - 1].target_day;
    all.forEach((p) => fcRows.push([f.day(p.target_day), u.leadShort(Number(lead)), f.num(p.forecast), `${f.num(p.lower)} – ${f.num(p.upper)}`, p.observed == null ? t.noValue : f.num(p.observed)]));
  }
  const spec: TimeSpec = {
    kind: "time",
    step: "day",
    locale: f.tag,
    ariaLabel: u.aria(lead === "all" ? u.all : u.lead(Number(lead))),
    unit: "PM2.5, µg/m³",
    lines,
    band,
    maxGapMs: 1.5 * DAY,
    xMarks: [{ x: issueMs, label: `${u.issue}: ${f.shortDay(issue)}` }],
    yRefs: [{ y: 15, label: t.ui.dash.whoLine(15) }],
    source: `${t.ui.source}: OpenAQ archive, AirNow station 8876. ${u.backtestTitle}.`,
    legend: [
      { label: u.observed, ink: "series-ref", key: "line" },
      { label: u.forecast, ink: lead === "all" ? "series-fc" : inks[lead], key: "dash" },
      { label: u.interval, ink: "band", key: "band" },
    ],
    table: {
      columns: [t.ui.day, t.ui.fc.cols.lead, u.forecast, u.interval, u.observed],
      numeric: [false, false, true, false, true],
      rows: fcRows.reverse(),
    },
  };
  return (
    <Widget t={t} lang={lang} title={lead === "all" ? `${u.backtestTitle}: ${u.all}` : `${u.backtestTitle}: ${u.lead(Number(lead))}`} state="stale"
      freshness={staleAt(md.data.data_ends_utc)}
      span={span} meta={lead === "all" ? u.backtestNote(f.day(issue)) : u.backtestNoteLead(u.lead(Number(lead)), f.day(firstTarget!), f.day(lastTarget!))}>
      <C spec={spec} t={t} />
    </Widget>
  );
}

type ByH = Record<string, Metric | number>;
const metric = (r: EvalReport, model: string, h: string, k = "all") => (r.models[model]?.by_horizon[h] as ByH | undefined)?.[k] as Metric | undefined;

export async function EvaluationTable({ c, span = 12 }: { c: Ctx; span?: 4 | 6 | 8 | 12 }) {
  const { t, f, lang } = c;
  const u = t.ui.fc;
  const [ev, md] = await Promise.all([api<EvalReport>("/forecast/evaluation"), api<ForecastModel>("/forecast/model")]);
  if (!ev.ok) return <Widget t={t} lang={lang} title={u.evalTitle} state="error" error={ev.error} span={span} />;
  const r = ev.data;
  const tp = md.ok ? md.data.test_period : null;
  const [from, to] = r.data.date_ranges.test;
  const models = Object.keys(r.models);
  const order = (h: string) => [r.chosen_on_validation[h], "persistence", "seasonal_naive_7d", ...models.filter((m) => m !== r.chosen_on_validation[h] && m !== "persistence" && m !== "seasonal_naive_7d")];
  const sentences = (["1", "2", "3"] as const).map((h) => {
    const m = r.chosen_on_validation[h];
    const g = metric(r, m, h)?.gain_vs_persistence ?? 0;
    return g > 0 ? u.beats(u.leadShort(Number(h)), label(m), f.pct(g, 1)) : u.noSkill(u.leadShort(Number(h)), label(m));
  });
  return (
    <Widget t={t} lang={lang} title={u.evalTitle} state={md.ok ? "ready" : "partial"} span={span}
      meta={u.evalNote(f.day(tp?.first_issue_day ?? from), f.day(tp?.last_issue_day ?? to), tp?.last_target_day ? f.day(tp.last_target_day) : t.noValue)}
      partialNote={md.ok ? undefined : t.unavailable(u.model)}>
      <ul className="prose" data-testid="skill-sentences">{sentences.map((s) => <li key={s}>{s}</li>)}</ul>
      <div className="table-wrap" tabIndex={0}>
        <table className="stack" data-testid="evaluation">
          <thead>
            <tr>{(["lead", "model", "n", "mae", "rmse", "skill", "coverage"] as const).map((k) => <th key={k} scope="col" className={k === "model" || k === "lead" ? undefined : "num"}>{u.cols[k]}</th>)}</tr>
          </thead>
          <tbody>
            {(["1", "2", "3"] as const).flatMap((h) =>
              order(h).map((m) => {
                const x = metric(r, m, h);
                if (!x) return null;
                const isChosen = m === r.chosen_on_validation[h];
                const base = m === "persistence" || m === "seasonal_naive_7d";
                return (
                  <tr key={`${h}-${m}`} className={isChosen ? "is-chosen" : undefined} data-model={m} data-lead={h}>
                    <td data-label={u.cols.lead}>{u.lead(Number(h))}</td>
                    <td data-label={u.cols.model}>{label(m)}{isChosen ? <span className="chosen">{u.chosen}</span> : base ? <span className="chosen chosen--base">{u.baseline}</span> : null}</td>
                    <td data-label={u.cols.n} className="num">{f.int(x.n)}</td>
                    <td data-label={u.cols.mae} className="num">{f.num(x.mae)}</td>
                    <td data-label={u.cols.rmse} className="num">{f.num(x.rmse)}</td>
                    <td data-label={u.cols.skill} className="num">{m === "persistence" ? "0%" : f.pct(x.gain_vs_persistence, 1)}</td>
                    <td data-label={u.cols.coverage} className="num">{x.coverage == null ? t.noValue : f.pct(x.coverage)}</td>
                  </tr>
                );
              }),
            )}
          </tbody>
        </table>
      </div>
    </Widget>
  );
}

export async function CoverageChart({ c, span = 12 }: { c: Ctx; span?: 4 | 6 | 8 | 12 }) {
  const { t, f, lang } = c;
  const u = t.ui.fc;
  const ev = await api<EvalReport>("/forecast/evaluation");
  if (!ev.ok) return <Widget t={t} lang={lang} title={u.coverageTitle} state="error" error={ev.error} span={span} />;
  const r = ev.data;
  const groups = ["all", "season_DJF", "season_MAM", "season_JJA", "season_SON"] as const;
  const names: Record<string, string> = { all: t.ui.weather.all, ...t.forecast.seasons };
  const series: BarSpec["series"] = (["1", "2", "3"] as const).map((h, i) => ({
    label: `${u.leadShort(Number(h))}, ${label(r.chosen_on_validation[h])}`,
    ink: (["series-fc", "secondary", "accent"] as const)[i],
    values: groups.map((g) => metric(r, r.chosen_on_validation[h], h, g)?.coverage ?? null),
  }));
  const spec: BarSpec = {
    kind: "bar",
    locale: f.tag,
    ariaLabel: u.coverageAria,
    unit: u.cols.coverage,
    categories: groups.map((g) => names[g]),
    series,
    percent: true,
    yMax: 1,
    yRefs: [{ y: 0.8, label: u.stated }],
    legend: series.map((s) => ({ label: s.label, ink: s.ink, key: "square" })),
    table: {
      columns: [t.ui.season, ...series.map((s) => s.label)],
      numeric: [false, true, true, true],
      rows: groups.map((g, i) => [names[g], ...series.map((s) => (s.values[i] == null ? t.noValue : f.pct(s.values[i])))]),
    },
  };
  return (
    <Widget t={t} lang={lang} title={u.coverageTitle} state="ready" span={span} meta={u.coverageNote}>
      <C spec={spec} t={t} />
    </Widget>
  );
}

export function CannotBox({ c }: { c: Ctx }) {
  const u = c.t.ui.fc;
  return (
    <section className="limits span-12" aria-labelledby="cannot">
      <h3 id="cannot">{u.cannotTitle}</h3>
      <ul>{u.cannot.map((x) => <li key={x}>{x}</li>)}</ul>
      <p className="small muted">{u.methodNote}</p>
    </section>
  );
}
