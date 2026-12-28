import type { ReactNode } from "react";

/* A table that turns into stacked label and value rows below 640 px, so no cell is clipped and
   nothing scrolls sideways on a phone. Every cell carries its column label for that layout. */

export type Column<T> = { key: string; label: string; num?: boolean; cell: (row: T) => ReactNode };

export function DataTable<T>({ columns, rows, rowKey, caption, rowClass, rowCurrent, label }: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T, i: number) => string | number;
  caption?: ReactNode;
  rowClass?: (row: T) => string | undefined;
  rowCurrent?: (row: T) => boolean;
  label?: string;
}) {
  return (
    <div className="table-wrap" tabIndex={0}>
      <table className="stack" aria-label={label}>
        <thead>
          <tr>{columns.map((c) => <th key={c.key} scope="col" className={c.num ? "num" : undefined}>{c.label}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={rowKey(r, i)} className={rowClass?.(r)} aria-current={rowCurrent?.(r) ? "true" : undefined}>
              {columns.map((c) => (
                <td key={c.key} data-label={c.label} className={c.num ? "num" : undefined}>
                  <span className="cell">{c.cell(r)}</span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {caption ? <caption>{caption}</caption> : null}
      </table>
    </div>
  );
}
