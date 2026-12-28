"use client";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

export type Cell = { text: string; sort: number | null };
export type LatestRow = {
  id: number;
  name: string;
  cls: "reference" | "low_cost";
  clsLabel: string;
  pm25: Cell;
  pm10: Cell;
  measured: Cell;
  status: string;
  statusLabel: string;
  age: string;
};
type Key = "name" | "cls" | "pm25" | "pm10" | "measured";

/* The newest reading of every station. Sorting keeps stations without a value at the end, in
   either direction, so a missing value never looks like the smallest one. */
export function LatestTable({ rows, cols, sortBy, caption, lowCost, stationPrefix }: {
  rows: LatestRow[];
  cols: { station: string; cls: string; pm25: string; pm10: string; measured: string; status: string };
  /** Label template with {col} for the column name. */
  sortBy: string;
  caption: string;
  lowCost: string;
  stationPrefix: string;
}) {
  const [key, setKey] = useState<Key>("cls");
  const [asc, setAsc] = useState(true);
  const sorted = useMemo(() => {
    const val = (r: LatestRow): string | number | null =>
      key === "name" ? r.name : key === "cls" ? (r.cls === "reference" ? 0 : 1) : r[key].sort;
    return [...rows].sort((a, b) => {
      const x = val(a), y = val(b);
      if (x == null && y == null) return a.name.localeCompare(b.name);
      if (x == null) return 1;
      if (y == null) return -1;
      const d = typeof x === "string" ? x.localeCompare(y as string) : x - (y as number);
      return (asc ? d : -d) || a.name.localeCompare(b.name);
    });
  }, [rows, key, asc]);
  const head = (k: Key, label: string, num = false) => {
    const on = key === k;
    const Icon = !on ? ArrowUpDown : asc ? ArrowUp : ArrowDown;
    return (
      <th scope="col" className={num ? "num" : undefined} aria-sort={on ? (asc ? "ascending" : "descending") : "none"}>
        <button type="button" className="sort" onClick={() => { if (on) setAsc(!asc); else { setKey(k); setAsc(k === "name" || k === "cls"); } }} aria-label={sortBy.replace("{col}", label)}>
          {label} <Icon size={12} aria-hidden />
        </button>
      </th>
    );
  };
  return (
    <div className="table-wrap chart__table table-wrap--tall" tabIndex={0} role="region" aria-label={caption}>
      <table className="stack" data-testid="latest-table">
        <caption>{caption}</caption>
        <thead>
          <tr>
            {head("name", cols.station)}
            {head("cls", cols.cls)}
            {head("pm25", cols.pm25, true)}
            {head("pm10", cols.pm10, true)}
            {head("measured", cols.measured)}
            <th scope="col">{cols.status}</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={r.id}>
              <td data-label={cols.station}><span className="cell"><Link href={`${stationPrefix}/stations/${r.id}`}>{r.name}</Link></span></td>
              <td data-label={cols.cls}><span className="cell">{r.clsLabel}{r.cls === "low_cost" ? <> <span className="badge badge--lowcost">{lowCost}</span></> : null}</span></td>
              <td data-label={cols.pm25} className="num"><span className={r.pm25.sort == null ? "cell muted" : "cell"}>{r.pm25.text}</span></td>
              <td data-label={cols.pm10} className="num"><span className={r.pm10.sort == null ? "cell muted" : "cell"}>{r.pm10.text}</span></td>
              <td data-label={cols.measured}><span className="cell mono">{r.measured.text}</span></td>
              <td data-label={cols.status}><span className="cell"><span className={`badge badge--${r.status}`}><span className="badge__dot" aria-hidden />{r.statusLabel}{r.age ? `, ${r.age}` : ""}</span></span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
