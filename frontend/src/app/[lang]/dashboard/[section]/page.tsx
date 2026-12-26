import { Download } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SECTIONS, type Section } from "@/lib/sections";
import {
  CoverageLines, ExceedanceBars, FlagDaily, FlagItems, FlagSummary, FreshnessSummary, MissingnessGrid, RatioBox, RejectedTable,
  RulesPanel, SeasonBox, SideBySide, SourcesTable, UpperAirNote, WeatherScatter, WindRose,
} from "@/components/sections/analysis";
import { ctx, type Ctx, type Param } from "@/components/sections/common";
import { BacktestChart, CannotBox, CoverageChart, EvaluationTable, ForecastStatus } from "@/components/sections/forecast";
import { CalendarChart, HourMonthChart, MonthlyBoxChart, StripesChart, WeekdayHourChart, YearOnYearChart } from "@/components/sections/history";
import { LatestSection, MapSection, PERIOD_HOURS, RecentChart, RefSeries, Snapshot, type Period } from "@/components/sections/live";
import { WidgetLoading } from "@/components/Widget";
import { getDict, localePath, type Locale } from "@/i18n";

type Search = { p?: string; period?: string; std?: string; from?: string; to?: string; season?: string };
type View = { param: Param; period: Period; std: "who" | "epa"; from?: string; to?: string };

const PERIODS = ["24h", "72h", "7d", "30d", "1y"] as const;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function readView(sp: Search): View {
  const param: Param = sp.p === "pm10" ? "pm10" : "pm25";
  const std = sp.std === "epa" ? "epa" : "who";
  if (sp.period === "custom" && sp.from && sp.to && DATE.test(sp.from) && DATE.test(sp.to) && sp.from < sp.to) {
    return { param, std, period: "custom", from: sp.from, to: sp.to };
  }
  const period = (PERIODS as readonly string[]).includes(sp.period ?? "") ? (sp.period as Period) : "72h";
  return { param, std, period };
}

const isSection = (s: string): s is Section => (SECTIONS as readonly string[]).includes(s);

export async function generateMetadata({ params }: { params: Promise<{ lang: Locale; section: string }> }): Promise<Metadata> {
  const { lang, section } = await params;
  const t = getDict(lang);
  return { title: isSection(section) ? `${t.ui.dash.sections[section][0]} · ${t.ui.dash.title}` : t.ui.dash.title };
}

export default async function DashboardSection({ params, searchParams }: { params: Promise<{ lang: Locale; section: string }>; searchParams: Promise<Search> }) {
  const { lang, section } = await params;
  if (!isSection(section)) notFound();
  const view = readView(await searchParams);
  const c = ctx(lang);
  const d = c.t.ui.dash;
  const [title, lede] = d.sections[section];
  return (
    <>
      <TopBar c={c} section={section} view={view} />
      <main className="dash__content" id="dash-main">
        <header className="dash__head">
          <span className="label">{d.title}</span>
          <h1>{title}</h1>
          <p className="lede">{lede} {c.t.ui.tz}</p>
        </header>
        <div className="dash__grid">
          <Body c={c} section={section} view={view} />
        </div>
      </main>
    </>
  );
}

function href(lang: Locale, section: Section, v: View, change: Partial<View>) {
  const n = { ...v, ...change };
  const q = new URLSearchParams();
  if (n.param !== "pm25") q.set("p", n.param);
  if (n.period !== "72h") q.set("period", n.period);
  if (n.period === "custom" && n.from && n.to) { q.set("from", n.from); q.set("to", n.to); }
  if (n.std !== "who") q.set("std", n.std);
  const s = q.toString();
  return `${localePath(lang, `/dashboard/${section}`)}${s ? `?${s}` : ""}`;
}

