import type { Metadata } from "next";
import { Notice, PageHead, Unavailable } from "@/components/bits";
import { DataTable } from "@/components/DataTable";
import { C } from "@/components/sections/common";
import type { DotsSpec } from "@/lib/charts";
import { getDict, type Locale } from "@/i18n";
import { api, type Association } from "@/lib/api";
import { fmt } from "@/lib/format";
import { MethodNav } from "../MethodNav";

export async function generateMetadata({ params }: { params: Promise<{ lang: Locale }> }): Promise<Metadata> {
  return { title: getDict((await params).lang).weather.title };
}

type Resp = { method: string; caveat: string; associations: Association[] };

export default async function WeatherPage({ params }: { params: Promise<{ lang: Locale }> }) {
  const { lang } = await params;
  const t = getDict(lang);
  const f = fmt(lang);
  const w = t.weather;
  const r = await api<Resp>("/analysis/weather", 20000);
  return (
    <main className="page">
      <PageHead title={w.title} lede={<>{w.lede} {t.ui.tz}</>} />
      <MethodNav lang={lang} t={t} current="weather" />
      {!r.ok ? <Unavailable what={w.title} error={r.error} t={t} /> : (
        <>
          <Notice kind="info" title={w.assocTitle}><p>{r.data.caveat}</p></Notice>
          <section className="section card">
            <C t={t} spec={dots(r.data.associations, f.tag, w, t.chart.to)} />
            <p className="chart__foot">{r.data.method}</p>
          </section>
          <section className="section">
            <DataTable
              rows={r.data.associations}
              rowKey={(a) => a.season + a.variable}
              caption={w.caption}
              columns={[
                { key: "variable", label: w.cols.variable, cell: (a) => a.label },
                { key: "season", label: w.cols.season, cell: (a) => a.season },
                { key: "days", label: w.cols.days, num: true, cell: (a) => a.n },
                { key: "rho", label: w.cols.rho, num: true, cell: (a) => (a.rho == null ? t.noValue : f.num(a.rho, 2)) },
                { key: "ci", label: w.cols.ci, num: true, cell: (a) => (a.ci90 ? `${f.num(a.ci90[0], 2)} ${t.chart.to} ${f.num(a.ci90[1], 2)}` : a.note ?? t.noValue) },
              ]}
            />
          </section>
        </>
      )}
    </main>
  );
}

function dots(rows: Association[], locale: string, w: ReturnType<typeof getDict>["weather"], to: string): DotsSpec {
  const nf = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return {
    kind: "dots",
    locale,
    ariaLabel: w.aria,
    height: 60 + rows.length * 28,
    xMin: -1,
    xMax: 1,
    xName: "Spearman ρ",
    rows: rows.map((a) => ({ label: `${a.label}, ${a.season}`, value: a.rho, lo: a.ci90?.[0] ?? null, hi: a.ci90?.[1] ?? null, ink: a.rho != null && a.rho < 0 ? "series-fc" : "series-ref" })),
    source: "NOAA NCEI GHCNh, WMO 36870; OpenAQ archive, AirNow station 8876",
    legend: [
      { label: w.negative, ink: "series-fc", key: "dot" },
      { label: w.positive, ink: "series-ref", key: "dot" },
      { label: w.ciKey, ink: "muted", key: "line" },
    ],
    table: {
      columns: [w.cols.variable, w.cols.season, w.cols.rho, w.cols.ci],
      numeric: [false, false, true, true],
      rows: rows.map((a) => [a.label, a.season, a.rho == null ? "" : nf.format(a.rho), a.ci90 ? `${nf.format(a.ci90[0])} ${to} ${nf.format(a.ci90[1])}` : a.note ?? ""]),
    },
  };
}
