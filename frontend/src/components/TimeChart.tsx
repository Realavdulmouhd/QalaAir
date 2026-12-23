"use client";
import { useMemo, useRef, useState } from "react";
import { MISSING } from "@/lib/format";

/* One-axis time chart. Lines break at missing data instead of bridging it, so an absent
   measurement never looks like a measured value. Bands draw interval estimates. */

export type Pt = { x: number; y: number | null };
export type Marker = "circle" | "square" | "diamond";
export type LineSeries = {
  id: string; label: string; color: string; points: Pt[]; marker: Marker; width?: number; dash?: string;
};
export type Band = { id: string; label: string; fill: string; points: { x: number; lo: number; hi: number }[] };

type Props = {
  lines: LineSeries[];
  bands?: Band[];
  refs?: { y: number; label: string }[];
  height?: number;
  unit: string;
  maxGapMs: number;
  dateFmt?: "day" | "hour";
  ariaLabel: string;
};

const W = 900;
const M = { t: 8, r: 16, b: 28, l: 44 };
const DOT_RADIUS = 2;

function niceTicks(max: number, count = 5) {
  if (max <= 0) return [0];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const ticks: number[] = [];
  for (let v = 0; v <= max + 1e-9; v += step) ticks.push(+v.toFixed(6));
  return ticks;
}

/* x values are local wall-clock time encoded as UTC milliseconds (see lib/format wallMs),
   so formatting in UTC prints Almaty local time without a second conversion. */