function TopBar({ c, section, view }: { c: Ctx; section: Section; view: View }) {
  const { t, lang } = c;
  const d = t.ui.dash;
  const dl = new URLSearchParams({ p: view.param, period: view.period, std: view.std, lang });
  if (view.from && view.to) { dl.set("from", view.from); dl.set("to", view.to); }
  return (
    <div className="dash__bar" role="region" aria-label={d.title}>
      <div className="group" role="group" aria-label={d.pollutant}>
        <span className="label">{d.pollutant}</span>
        <ul className="segmented">
          {(["pm25", "pm10"] as const).map((p) => (
            <li key={p}><Link href={href(lang, section, view, { param: p })} aria-current={view.param === p ? "true" : undefined}>{p === "pm25" ? "PM2.5" : "PM10"}</Link></li>
          ))}
        </ul>
      </div>
      <div className="group" role="group" aria-label={d.period}>
        <span className="label">{d.period}</span>
        <ul className="segmented">
          {PERIODS.map((p) => (
            <li key={p}><Link href={href(lang, section, view, { period: p, from: undefined, to: undefined })} aria-current={view.period === p ? "true" : undefined}>{d.periods[p]}</Link></li>
          ))}
        </ul>
        <details className="custom-period">
          <summary className={view.period === "custom" ? "btn is-on" : "btn"}>{d.custom}</summary>
          <form method="get" className="download">
            {view.param !== "pm25" ? <input type="hidden" name="p" value={view.param} /> : null}
            {view.std !== "who" ? <input type="hidden" name="std" value={view.std} /> : null}
            <input type="hidden" name="period" value="custom" />
            <label>{d.from}<input type="date" name="from" defaultValue={view.from} required /></label>
            <label>{d.to}<input type="date" name="to" defaultValue={view.to} required /></label>
            <button type="submit" className="btn btn--primary">{d.apply}</button>
            <p className="small muted">{d.customRange}</p>
          </form>
        </details>
      </div>
      <div className="group" role="group" aria-label={d.standard}>
        <span className="label">{d.standard}</span>
        <ul className="segmented">
          {(["who", "epa"] as const).map((s) => (
            <li key={s}><Link href={href(lang, section, view, { std: s })} aria-current={view.std === s ? "true" : undefined}>{d.standards[s]}</Link></li>
          ))}
        </ul>
      </div>
      <a className="btn dash__download" href={`/api/download/${section}?${dl}`} download>
        <Download size={16} aria-hidden />
        {d.download}
      </a>
    </div>
  );
}

function W({ c, title, span = 12, children }: { c: Ctx; title: string; span?: 4 | 6 | 8 | 12; children: React.ReactNode }) {
  return <Suspense fallback={<WidgetLoading t={c.t} title={title} span={span} />}>{children}</Suspense>;
}

