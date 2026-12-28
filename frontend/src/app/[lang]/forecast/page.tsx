import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageHead } from "@/components/bits";
import { ctx } from "@/components/sections/common";
import { BacktestChart, CannotBox, CoverageChart, EvaluationTable, ForecastStatus, type Lead } from "@/components/sections/forecast";
import { WidgetLoading } from "@/components/Widget";
import { getDict, localePath, type Locale } from "@/i18n";

export async function generateMetadata({ params }: { params: Promise<{ lang: Locale }> }): Promise<Metadata> {
  return { title: getDict((await params).lang).forecast.title };
}

const LEADS: Lead[] = ["1", "2", "3", "all"];

export default async function ForecastPage({ params, searchParams }: { params: Promise<{ lang: Locale }>; searchParams: Promise<{ lead?: string }> }) {
  const { lang } = await params;
  const raw = (await searchParams).lead;
  const lead: Lead = LEADS.includes(raw as Lead) ? (raw as Lead) : "all";
  const c = ctx(lang);
  const { t } = c;
  const u = t.ui.fc;
  const wait = (title: string) => <WidgetLoading t={t} title={title} span={12} />;
  return (
    <main className="page">
      <PageHead eyebrow={t.forecast.title} title={u.title} lede={<>{u.notHourly} {u.methodNote} {t.ui.tz}</>} />
      <div className="dash__grid">
        <Suspense fallback={wait(u.title)}><ForecastStatus c={c} /></Suspense>
        <div className="span-12">
          <nav aria-label={u.tabs}>
            <ul className="segmented" data-testid="lead-tabs">
              {LEADS.map((l) => (
                <li key={l}>
                  <Link href={`${localePath(lang, "/forecast")}${l === "all" ? "" : `?lead=${l}`}`} aria-current={lead === l ? "page" : undefined} scroll={false}>
                    {l === "all" ? u.all : u.leadShort(Number(l))}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <Suspense key={lead} fallback={wait(u.backtestTitle)}><BacktestChart c={c} lead={lead} days={lead === "all" ? 30 : 60} /></Suspense>
        <Suspense fallback={wait(u.evalTitle)}><EvaluationTable c={c} /></Suspense>
        <Suspense fallback={wait(u.coverageTitle)}><CoverageChart c={c} /></Suspense>
        <CannotBox c={c} />
        <p className="span-12"><Link href={localePath(lang, "/method")}>{t.forecast.limitsLink}</Link></p>
      </div>
    </main>
  );
}