function fmt(x: number, mode: "day" | "hour") {
  return new Intl.DateTimeFormat("en-GB", mode === "day"
    ? { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }
    : { timeZone: "UTC", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(x));
}

/** Points with a value but no measured neighbour within maxGapMs: a path cannot draw them. */
export function isolatedPoints(pts: Pt[], maxGapMs: number): Pt[] {
  const measured = pts.filter((p) => p.y != null);
  return measured.filter((p, i) => {
    const before = measured[i - 1], after = measured[i + 1];
    return (!before || p.x - before.x > maxGapMs) && (!after || after.x - p.x > maxGapMs);
  });
}

function MarkerShape({ kind, cx, cy, r, fill, stroke, strokeWidth }: {
  kind: Marker; cx: number; cy: number; r: number; fill: string; stroke?: string; strokeWidth?: number;
}) {
  if (kind === "square") return <rect x={cx - r} y={cy - r} width={2 * r} height={2 * r} fill={fill} stroke={stroke} strokeWidth={strokeWidth} />;
  if (kind === "diamond") {
    const d = r * 1.3;
    return <path d={`M${cx},${cy - d}L${cx + d},${cy}L${cx},${cy + d}L${cx - d},${cy}Z`} fill={fill} stroke={stroke} strokeWidth={strokeWidth} />;
  }
  return <circle cx={cx} cy={cy} r={r} fill={fill} stroke={stroke} strokeWidth={strokeWidth} />;
}

export function TimeChart({ lines, bands = [], refs = [], height = 300, unit, maxGapMs, dateFmt = "day", ariaLabel }: Props) {
  const ref = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<{ x: number; px: number } | null>(null);

  const { xs, x0, x1, ymax, step } = useMemo(() => {
    const all = [...lines.flatMap((l) => l.points.map((p) => p.x)), ...bands.flatMap((b) => b.points.map((p) => p.x))];
    const ys = [
      ...lines.flatMap((l) => l.points.map((p) => p.y ?? 0)),
      ...bands.flatMap((b) => b.points.map((p) => p.hi)),
      ...refs.map((r) => r.y),
    ];
    const uniq = Array.from(new Set(all)).sort((a, b) => a - b);
    const diffs = uniq.slice(1).map((x, i) => x - uniq[i]).filter((d) => d > 0);
    return {
      xs: uniq, x0: Math.min(...all), x1: Math.max(...all), ymax: Math.max(10, ...ys) * 1.05,
      step: diffs.length ? Math.min(...diffs) : maxGapMs / 1.5,
    };
  }, [lines, bands, refs, maxGapMs]);

  if (!xs.length) return <div className="chart__empty">No observations in this period.</div>;

  const ticks = niceTicks(ymax);
  const top = ticks[ticks.length - 1] >= ymax ? ticks[ticks.length - 1] : ymax;
  const sx = (x: number) => M.l + ((x - x0) / Math.max(1, x1 - x0)) * (W - M.l - M.r);
  const sy = (y: number) => M.t + (1 - y / top) * (height - M.t - M.b);
  // One time step in chart units. At least 5 units, about 2 px on a phone, so a one-day band stays visible.
  const stepPx = Math.max(5, (step / Math.max(1, x1 - x0)) * (W - M.l - M.r));

  const path = (pts: Pt[]) => {
    let d = "";
    let prev: Pt | null = null;
    for (const p of pts) {
      if (p.y == null) { prev = null; continue; }
      const jump = !prev || p.x - prev.x > maxGapMs;
      d += `${jump ? "M" : "L"}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`;
      prev = p;
    }
    return d;
  };
  const bandRuns = (pts: Band["points"]) => {
    // split into contiguous runs so a band never spans a gap
    const runs: Band["points"][] = [];
    let cur: Band["points"] = [];
    pts.forEach((p, i) => {
      if (i && p.x - pts[i - 1].x > maxGapMs) { runs.push(cur); cur = []; }
      cur.push(p);
    });
    runs.push(cur);
    return runs.filter((r) => r.length);
  };
  const runPath = (r: Band["points"]) =>
    "M" + r.map((p) => `${sx(p.x).toFixed(1)},${sy(p.hi).toFixed(1)}`).join("L") +
    "L" + [...r].reverse().map((p) => `${sx(p.x).toFixed(1)},${sy(p.lo).toFixed(1)}`).join("L") + "Z";

  const xTicks = (() => {
    const n = 6;
    const tickUnit = dateFmt === "hour" ? 3600000 : 86400000;
    return Array.from({ length: n }, (_, i) => Math.round((x0 + ((x1 - x0) * i) / (n - 1)) / tickUnit) * tickUnit);
  })();

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = ref.current;
    if (!svg) return;
    const r = svg.getBoundingClientRect();
    const vx = ((e.clientX - r.left) / r.width) * W;
    const target = x0 + ((vx - M.l) / (W - M.l - M.r)) * (x1 - x0);
    let nearest = xs[0];
    for (const x of xs) if (Math.abs(x - target) < Math.abs(nearest - target)) nearest = x;
    setHover({ x: nearest, px: (sx(nearest) / W) * r.width });
  };

  const lineIdx = new Map(lines.map((l) => [l.id, new Map(l.points.map((p) => [p.x, p.y]))]));
  const bandIdx = new Map(bands.map((b) => [b.id, new Map(b.points.map((p) => [p.x, p]))]));
  const valueAt = (s: LineSeries, x: number) => lineIdx.get(s.id)?.get(x);
  const bandAt = (b: Band, x: number) => bandIdx.get(b.id)?.get(x);

  return (
    <div className="chart">
      <div className="chart__legend" aria-hidden>
        {lines.map((l) => (
          <span key={l.id}>
            <svg width="28" height="12">
              <line x1="1" x2="27" y1="6" y2="6" stroke={l.color} strokeWidth={l.width ?? 2} strokeDasharray={l.dash} />
              <MarkerShape kind={l.marker} cx={14} cy={6} r={3.5} fill={l.color} stroke="var(--paper)" strokeWidth={1.5} />
            </svg>
            {l.label}
          </span>
        ))}
        {bands.map((b) => (
          <span key={b.id}><svg width="28" height="12"><rect x="1" y="1" width="26" height="10" fill={b.fill} /></svg>{b.label}</span>
        ))}
        {refs.map((r) => (
          <span key={r.label}><svg width="28" height="12"><line className="ref-key" x1="1" x2="27" y1="6" y2="6" stroke="var(--ink-3)" strokeDasharray="4 3" /></svg>{r.label}</span>
        ))}
      </div>
      <p className="chart__unit">{unit}</p>
      <svg ref={ref} viewBox={`0 0 ${W} ${height}`} role="img" aria-label={ariaLabel}
        onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        <g className="grid">
          {ticks.map((t) => <line key={t} x1={M.l} x2={W - M.r} y1={sy(t)} y2={sy(t)} />)}
        </g>
        <g className="axis">
          {ticks.map((t) => <text key={t} x={M.l - 8} y={sy(t) + 4} textAnchor="end">{t}</text>)}
          <line x1={M.l} x2={W - M.r} y1={sy(0)} y2={sy(0)} />
          {xTicks.map((x, i) => (
            <text key={i} x={sx(x)} y={height - 8} textAnchor={i === 0 ? "start" : i === xTicks.length - 1 ? "end" : "middle"}>
              {fmt(x, dateFmt)}
            </text>
          ))}
        </g>
        {bands.map((b) => (
          <g key={b.id} data-band={b.id}>
            {bandRuns(b.points).map((r) => r.length === 1
              ? <rect key={r[0].x} className="chart__band-day" x={sx(r[0].x) - stepPx / 2} width={stepPx}
                  y={sy(r[0].hi)} height={Math.max(1, sy(r[0].lo) - sy(r[0].hi))} fill={b.fill} />
              : <path key={r[0].x} d={runPath(r)} fill={b.fill} stroke="none" />)}
          </g>
        ))}
        {refs.map((r) => (
          <line key={r.label} className="ref-line" x1={M.l} x2={W - M.r} y1={sy(r.y)} y2={sy(r.y)} />
        ))}
        {lines.map((l) => (
          <g key={l.id} data-series={l.id}>
            <path d={path(l.points)} fill="none" stroke={l.color} strokeWidth={l.width ?? 2}
              strokeDasharray={l.dash} strokeLinejoin="round" strokeLinecap="round" />
            {isolatedPoints(l.points, maxGapMs).map((p) => (
              <circle key={p.x} className="chart__dot" cx={sx(p.x)} cy={sy(p.y as number)} r={DOT_RADIUS} fill={l.color} />
            ))}
          </g>
        ))}
        {hover && (
          <g>
            <line x1={sx(hover.x)} x2={sx(hover.x)} y1={M.t} y2={height - M.b} stroke="var(--ink-3)" strokeWidth={1} />
            {lines.map((l) => {
              const v = valueAt(l, hover.x);
              return v == null ? null
                : <MarkerShape key={l.id} kind={l.marker} cx={sx(hover.x)} cy={sy(v)} r={4.5} fill={l.color} stroke="var(--paper)" strokeWidth={2} />;
            })}
          </g>
        )}
      </svg>
      {hover && (
        <div className="tooltip" style={{ left: hover.px, top: M.t }}>
          <b>{fmt(hover.x, dateFmt)}</b>
          {lines.map((l) => {
            const v = valueAt(l, hover.x);
            return <div key={l.id}>{l.label}: {v == null ? "no data" : `${v.toFixed(1)} ${unit}`}</div>;
          })}
          {bands.map((b) => {
            const v = bandAt(b, hover.x);
            return v ? <div key={b.id}>{b.label}: {v.lo.toFixed(1)} to {v.hi.toFixed(1)}</div> : null;
          })}
        </div>
      )}
      <details className="chart__table">
        <summary>Table view</summary>
        <div className="table-wrap" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th>{dateFmt === "day" ? "Day" : "Hour"} (Almaty)</th>
                {lines.map((l) => <th key={l.id} className="num">{l.label}, {unit}</th>)}
                {bands.map((b) => <th key={b.id} className="num">{b.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {xs.map((x) => (
                <tr key={x}>
                  <td>{fmt(x, dateFmt)}</td>
                  {lines.map((l) => { const v = valueAt(l, x); return <td key={l.id} className="num">{v == null ? MISSING : v.toFixed(1)}</td>; })}
                  {bands.map((b) => { const v = bandAt(b, x); return <td key={b.id} className="num">{v ? `${v.lo.toFixed(1)} to ${v.hi.toFixed(1)}` : MISSING}</td>; })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
