import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { FreshnessTag, LowCostTag, PageHead, Unavailable } from "@/components/bits";
import { DataTable } from "@/components/DataTable";
import { ctx } from "@/components/sections/common";
import { MapSection } from "@/components/sections/live";
import { WidgetLoading } from "@/components/Widget";
import { getDict, localePath, type Locale } from "@/i18n";
import { api, type StationCollection } from "@/lib/api";

export async function generateMetadata({ params }: { params: Promise<{ lang: Locale }> }): Promise<Metadata> {
  return { title: getDict((await params).lang).map.title };
}

export default async function MapPage({ params }: { params: Promise<{ lang: Locale }> }) {
  const { lang } = await params;
  const c = ctx(lang);
  const { t, f } = c;
  const m = t.map;
  const st = await api<StationCollection>("/stations");
  return (
    <main className="page">
      <PageHead title={m.title} lede={<>{m.lede} {t.ui.tz}</>} />
      <div className="dash__grid">
        <Suspense fallback={<WidgetLoading t={t} title={t.ui.sections.map[0]} span={12} />}>
          <MapSection c={c} timelineHours={72} tall />
        </Suspense>
      </div>
      <section className="section" aria-labelledby="all">
        <h2 id="all">{m.tableTitle}</h2>
        {!st.ok ? <Unavailable what={m.tableTitle} error={st.error} t={t} /> : (
          <DataTable
            rows={st.data.features}
            rowKey={(x) => x.properties.id}
            caption={m.caption}
            columns={[
              { key: "name", label: m.cols.station, cell: ({ properties: p }) => p.sensor_class === "weather" ? p.name : <Link href={localePath(lang, `/stations/${p.id}`)}>{p.name}</Link> },
              { key: "cls", label: m.cols.cls, cell: ({ properties: p }) => <>{t.classes[p.sensor_class]}{p.sensor_class === "low_cost" ? <> <LowCostTag t={t} /></> : null}</> },
              { key: "provider", label: m.cols.provider, cell: ({ properties: p }) => <>{p.provider}{!p.provider_verified && <> <span className="badge badge--neutral">{m.unverified}</span></>}</> },
              { key: "records", label: m.cols.records, num: true, cell: ({ properties: p }) => f.int(p.observations) },
              { key: "from", label: m.cols.from, cell: ({ properties: p }) => f.date(p.first_observation_utc) },
              { key: "to", label: m.cols.to, cell: ({ properties: p }) => f.date(p.freshness.last_observation_utc) },
              { key: "status", label: m.cols.status, cell: ({ properties: p }) => <FreshnessTag lang={lang} f={p.freshness} t={t} /> },
              { key: "coords", label: m.cols.coords, num: true, cell: ({ geometry: g }) => <span className="mono">{g.coordinates[1].toFixed(4)}, {g.coordinates[0].toFixed(4)}</span> },
            ]}
          />
        )}
      </section>
    </main>
  );
}
