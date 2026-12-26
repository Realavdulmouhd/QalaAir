import "server-only";
import { Chart } from "@/components/Chart";
import { getDict, type Dict, type Locale } from "@/i18n";
import type { ChartSpec } from "@/lib/charts";
import { fmt, type Fmt } from "@/lib/format";

export type Ctx = { lang: Locale; t: Dict; f: Fmt };

export function ctx(lang: Locale): Ctx {
  return { lang, t: getDict(lang), f: fmt(lang) };
}

export function C({ spec, t }: { spec: ChartSpec; t: Dict }) {
  return <Chart spec={spec} tableLabel={t.ui.table} hideLabel={t.ui.chart} />;
}

export const PM_LABEL = { pm25: "PM2.5", pm10: "PM10" } as const;
export type Param = keyof typeof PM_LABEL;

export const SOURCE_LABEL: Record<string, string> = {
  "openaq-archive": "OpenAQ archive (AWS)",
  "openaq-api": "OpenAQ API v3",
  "noaa-ghcnh": "NOAA NCEI GHCNh",
};
export const sourceName = (id: string) => SOURCE_LABEL[id] ?? id;

/** Reference lines for the chosen standard: the WHO 24-hour guideline, or the first two US EPA category edges. */
export function standardLines(c: Ctx, p: Param, std: "who" | "epa"): { y: number; label: string }[] {
  if (std === "who") return [{ y: p === "pm25" ? 15 : 45, label: c.t.ui.dash.whoLine(p === "pm25" ? 15 : 45) }];
  const edges = p === "pm25" ? [[9.1, "moderate"], [35.5, "unhealthy_sensitive"]] : [[55, "moderate"], [155, "unhealthy_sensitive"]];
  return edges.map(([v, k]) => ({ y: v as number, label: c.t.ui.dash.epaLine(c.t.aqi[k as keyof Dict["aqi"]], c.f.num(v as number)) }));
}
