import type { Metadata } from "next";
import { PageHead, Unavailable } from "@/components/bits";
import { api, type Association } from "@/lib/api";
import { MISSING, num } from "@/lib/format";

export const metadata: Metadata = { title: "Weather and PM2.5" };

type Resp = { method: string; caveat: string; associations: Association[] };

export default async function WeatherPage() {
  const r = await api<Resp>("/analysis/weather", 20000);
  return (
    <>
      <PageHead
        title="Weather and PM2.5"
        lede="Rank correlations between daily mean PM2.5 at the reference monitor and same-day weather at the Almaty
        city weather station (WMO 36870), split by heating season. Read each mark as a direction and a rough
        strength, with its uncertainty."
      />
      {!r.ok ? <Unavailable what="The weather analysis" error={r.error} /> : (
        <>
          <div className="notice notice--info"><strong>Association, not cause.</strong><p>{r.data.caveat}</p></div>
          <section className="section">
            <DotPlot rows={r.data.associations} />
            <p style={{ fontSize: "var(--step--1)", color: "var(--ink-3)" }}>{r.data.method}</p>
          </section>
          <section className="section table-wrap" tabIndex={0}>
            <table>
              <thead><tr><th>Variable</th><th>Season</th><th className="num">Days</th><th className="num no-caps">Spearman ρ</th><th className="num">90% interval</th></tr></thead>
              <tbody>
                {r.data.associations.map((a) => (
                  <tr key={a.season + a.variable}>
                    <td>{a.label}</td><td>{a.season}</td><td className="num">{a.n}</td>
                    <td className="num">{a.rho == null ? MISSING : num(a.rho, 2)}</td>
                    <td className="num">{a.ci90 ? `${num(a.ci90[0], 2)} to ${num(a.ci90[1], 2)}` : a.note ?? MISSING}</td>
                  </tr>
                ))}
              </tbody>
              <caption>Precipitation is not analysed: the station record almost never reports it in this period.</caption>
            </table>
          </section>
        </>
      )}
    </>
  );
}

function DotPlot({ rows }: { rows: Association[] }) {
  const vars = Array.from(new Set(rows.map((r) => r.variable)));
  const seasons = Array.from(new Set(rows.map((r) => r.season)));
  const W = 900, rowH = 44, L = 260, R = 30, top = 28;
  const H = top + vars.length * rowH + 30;
  const sx = (v: number) => L + ((v + 1) / 2) * (W - L - R);
  const colors = ["var(--series-1)", "var(--series-2)"];
  return (
    <figure className="chart" style={{ margin: 0 }}>
      <div className="chart__legend">
        {seasons.map((s, i) => (
          <span key={s}><svg width="14" height="14" aria-hidden>{i === 0
            ? <circle cx="7" cy="7" r="5" fill={colors[0]} />
            : <rect x="2" y="2" width="10" height="10" fill={colors[1]} />}</svg>{s}</span>
        ))}
        <span>Lines: 90% block-bootstrap interval</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Correlation of daily PM2.5 with weather variables by season">
        {[-1, -0.5, 0, 0.5, 1].map((t) => (
          <g key={t}>
            <line x1={sx(t)} x2={sx(t)} y1={top - 6} y2={H - 26} stroke={t === 0 ? "var(--ink-3)" : "var(--rule)"} strokeDasharray={t === 0 ? undefined : "2 3"} />
            <text x={sx(t)} y={H - 8} textAnchor="middle">{t > 0 ? `+${t}` : t}</text>
          </g>
        ))}
        <text x={sx(-1)} y={14}>Negative: less PM2.5 when the variable is higher</text>
        <text x={sx(1)} y={14} textAnchor="end">Positive: more PM2.5</text>
        {vars.map((v, i) => {
          const y = top + i * rowH + rowH / 2;
          const label = rows.find((r) => r.variable === v)?.label ?? v;
          return (
            <g key={v}>
              <text x={L - 14} y={y + 4} textAnchor="end" style={{ fill: "var(--ink-2)", fontSize: 12.5 }}>{label}</text>
              {seasons.map((s, j) => {
                const a = rows.find((r) => r.variable === v && r.season === s);
                if (!a || a.rho == null) return null;
                const yy = y + (j === 0 ? -7 : 7);
                return (
                  <g key={s}>
                    <title>{`${label}, ${s}: ρ = ${a.rho.toFixed(2)}${a.ci90 ? ` (90% ${a.ci90[0].toFixed(2)} to ${a.ci90[1].toFixed(2)})` : ""}, ${a.n} days`}</title>
                    {a.ci90 && <line x1={sx(a.ci90[0])} x2={sx(a.ci90[1])} y1={yy} y2={yy} stroke={colors[j]} strokeWidth={2} />}
                    {j === 0
                      ? <circle cx={sx(a.rho)} cy={yy} r={5} fill={colors[0]} stroke="var(--paper)" strokeWidth={2} />
                      : <rect x={sx(a.rho) - 5} y={yy - 5} width={10} height={10} fill={colors[1]} stroke="var(--paper)" strokeWidth={2} />}
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>
    </figure>
  );
}
