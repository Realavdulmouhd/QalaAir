import type { Metadata } from "next";
import Link from "next/link";
import { FreshnessTag, PageHead, SectionHead, Unavailable } from "@/components/bits";
import { DataTable } from "@/components/DataTable";
import { getDict, localePath, type Locale } from "@/i18n";
import { api, type Quality } from "@/lib/api";
import { fmt } from "@/lib/format";
import { MethodNav } from "../MethodNav";

export async function generateMetadata({ params }: { params: Promise<{ lang: Locale }> }): Promise<Metadata> {
  return { title: getDict((await params).lang).quality.title };
}

export default async function QualityPage({ params }: { params: Promise<{ lang: Locale }> }) {
  const { lang } = await params;
  const t = getDict(lang);
  const f = fmt(lang);
  const k = t.quality;
  const q = await api<Quality>("/quality", 15000);
  return (
    <main className="page">
      <PageHead title={k.title} lede={<>{k.lede} {t.ui.tz}</>} />
      <MethodNav lang={lang} t={t} current="quality" />
      <section className="section" aria-labelledby="by">
        <SectionHead id="by" title={k.byStation} note={k.byStationNote} />
        {!q.ok ? <Unavailable what={k.title} error={q.error} t={t} /> : (
          <DataTable
            rows={q.data.stations}
            rowKey={(s) => s.station_id}
            columns={[
              { key: "station", label: k.cols.station, cell: (s) => <Link href={localePath(lang, `/stations/${s.station_id}`)}>{s.name}</Link> },
              { key: "cls", label: k.cols.cls, cell: (s) => t.classes[s.sensor_class as keyof typeof t.classes] ?? s.sensor_class },
              { key: "readings", label: k.cols.readings, num: true, cell: (s) => f.int(s.readings) },
              { key: "suspect", label: k.cols.suspect, num: true, cell: (s) => f.int(s.suspect) },
              { key: "invalid", label: k.cols.invalid, num: true, cell: (s) => f.int(s.invalid) },
              { key: "completeness", label: k.cols.completeness, num: true, cell: (s) => f.pct(s.hourly_completeness) },
              { key: "span", label: k.cols.span, cell: (s) => `${f.date(s.first_utc)} ${t.chart.to} ${f.date(s.last_utc)}` },
              { key: "status", label: k.cols.status, cell: (s) => <FreshnessTag lang={lang} f={s.freshness} t={t} /> },
            ]}
          />
        )}
      </section>
      <section className="section prose" aria-labelledby="rules">
        <h2 id="rules">{k.rulesTitle}</h2>
        {k.rules.map((p) => <p key={p.slice(0, 30)}>{p}</p>)}
      </section>
    </main>
  );
}
