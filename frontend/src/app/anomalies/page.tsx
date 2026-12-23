import type { Metadata } from "next";
import Link from "next/link";
import { PageHead, Unavailable } from "@/components/bits";
import { api, type AnomalyResponse } from "@/lib/api";
import { CLASS_LABEL, int, localDateTime, num } from "@/lib/format";

export const metadata: Metadata = { title: "Anomalies" };

const KINDS = {
  environmental: ["Environmental", "An unusual level that independent sensors within 5 km also saw in the same hour."],
  measurement: ["Measurement", "A pattern that points at the instrument: stuck output, or a drifting ratio to the reference monitor."],
  data_quality: ["Needs review", "Gaps, spikes no neighbour confirmed (a very local source or a fault; the data cannot say which), and outliers from a multivariate screen."],
  model: ["Model", "Days the forecast missed by more than the width of its own interval."],
} as const;

const METHOD: Record<string, string> = {
  robust_z_spike: "Spike vs trailing 72 h (MAD z > 6)",
  stuck_value: "Identical value repeated",
  gap: "Gap of 6 h or more",
  ratio_drift: "Monthly ratio to reference drifted",
  isolation_forest: "Isolation-forest outlier",
  interval_miss_h1: "1-day forecast missed its interval",
};

export default async function Anomalies({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const { kind } = await searchParams;
  const k = kind && kind in KINDS ? kind : undefined;
  const r = await api<AnomalyResponse>(`/anomalies?limit=200${k ? `&kind=${k}` : ""}`);
  return (
    <>
      <PageHead
        title="Anomalies"
        lede="Each flag is sorted into one of four kinds by the evidence behind it. A spike that no other sensor
        confirms or contradicts is left for review, and is called neither pollution nor a fault."
      />
      {!r.ok ? <Unavailable what="Anomaly results" error={r.error} /> : (
        <>
          <section className="section grid grid--2">
            {Object.entries(KINDS).map(([key, [label, text]]) => {
              const n = r.data.summary.filter((s) => s.kind === key).reduce((a, b) => a + b.n, 0);
              return (
                <div key={key}>
                  <h3><Link href={`/anomalies?kind=${key}`}>{label}</Link> <span className="figure" style={{ color: "var(--ink-3)" }}>{int(n)}</span></h3>
                  <p style={{ fontSize: "var(--step--1)", marginTop: ".3rem" }}>{text}</p>
                  <ul style={{ fontSize: "var(--step--1)", paddingLeft: "1.1rem", margin: 0 }}>
                    {r.data.summary.filter((s) => s.kind === key).map((s) => <li key={s.method}>{METHOD[s.method] ?? s.method}: {int(s.n)}</li>)}
                  </ul>
                </div>
              );
            })}
          </section>
          <section className="section">
            <div className="section__head">
              <h2>{k ? KINDS[k as keyof typeof KINDS][0] : "Most recent flags"}</h2>
              {k && <Link href="/anomalies">Show all kinds</Link>}
            </div>
            <div className="table-wrap" tabIndex={0}>
              <table>
                <thead><tr><th>When</th><th>Station</th><th>Kind</th><th>Test</th><th className="num">Score</th><th>Evidence</th></tr></thead>
                <tbody>
                  {r.data.items.map((a, i) => (
                    <tr key={i}>
                      <td>{localDateTime(a.measured_at)}</td>
                      <td><Link href={`/stations/${a.station_id}`}>{a.name}</Link><br /><span style={{ color: "var(--ink-3)" }}>{CLASS_LABEL[a.sensor_class]}</span></td>
                      <td>{KINDS[a.kind as keyof typeof KINDS]?.[0] ?? a.kind}</td>
                      <td>{METHOD[a.method] ?? a.method}</td>
                      <td className="num">{num(a.score, 1)}</td>
                      <td style={{ maxWidth: "26rem" }}>{Object.entries(a.detail).map(([kk, v]) => `${kk.replaceAll("_", " ")}: ${Array.isArray(v) ? v.join(" to ") : String(v)}`).join("; ")}</td>
                    </tr>
                  ))}
                </tbody>
                <caption>Up to 200 most recent. Detection runs on stored history; it is a review aid, not an alert service.</caption>
              </table>
            </div>
          </section>
        </>
      )}
    </>
  );
}
