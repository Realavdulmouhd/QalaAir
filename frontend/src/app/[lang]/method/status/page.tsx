import type { Metadata } from "next";
import { PageHead, SectionHead, Unavailable, errorText } from "@/components/bits";
import { DataTable } from "@/components/DataTable";
import { getDict, type Locale } from "@/i18n";
import { api, type Health, type Quality } from "@/lib/api";
import { fmt } from "@/lib/format";
import { MethodNav } from "../MethodNav";

export async function generateMetadata({ params }: { params: Promise<{ lang: Locale }> }): Promise<Metadata> {
  return { title: getDict((await params).lang).system.title };
}

const RUN_TAG: Record<string, string> = { succeeded: "live", partial: "delayed", failed: "stale", running: "delayed" };

export default async function StatusPage({ params }: { params: Promise<{ lang: Locale }> }) {
  const { lang } = await params;
  const t = getDict(lang);
  const f = fmt(lang);
  const y = t.system;
  const [h, q] = await Promise.all([api<Health>("/health"), api<Quality>("/quality", 15000)]);
  return (
    <main className="page">
      <PageHead title={y.title} lede={<>{y.lede} {t.ui.tz}</>} />
      <MethodNav lang={lang} t={t} current="status" />
      <section className="section" aria-labelledby="svc">
        <SectionHead id="svc" title={y.services} />
        <dl className="summary">
          <div><dt>{y.web}</dt><dd><span className="tag tag--live">{y.serving}</span></dd></div>
          <div><dt>{y.api}</dt><dd>{h.ok ? <span className="tag tag--live">{y.reachable}</span> : <span className="tag tag--stale">{errorText(t, h.error)}</span>}</dd></div>
          <div><dt>{y.database}</dt><dd>{h.ok ? <span className={`tag tag--${h.data.database === "ok" ? "live" : "stale"}`}>{h.data.database}</span> : y.unknown}</dd></div>
          {h.ok && <div><dt>{y.checked}</dt><dd>{f.dateTime(h.data.checked_at)}</dd></div>}
        </dl>
      </section>
      <section className="section" aria-labelledby="runs">
        <SectionHead id="runs" title={y.runsTitle} />
        {!q.ok ? <Unavailable what={y.runsTitle} error={q.error} t={t} /> : (
          <DataTable
            rows={q.data.runs}
            rowKey={(r) => r.id}
            caption={y.caption}
            columns={[
              { key: "run", label: y.cols.run, num: true, cell: (r) => r.id },
              { key: "source", label: y.cols.source, cell: (r) => <span className="mono">{r.source_id}</span> },
              { key: "status", label: y.cols.status, cell: (r) => <span className={`tag tag--plain tag--${RUN_TAG[r.status] ?? "no_data"}`}>{r.status}</span> },
              { key: "started", label: y.cols.started, cell: (r) => f.dateTime(r.started_at) },
              { key: "files", label: y.cols.files, num: true, cell: (r) => f.int(r.files_seen) },
              { key: "failed", label: y.cols.failed, num: true, cell: (r) => f.int(r.files_failed) },
              { key: "read", label: y.cols.read, num: true, cell: (r) => f.int(r.rows_read) },
              { key: "inserted", label: y.cols.inserted, num: true, cell: (r) => f.int(r.rows_inserted) },
              { key: "duplicates", label: y.cols.duplicates, num: true, cell: (r) => f.int(r.rows_duplicate) },
              { key: "revised", label: y.cols.revised, num: true, cell: (r) => f.int(r.rows_revised) },
              { key: "rejected", label: y.cols.rejected, num: true, cell: (r) => f.int(r.rows_rejected) },
            ]}
          />
        )}
      </section>
    </main>
  );
}
