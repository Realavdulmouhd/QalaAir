import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHead } from "@/components/bits";
import { PhotoCredit } from "@/components/PhotoCredit";
import { ctx } from "@/components/sections/common";
import { CalendarChart, HourMonthChart, MonthlyBoxChart, StripesChart, WeekdayHourChart, YearOnYearChart } from "@/components/sections/history";
import { WidgetLoading } from "@/components/Widget";
import { getDict, type Locale } from "@/i18n";

export async function generateMetadata({ params }: { params: Promise<{ lang: Locale }> }): Promise<Metadata> {
  return { title: getDict((await params).lang).history.title };
}

function W({ t, title, span = 12, children }: { t: ReturnType<typeof getDict>; title: string; span?: 6 | 12; children: React.ReactNode }) {
  return <Suspense fallback={<WidgetLoading t={t} title={title} span={span} />}>{children}</Suspense>;
}

export default async function History({ params }: { params: Promise<{ lang: Locale }> }) {
  const { lang } = await params;
  const c = ctx(lang);
  const { t } = c;
  const h = t.ui.history;
  return (
    <main className="page">
      <PageHead title={t.history.title} lede={<>{t.history.lede} {t.ui.tz}</>} />
      <div className="dash__grid">
        <W t={t} title={h.stripes}><StripesChart c={c} /></W>
        <W t={t} title={h.calendar}><CalendarChart c={c} /></W>
        <W t={t} title={h.hourMonth}><HourMonthChart c={c} /></W>
        <W t={t} title={h.weekdayHour}><WeekdayHourChart c={c} /></W>
        <W t={t} title={h.monthly} span={6}><MonthlyBoxChart c={c} /></W>
        <W t={t} title={h.yoy} span={6}><YearOnYearChart c={c} /></W>
      </div>
      <section className="section" aria-labelledby="photo">
        <h2 id="photo">{t.history.photoTitle}</h2>
        <figure className="photo">
          <picture>
            <img
              src="/photos/smog-over-almaty-1600.webp"
              srcSet="/photos/smog-over-almaty-800.webp 800w, /photos/smog-over-almaty-1600.webp 1600w"
              sizes="(max-width: 1280px) 100vw, 1280px"
              width={1600}
              height={1067}
              alt={t.history.photoAlt}
              loading="lazy"
              decoding="async"
            />
          </picture>
          <figcaption><PhotoCredit /></figcaption>
        </figure>
      </section>
    </main>
  );
}
