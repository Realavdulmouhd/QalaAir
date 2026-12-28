import Link from "next/link";
import { Suspense } from "react";
import { SectionHead } from "@/components/bits";
import { PhotoCredit } from "@/components/PhotoCredit";
import { RejectedTable, CoverageLines, RulesPanel, SourcesTable, WeatherScatter, WindRose } from "@/components/sections/analysis";
import { ctx } from "@/components/sections/common";
import { BacktestChart, ForecastStatus } from "@/components/sections/forecast";
import { CalendarChart, HourMonthChart, StripesChart } from "@/components/sections/history";
import { LatestSection, MapSection, RecentChart, Snapshot } from "@/components/sections/live";
import { WidgetLoading } from "@/components/Widget";
import { localePath, type Locale } from "@/i18n";

export default async function Home({ params }: { params: Promise<{ lang: Locale }> }) {
  const { lang } = await params;
  const c = ctx(lang);
  const { t } = c;
  const u = t.ui;
  const S = u.sections;
  const wait = (title: string, span?: 4 | 6 | 8 | 12) => <WidgetLoading t={t} title={title} span={span} />;
  return (
    <main className="page home">
      <section className="hero" aria-labelledby="headline">
        <picture>
          <source type="image/webp" srcSet="/photos/smog-over-almaty-800.webp 800w, /photos/smog-over-almaty-1600.webp 1600w" sizes="(max-width: 1280px) 100vw, 1280px" />
          <img className="hero__photo" src="/photos/smog-over-almaty-1600.webp" alt={t.history.photoAlt} width={1600} height={1067} fetchPriority="high" />
        </picture>
        <div className="hero__shade" aria-hidden />
        <div className="hero__inner">
          <div>
            <h1 id="headline" className="hero__title">{u.headline}</h1>
            <p className="hero__sub">{u.sub} {t.ui.tz}</p>
            <p className="hero__actions">
              <Link className="btn btn--primary" href={localePath(lang, "/dashboard/overview")}>{u.openDashboard}</Link>{" "}
              <Link className="btn" href={localePath(lang, "/method")}>{u.readMethod}</Link>
            </p>
          </div>
          <Suspense fallback={<div className="snapshot" data-state="loading"><p className="label">{u.snapshot.label}</p><div className="skeleton">{u.state.loading}</div></div>}>
            <Snapshot c={c} />
          </Suspense>
        </div>
        <p className="hero__credit"><PhotoCredit /></p>
      </section>

      <section className="section" id="map" aria-labelledby="h-map">
        <SectionHead id="h-map" eyebrow="01" title={S.map[0]} note={S.map[1]} />
        <div className="dash__grid"><Suspense fallback={wait(S.map[0], 12)}><MapSection c={c} /></Suspense></div>
      </section>

      <section className="section" id="pm" aria-labelledby="h-pm">
        <SectionHead id="h-pm" eyebrow="02" title={S.pm[0]} note={S.recent[1]} />
        <div className="dash__grid">
          <Suspense fallback={wait(S.latest[0], 12)}><LatestSection c={c} /></Suspense>
          <Suspense fallback={wait("PM2.5", 6)}><RecentChart c={c} param="pm25" /></Suspense>
          <Suspense fallback={wait("PM10", 6)}><RecentChart c={c} param="pm10" /></Suspense>
        </div>
      </section>

      <section className="section" id="forecast" aria-labelledby="h-fc">
        <SectionHead id="h-fc" eyebrow="03" title={S.forecast[0]} note={S.forecast[1]}
          aside={<Link href={localePath(lang, "/forecast")}>{t.forecast.title}</Link>} />
        <div className="dash__grid">
          <Suspense fallback={wait(u.fc.title, 12)}><ForecastStatus c={c} /></Suspense>
          <Suspense fallback={wait(u.fc.backtestTitle, 12)}><BacktestChart c={c} lead="all" days={21} /></Suspense>
        </div>
      </section>

      <section className="section" id="history" aria-labelledby="h-hist">
        <SectionHead id="h-hist" eyebrow="04" title={S.history[0]} note={S.history[1]}
          aside={<Link href={localePath(lang, "/history")}>{t.history.title}</Link>} />
        <div className="dash__grid">
          <Suspense fallback={wait(u.history.stripes, 12)}><StripesChart c={c} /></Suspense>
          <Suspense fallback={wait(u.history.calendar, 12)}><CalendarChart c={c} /></Suspense>
          <Suspense fallback={wait(u.history.hourMonth, 12)}><HourMonthChart c={c} /></Suspense>
        </div>
      </section>

      <section className="section" id="weather" aria-labelledby="h-wx">
        <SectionHead id="h-wx" eyebrow="05" title={S.weather[0]} note={S.weather[1]} />
        <div className="dash__grid">
          <Suspense fallback={wait(u.weather.rose, 6)}><WindRose c={c} /></Suspense>
          <Suspense fallback={wait(u.weather.temp, 6)}><WeatherScatter c={c} x="t_mean" /></Suspense>
        </div>
      </section>

      <section className="section" id="quality" aria-labelledby="h-q">
        <SectionHead id="h-q" eyebrow="06" title={S.quality[0]} note={S.quality[1]} />
        <div className="dash__grid">
          <Suspense fallback={wait(u.quality.coverage, 6)}><CoverageLines c={c} span={6} /></Suspense>
          <Suspense fallback={wait(u.quality.rejected, 6)}><RejectedTable c={c} span={6} /></Suspense>
        </div>
      </section>

      <section className="section" id="method" aria-labelledby="h-m">
        <SectionHead id="h-m" eyebrow="07" title={S.method[0]} note={S.method[1]}
          aside={<Link href={localePath(lang, "/method")}>{u.methodology.full}</Link>} />
        <div className="dash__grid">
          <Suspense fallback={wait(u.methodology.freshnessTitle, 12)}><RulesPanel c={c} /></Suspense>
          <Suspense fallback={wait(u.methodology.sourcesTitle, 12)}><SourcesTable c={c} /></Suspense>
        </div>
      </section>
    </main>
  );
}