function Body({ c, section, view }: { c: Ctx; section: Section; view: View }) {
  const { t } = c;
  const u = t.ui;
  const hours = view.period === "custom" ? 168 : Math.min(PERIOD_HOURS[view.period], 168);
  const shortPeriod = view.period !== "custom" && PERIOD_HOURS[view.period] <= 168;
  switch (section) {
    case "overview":
      return (
        <>
          <div className="span-4"><W c={c} title={u.snapshot.label} span={4}><Snapshot c={c} /></W></div>
          <W c={c} title="PM2.5" span={8}><RecentChart c={c} param={view.param} hours={hours} std={view.std} span={8} /></W>
          <W c={c} title={u.fc.title} span={12}><ForecastStatus c={c} /></W>
          <W c={c} title={u.quality.freshness} span={6}><FreshnessSummary c={c} /></W>
          <W c={c} title={u.anomaly.summary} span={6}><FlagSummary c={c} /></W>
        </>
      );
    case "live":
      return (
        <>
          <W c={c} title={u.dash.refSeries("PM2.5")}><RefSeries c={c} param={view.param} period={view.period} from={view.from} to={view.to} std={view.std} /></W>
          {shortPeriod ? (
            <W c={c} title={u.dash.networkTitle("PM2.5")}><RecentChart c={c} param={view.param} hours={hours} std={view.std} span={12} /></W>
          ) : (
            <p className="span-12 small muted">{u.dash.pastWindow}</p>
          )}
          <W c={c} title={u.sections.latest[0]}><LatestSection c={c} /></W>
        </>
      );
    case "map":
      return <W c={c} title={u.sections.map[0]}><MapSection c={c} timelineHours={hours} param={view.param} tall /></W>;
    case "forecasting":
      return (
        <>
          <W c={c} title={u.fc.title}><ForecastStatus c={c} /></W>
          <W c={c} title={u.fc.backtestTitle}><BacktestChart c={c} lead="all" /></W>
          <W c={c} title={u.fc.evalTitle}><EvaluationTable c={c} /></W>
          <W c={c} title={u.fc.coverageTitle}><CoverageChart c={c} /></W>
          <CannotBox c={c} />
        </>
      );
    case "historical":
      return (
        <>
          <W c={c} title={u.history.calendar}><CalendarChart c={c} /></W>
          <W c={c} title={u.history.weekdayHour}><WeekdayHourChart c={c} /></W>
          <W c={c} title={u.history.monthly} span={6}><MonthlyBoxChart c={c} /></W>
          <W c={c} title={u.history.yoy} span={6}><YearOnYearChart c={c} /></W>
          <W c={c} title={u.history.stripes}><StripesChart c={c} /></W>
          <W c={c} title={u.history.hourMonth}><HourMonthChart c={c} /></W>
        </>
      );
    case "pollution":
      return (
        <>
          <W c={c} title={u.pollution.sideBySide}><SideBySide c={c} /></W>
          <W c={c} title={u.pollution.ratio} span={6}><RatioBox c={c} /></W>
          <W c={c} title={u.pollution.exceed} span={6}><ExceedanceBars c={c} /></W>
          <W c={c} title={u.pollution.bySeason} span={6}><SeasonBox c={c} /></W>
        </>
      );
    case "weather":
      return (
        <>
          <UpperAirNote c={c} />
          <W c={c} title={u.weather.rose} span={4}><WindRose c={c} season="all" span={4} /></W>
          <W c={c} title={u.weather.heating} span={4}><WindRose c={c} season="heating" span={4} /></W>
          <W c={c} title={u.weather.nonHeating} span={4}><WindRose c={c} season="non_heating" span={4} /></W>
          <W c={c} title={u.weather.temp} span={4}><WeatherScatter c={c} x="t_mean" span={4} /></W>
          <W c={c} title={u.weather.wind} span={4}><WeatherScatter c={c} x="wind_mean" span={4} /></W>
          <W c={c} title={u.weather.humidity} span={4}><WeatherScatter c={c} x="rh_mean" span={4} /></W>
        </>
      );
    case "anomalies":
      return (
        <>
          <W c={c} title={u.anomaly.summary} span={6}><FlagSummary c={c} /></W>
          <W c={c} title={u.anomaly.recent} span={6}><FlagDaily c={c} /></W>
          <W c={c} title={u.anomaly.items}><FlagItems c={c} /></W>
        </>
      );
    case "quality":
      return (
        <>
          <W c={c} title={u.quality.missing}><MissingnessGrid c={c} /></W>
          <W c={c} title={u.quality.freshness} span={6}><FreshnessSummary c={c} /></W>
          <W c={c} title={u.quality.rejected} span={6}><RejectedTable c={c} /></W>
          <W c={c} title={u.quality.coverage}><CoverageLines c={c} /></W>
        </>
      );
    case "methodology":
      return (
        <>
          <W c={c} title={u.methodology.freshnessTitle}><RulesPanel c={c} /></W>
          <W c={c} title={u.methodology.sourcesTitle}><SourcesTable c={c} /></W>
          <p className="span-12"><Link href={localePath(c.lang, "/method")}>{u.methodology.full}</Link></p>
        </>
      );
  }
}
