import type { Metadata } from "next";
import { PageHead, Unavailable } from "@/components/bits";
import { api, type Quality } from "@/lib/api";
import { int, localDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "System" };

type Health = { database: string; checked_at: string; last_ingestion: { source_id: string; status: string; started_at: string; rows_inserted: number; files_failed: number }[] };

export default async function StatusPage() {
  const [h, q] = await Promise.all([api<Health>("/health"), api<Quality>("/quality", 15000)]);
  return (
    <>
      <PageHead title="System status" lede="The state of the API, the database and each ingestion run." />
      <section className="section">
        <h2>Services</h2>
        <dl className="facts" style={{ marginTop: ".75rem" }}>
          <dt>Web app</dt><dd><span className="tag tag--live">Serving</span></dd>
          <dt>API</dt><dd>{h.ok ? <span className="tag tag--live">Reachable</span> : <span className="tag tag--stale">{h.error}</span>}</dd>
          <dt>Database</dt><dd>{h.ok ? <span className={`tag tag--${h.data.database === "ok" ? "live" : "stale"}`}>{h.data.database}</span> : "unknown"}</dd>
          {h.ok && <><dt>Checked</dt><dd>{localDateTime(h.data.checked_at)}</dd></>}
        </dl>
      </section>
      <section className="section">
        <h2>Ingestion runs</h2>
        {!q.ok ? <Unavailable what="Run history" error={q.error} /> : (
          <div className="table-wrap" tabIndex={0} style={{ marginTop: "1rem" }}>
            <table>
              <thead><tr><th className="num">Run</th><th>Source</th><th>Status</th><th>Started</th><th className="num">Files</th><th className="num">Failed</th><th className="num">Rows read</th><th className="num">Inserted</th><th className="num">Duplicates</th><th className="num">Revised</th><th className="num">Rejected</th></tr></thead>
              <tbody>
                {q.data.runs.map((r) => (
                  <tr key={r.id}>
                    <td className="num">{r.id}</td><td>{r.source_id}</td>
                    <td><span className={`tag tag--plain ${r.status === "succeeded" ? "tag--live" : r.status === "partial" ? "tag--delayed" : "tag--stale"}`}>{r.status}</span></td>
                    <td>{localDateTime(r.started_at)}</td>
                    <td className="num">{int(r.files_seen)}</td><td className="num">{int(r.files_failed)}</td>
                    <td className="num">{int(r.rows_read)}</td><td className="num">{int(r.rows_inserted)}</td>
                    <td className="num">{int(r.rows_duplicate)}</td><td className="num">{int(r.rows_revised)}</td><td className="num">{int(r.rows_rejected)}</td>
                  </tr>
                ))}
              </tbody>
              <caption>Last 20 runs. A partial run had at least one file that failed after retries; its other files were stored.</caption>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
