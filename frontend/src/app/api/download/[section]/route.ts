import type { NextRequest } from "next/server";
import { api, type Backtest, type Flags, type ForecastModel, type HistoryDaily, type Latest, type Meta, type Missingness, type Pollution, type Recent, type Timeline, type Wind } from "@/lib/api";
import { toCsv } from "@/lib/csv";
import { SECTIONS } from "@/lib/sections";

/* The data behind each dashboard section, as CSV. It reads the same API endpoints as the page,
   so the file holds exactly what the view draws, and nothing is computed here. */

const LICENCE = "Air quality: OpenAQ and its upstream providers, licences per provider (see /method). Weather: NOAA NCEI GHCNh, US Government work.";
const H = 3.6e6;
const PM = { pm25: "PM2.5", pm10: "PM10" } as const;
type Rows = { what: string; columns: string[]; rows: (string | number | boolean | null)[][] };

async function build(section: string, sp: URLSearchParams): Promise<Rows | null> {
  const param = sp.get("p") === "pm10" ? "pm10" : "pm25";
  const hours = ({ "24h": 24, "72h": 72, "7d": 168 } as Record<string, number>)[sp.get("period") ?? ""] ?? 168;
  switch (section) {
    case "overview":
    case "live": {
      if (section === "live") {
        const r = await api<Recent>(`/recent?parameter=${param}&hours=${hours}`);
        if (!r.ok) return null;
        const m = new Map<string, [number | null, number | null, number | null]>();
        for (const x of r.data.reference?.points ?? []) m.set(x.t_utc, [x.value, null, null]);
        for (const x of r.data.low_cost_median) { const v = m.get(x.t_utc) ?? [null, null, null]; v[1] = x.value; v[2] = x.n; m.set(x.t_utc, v); }
        return {
          what: `${PM[param]} hourly, last ${hours} h of record. Low-cost median is uncorrected.`,
          columns: ["hour_utc", "reference_ug_m3", "low_cost_median_ug_m3", "low_cost_sensors"],
          rows: [...m.entries()].sort().map(([k, v]) => [k, ...v]),
        };
      }
      const l = await api<Latest>("/latest");
      if (!l.ok) return null;
      return {
        what: "Newest valid reading per station. Low-cost sensors are uncorrected.",
        columns: ["station_id", "name", "class", "corrected", "pm25_ug_m3", "pm25_measured_utc", "pm25_freshness", "pm10_ug_m3", "pm10_measured_utc", "pm10_freshness", "lon", "lat", "source"],
        rows: l.data.stations.map((s) => [s.station_id, s.name, s.sensor_class, s.corrected, s.pm25?.value ?? null, s.pm25?.measured_at_utc ?? null, s.pm25?.freshness.status ?? "no_data", s.pm10?.value ?? null, s.pm10?.measured_at_utc ?? null, s.pm10?.freshness.status ?? (s.reports_pm10 ? "no_data" : "not_reported"), s.coordinates[0], s.coordinates[1], s.source]),
      };
    }
    case "map": {
      const r = await api<Timeline>(`/network/timeline?hours=${hours}&parameter=${param}`);
      if (!r.ok) return null;
      return {
        what: `${PM[param]} per station per hour, last ${hours} h of record. Empty cells are hours without a valid reading.`,
        columns: ["hour_utc", ...r.data.stations.map((s) => `station_${s.station_id}_${s.sensor_class}`)],
        rows: r.data.hours_utc.map((h, i) => [h, ...r.data.stations.map((s) => s.values[i])]),
      };
    }
    case "forecasting": {
      const md = await api<ForecastModel>("/forecast/model");
      if (!md.ok) return null;
      const rows: Rows["rows"] = [];
      for (const h of ["1", "2", "3"]) {
        const b = await api<Backtest>(`/forecast/backtest?model=${md.data.chosen_on_validation[h]}&horizon=${h}`);
        if (!b.ok) return null;
        for (const p of b.data.points) rows.push([h, b.data.model, p.issued_for, p.target_day, p.forecast, p.lower, p.upper, p.observed]);
      }
      return { what: "Backtest of daily mean PM2.5 at the reference monitor, models chosen on validation. Interval 80%.", columns: ["lead_days", "model", "issued_for_local_day", "target_local_day", "forecast_ug_m3", "lower_80_ug_m3", "upper_80_ug_m3", "observed_ug_m3"], rows };
    }
    case "historical": {
      const r = await api<HistoryDaily>("/history/daily");
      if (!r.ok) return null;
      return { what: "Daily mean PM2.5 at the reference monitor; empty mean = fewer than 18 valid hours.", columns: ["local_day", "mean_ug_m3", "valid_hours"], rows: r.data.days.map((d) => [d.day, d.mean, d.valid_hours]) };
    }
    case "pollution": {
      const r = await api<Pollution>("/analysis/pollution");
      if (!r.ok) return null;
      return { what: "Days above the WHO 2021 24-hour PM2.5 guideline (15 ug/m3) at the reference monitor, by month.", columns: ["year", "month", "days_with_mean", "days_above"], rows: r.data.exceedance_by_month.map((m) => [m.year, m.month, m.days_with_mean, m.days_above]) };
    }
    case "weather": {
      const r = await api<Wind>("/analysis/wind");
      if (!r.ok) return null;
      return { what: `Daily mean PM2.5 at the reference monitor with surface weather. ${r.data.upper_air}`, columns: ["local_day", "pm25_ug_m3", "t_mean_c", "rh_mean_pct", "wind_mean_m_s", "heating_season"], rows: r.data.daily.map((d) => [d.day, d.pm25, d.t_mean, d.rh_mean, d.wind_mean, d.heating]) };
    }
    case "anomalies": {
      const r = await api<Flags>("/flags?limit=500");
      if (!r.ok) return null;
      return { what: "Newest 500 flagged readings. Flags never change data.", columns: ["hour_utc", "station_id", "name", "class", "parameter", "rule", "value_ug_m3", "score"], rows: r.data.items.map((x) => [x.hour, x.station_id, x.name, x.sensor_class, x.parameter, x.rule, x.value, x.score]) };
    }
    case "quality": {
      const r = await api<Missingness>("/quality/missingness?days=30");
      if (!r.ok) return null;
      return { what: "Valid hours per station per local day, last 30 days of record.", columns: ["station_id", "name", "class", ...r.data.days], rows: r.data.stations.map((s) => [s.station_id, s.name, s.sensor_class, ...s.valid_hours]) };
    }
    case "methodology": {
      const r = await api<Meta>("/meta");
      if (!r.ok) return null;
      const flat: [string, string | number][] = [];
      const walk = (o: unknown, k: string) => {
        if (o && typeof o === "object" && !Array.isArray(o)) for (const [kk, v] of Object.entries(o)) walk(v, k ? `${k}.${kk}` : kk);
        else flat.push([k, Array.isArray(o) ? JSON.stringify(o) : (o as string | number)]);
      };
      walk(r.data, "");
      return { what: "Thresholds behind the dashboard.", columns: ["key", "value"], rows: flat };
    }
  }
  return null;
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  const text = { "content-type": "text/plain; charset=utf-8" };
  if (!(SECTIONS as readonly string[]).includes(section)) return new Response("Not found\n", { status: 404, headers: text });
  const data = await build(section, request.nextUrl.searchParams);
  if (!data) return new Response("The API did not answer, so no file was made.\n", { status: 502, headers: text });
  const header = [`QalaAir, ${section}. ${data.what}`, "Source: QalaAir API, the same numbers the page shows.", `Licence: ${LICENCE}`, "Units: ug/m3 unless named. Times: UTC unless the column says local (Asia/Almaty, UTC+5).", `Generated ${new Date(Math.floor(Date.now() / H) * H).toISOString()}`];
  return new Response(toCsv(header, data.columns, data.rows), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="qalaair-${section}.csv"`,
      "cache-control": "no-store",
      "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
    },
  });
}
