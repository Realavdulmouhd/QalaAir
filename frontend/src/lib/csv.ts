/* CSV for the dashboard's "Download data". Text cells that a spreadsheet would run as a formula
   get a leading apostrophe; numbers are written as numbers. Header lines start with # and name
   the source, licence, units and time zone, so a file is never separated from its context. */

const FORMULA = /^[=+\-@\t\r]/;

export function cell(v: string | number | boolean | null | undefined): string {
  if (v == null) return "";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  if (typeof v === "boolean") return v ? "true" : "false";
  const s = FORMULA.test(v) ? `'${v}` : v;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], columns: string[], rows: (string | number | boolean | null | undefined)[][]): string {
  const lines = [...header.map((h) => `# ${h.replace(/[\r\n]+/g, " ")}`), columns.map(cell).join(",")];
  for (const r of rows) lines.push(r.map(cell).join(","));
  return lines.join("\n") + "\n";
}
