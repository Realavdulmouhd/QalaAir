import type { Metadata } from "next";
import Link from "next/link";
import { PageHead, SectionHead, Unavailable } from "@/components/bits";
import { DataTable } from "@/components/DataTable";
import { getDict, localePath, type Locale } from "@/i18n";
import { api, type AnomalyResponse } from "@/lib/api";
import { fmt } from "@/lib/format";
import { MethodNav } from "../MethodNav";

export async function generateMetadata({ params }: { params: Promise<{ lang: Locale }> }): Promise<Metadata> {
  return { title: getDict((await params).lang).anomalies.title };
}

export default async function Anomalies({ params, searchParams }: {
  params: Promise<{ lang: Locale }>;
  searchParams: Promise<{ kind?: string }>;
}) {
  const { lang } = await params;
  const t = getDict(lang);
  const f = fmt(lang);
  const a = t.anomalies;
  const { kind } = await searchParams;
  const k = kind && kind in a.kinds ? (kind as keyof typeof a.kinds) : undefined;
  const r = await api<AnomalyResponse>(`/anomalies?limit=200${k ? `&kind=${k}` : ""}`);
  const base = localePath(lang, "/method/anomalies");
  const kindName = (x: string) => a.kinds[x as keyof typeof a.kinds]?.[0] ?? x;
  return (
    <main className="page">
      <PageHead title={a.title} lede={<>{a.lede} {t.ui.tz}</>} />
      <MethodNav lang={lang} t={t} current="anomalies" />
      {!r.ok ? <Unavailable what={a.title} error={r.error} t={t} /> : (
        <>
          <section className="section kinds" aria-label={a.title}>
            {Object.entries(a.kinds).map(([key, [label, text]]) => {
              const rows = r.data.summary.filter((s) => s.kind === key);
              return (
                <div key={key} className="kinds__item">
                  <h3><Link href={`${base}?kind=${key}`}>{label}</Link> <span className="figure kinds__n">{f.int(rows.reduce((n, s) => n + s.n, 0))}</span></h3>
                  <p>{text}</p>
                  <ul>{rows.map((s) => <li key={s.method}>{a.methods[s.method] ?? s.method}: <span className="figure">{f.int(s.n)}</span></li>)}</ul>
                </div>
              );
            })}
          </section>
          <section className="section" aria-labelledby="flags">
            <SectionHead id="flags" title={k ? a.kinds[k][0] : a.recent} aside={k ? <Link href={base}>{a.showAll}</Link> : undefined} />
            <DataTable
              rows={r.data.items}
              rowKey={(_, i) => i}
              caption={a.caption}
              columns={[
                { key: "when", label: a.cols.when, cell: (x) => f.dateTime(x.measured_at) },
                { key: "station", label: a.cols.station, cell: (x) => <><Link href={localePath(lang, `/stations/${x.station_id}`)}>{x.name}</Link><span className="cell__note">{t.classes[x.sensor_class as keyof typeof t.classes] ?? x.sensor_class}</span></> },
                { key: "kind", label: a.cols.kind, cell: (x) => kindName(x.kind) },
                { key: "test", label: a.cols.test, cell: (x) => a.methods[x.method] ?? x.method },
                { key: "score", label: a.cols.score, num: true, cell: (x) => f.num(x.score, 1) },
                { key: "evidence", label: a.cols.evidence, cell: (x) => <span className="mono evidence">{Object.entries(x.detail).map(([kk, v]) => `${kk}: ${Array.isArray(v) ? v.join(" / ") : String(v)}`).join("; ")}</span> },
              ]}
            />
          </section>
        </>
      )}
    </main>
  );
}
