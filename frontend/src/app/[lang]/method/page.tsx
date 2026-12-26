import type { Metadata } from "next";
import { AqiTag, FreshnessTag, PageHead, SectionHead, Unavailable } from "@/components/bits";
import { DataTable } from "@/components/DataTable";
import { getDict, type Locale } from "@/i18n";
import { api, type Source } from "@/lib/api";
import { fmt } from "@/lib/format";
import { Suspense } from "react";
import { RulesPanel } from "@/components/sections/analysis";
import { ctx } from "@/components/sections/common";
import { MethodNav } from "./MethodNav";

export async function generateMetadata({ params }: { params: Promise<{ lang: Locale }> }): Promise<Metadata> {
  return { title: getDict((await params).lang).method.title };
}

const AQI_ROWS = [
  ["good", "0.0 to 9.0", "0 to 50"],
  ["moderate", "9.1 to 35.4", "51 to 100"],
  ["unhealthy_sensitive", "35.5 to 55.4", "101 to 150"],
  ["unhealthy", "55.5 to 125.4", "151 to 200"],
  ["very_unhealthy", "125.5 to 225.4", "201 to 300"],
  ["hazardous", "225.5+", "301 to 500"],
] as const;

export default async function Method({ params }: { params: Promise<{ lang: Locale }> }) {
  const { lang } = await params;
  const t = getDict(lang);
  const f = fmt(lang);
  const m = t.method;
  const s = await api<Source[]>("/sources");
  return (
    <main className="page">
      <PageHead title={m.title} lede={<>{m.lede} {t.ui.tz}</>} />
      <MethodNav lang={lang} t={t} current="sources" />
      <div className="dash__grid">
        <Suspense fallback={null}><RulesPanel c={ctx(lang)} /></Suspense>
      </div>

      <section className="section" aria-labelledby="reg">
        <SectionHead id="reg" title={m.registerTitle} />
        {!s.ok ? <Unavailable what={m.registerTitle} error={s.error} t={t} /> : (
          <DataTable
            rows={s.data}
            rowKey={(x) => x.id}
            columns={[
              { key: "source", label: m.registerCols.source, cell: (x) => <><a href={x.url} rel="noopener noreferrer">{x.name}</a>{x.notes && <span className="cell__note">{x.notes}</span>}</> },
              { key: "provider", label: m.registerCols.provider, cell: (x) => x.provider },
              { key: "licence", label: m.registerCols.licence, cell: (x) => x.license },
              { key: "attribution", label: m.registerCols.attribution, cell: (x) => x.attribution },
              { key: "status", label: m.registerCols.status, cell: (x) => <FreshnessTag lang={lang} f={x.freshness} t={t} /> },
              { key: "newest", label: m.registerCols.newest, cell: (x) => f.dateTime(x.freshness.last_observation_utc) },
            ]}
          />
        )}
      </section>

      <section className="section" aria-labelledby="considered">
        <SectionHead id="considered" title={m.consideredTitle} />
        <DataTable
          rows={m.considered}
          rowKey={(r) => r[0]}
          columns={[
            { key: "source", label: m.consideredCols.source, cell: (r) => r[0] },
            { key: "offers", label: m.consideredCols.offers, cell: (r) => r[1] },
            { key: "why", label: m.consideredCols.why, cell: (r) => r[2] },
          ]}
        />
      </section>

      <section className="section prose" aria-labelledby="aqi">
        <h2 id="aqi">{m.aqiTitle}</h2>
        {m.aqiBody.map((p) => <p key={p.slice(0, 30)}>{p}</p>)}
        <DataTable
          rows={[...AQI_ROWS]}
          rowKey={(r) => r[0]}
          caption={m.aqiCaption}
          columns={[
            { key: "category", label: m.aqiCols.category, cell: (r) => <AqiTag category={r[0]} t={t} /> },
            { key: "pm", label: m.aqiCols.pm, num: true, cell: (r) => r[1] },
            { key: "index", label: m.aqiCols.index, num: true, cell: (r) => r[2] },
          ]}
        />
      </section>

      <section className="section prose" aria-labelledby="reading">
        <h2 id="reading">{m.readingTitle}</h2>
        <p>{m.readingBody}</p>
      </section>

      <section className="section prose" aria-labelledby="limits">
        <h2 id="limits">{m.limitsTitle}</h2>
        {m.limits.map((p) => <p key={p.slice(0, 30)}>{p}</p>)}
      </section>
    </main>
  );
}
