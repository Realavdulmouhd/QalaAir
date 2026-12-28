import "server-only";
import { connection } from "next/server";

/* Server-side access to the QalaAir API. The browser never talks to upstream data providers and
   never sees credentials: pages render on the server and ship HTML plus the data they display. */

const BASE = process.env.QALAAIR_API_URL ?? "http://127.0.0.1:8000";

export type ApiError = { kind: "timeout" | "unreachable" } | { kind: "status"; status: number };
export type Result<T> = { ok: true; data: T } | { ok: false; error: ApiError };

export async function api<T>(path: string, timeoutMs = 8000): Promise<Result<T>> {
  await connection(); // render at request time: this data changes and must show its real age
  try {
    const res = await fetch(`${BASE}/api/v1${path}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { accept: "application/json" },
    });
    if (!res.ok) return { ok: false, error: { kind: "status", status: res.status } };
    return { ok: true, data: (await res.json()) as T };
  } catch (e) {
    return { ok: false, error: { kind: e instanceof Error && e.name === "TimeoutError" ? "timeout" : "unreachable" } };
  }
}

// Response shapes, mirroring backend/src/qalaair/api/app.py.

export type Freshness = {
  status: "live" | "delayed" | "stale" | "no_data";
  last_observation_utc: string | null;
  age_hours: number | null;
};

export type StationProps = {
  id: number;
  source: string;
  source_station_id: string;
  name: string;
  provider: string;
  sensor_class: "reference" | "low_cost" | "weather";
  provider_verified: boolean;
  elevation_m: number | null;
  observations: number;
  first_observation_utc: string | null;
  last_value: number | null;
  freshness: Freshness;
};

export type StationCollection = {
  type: "FeatureCollection";
  features: { type: "Feature"; geometry: { type: "Point"; coordinates: [number, number] }; properties: StationProps }[];
};

export type Overview = {
  reference: null | {
    station_id: number;
    name: string;
    provider: string;
    freshness: Freshness;
    nowcast_pm25: number | null;
    aqi: { index: number; category: string; label: string; concentration: number } | null;
    aqi_scale: string;
    is_current: boolean;
    last_48h: { t_utc: string; value: number }[];
  };
  network: { stations: number; live: number; within_48h: number; newest: string | null } | null;
  guidelines: { who_2021: Record<string, { "24h": number; annual: number }> };
};

export type Metric = {
  n: number;
  mae?: number;
  rmse?: number;
  bias?: number;
  r2?: number | null;
  obs_mean?: number;
  gain_vs_persistence?: number;
  coverage?: number;
  mean_width?: number;
};

export type EvalReport = {
  station: string;
  target: string;
  interval_level: number;
  generated_at: string;
  data: {
    hourly_rows: number;
    first_hour_utc: string;
    last_hour_utc: string;
    days_total: number;
    days_with_valid_mean: number;
    rows: Record<string, number>;
    date_ranges: Record<string, [string, string]>;
  };
  lightgbm_gain_importance?: Record<string, number>;
  chosen_on_validation: Record<string, string>;
  models: Record<string, { by_horizon: Record<string, Record<string, Metric | number>> }>;
};

export type Backtest = {
  model: string;
  horizon_days: number;
  note: string;
  points: { issued_for: string; target_day: string; forecast: number; lower: number; upper: number; observed: number | null }[];
};

export type Series = {
  station_id: number;
  resolution: "hour" | "day";
  start_utc: string;
  end_utc: string;
  note: string;
  points: { t: string; value: number | null; n_valid: number; n_suspect: number; n_invalid: number }[];
};

export type Association = {
  season: string;
  variable: string;
  label: string;
  n: number;
  rho: number | null;
  ci90: [number, number] | null;
  note?: string;
};

export type AnomalyResponse = {
  summary: { kind: string; method: string; n: number }[];
  items: { kind: string; method: string; measured_at: string; score: number; detail: Record<string, unknown>; station_id: number; name: string; sensor_class: string }[];
};

export type Quality = {
  stations: {
    station_id: number;
    name: string;
    sensor_class: string;
    readings: number;
    valid: number;
    suspect: number;
    invalid: number;
    hours_with_data: number;
    first_utc: string;
    last_utc: string;
    hourly_completeness: number;
    freshness: Freshness;
  }[];
  runs: {
    id: number;
    source_id: string;
    status: string;
    started_at: string;
    finished_at: string | null;
    files_seen: number;
    files_failed: number;
    rows_read: number;
    rows_inserted: number;
    rows_duplicate: number;
    rows_revised: number;
    rows_rejected: number;
  }[];
};

export type Source = {
  id: string;
  name: string;
  provider: string;
  url: string;
  license: string;
  attribution: string;
  notes: string | null;
  freshness: Freshness;
};

export type ForecastLatest = {
  status: "issued" | "not_issued" | "unavailable";
  max_input_age_hours: number;
  freshness: Freshness;
  forecasts: {
    issued_for: string;
    target_day: string;
    horizon_days: number;
    forecast: number;
    lower: number;
    upper: number;
    interval_level: number;
    model: string;
    model_version_id: number;
    model_fingerprint: string;
  }[];
};

export type HistoryDaily = {
  station: string;
  min_valid_hours: number;
  days: { day: string; mean: number | null; valid_hours: number }[];
};

export type HourByMonth = {
  station: string;
  min_valid_hours: number;
  cells: { month: number; hour: number; valid_hours: number; median: number | null }[];
};

export type Health = {
  database: string;
  checked_at: string;
  last_ingestion: { source_id: string; status: string; started_at: string; rows_inserted: number; files_failed: number }[];
};

export type Meta = {
  freshness_hours: { live_below: number; delayed_below: number };
  forecast_max_input_age_hours: number;
  reference_station: string;
  who_2021: Record<"pm25" | "pm10", { "24h": number; annual: number }>;
  daily_mean_min_hours: number;
  flags: {
    spike: { mad_z_above: number; window_days: number; min_days: number };
    flatline: { same_value_hours: number };
    impossible: { pm25_above_pm10_by_more_than: number };
    divergence: { mad_z_above: number; min_hours: number; min_stations: number };
  };
};

export type Reading = { value: number | null; measured_at_utc: string; freshness: Freshness } | null;

export type Latest = {
  unit: string;
  stations: {
    station_id: number;
    name: string;
    provider: string;
    sensor_class: "reference" | "low_cost";
    corrected: boolean;
    source: string;
    source_station_id: string;
    coordinates: [number, number];
    pm25: Reading;
    pm10: Reading;
    reports_pm25: boolean;
    reports_pm10: boolean;
  }[];
};

export type Recent = {
  parameter: "pm25" | "pm10";
  unit: string;
  end_utc: string | null;
  hours?: number;
  freshness: Freshness;
  reference: null | { station_id: number; points: { t_utc: string; value: number }[] };
  low_cost_median: { t_utc: string; value: number; n: number }[];
  low_cost_stations: number;
};

export type Timeline = {
  parameter: "pm25" | "pm10";
  unit: string;
  hours_utc: string[];
  freshness: Freshness;
  stations: { station_id: number; sensor_class: string; values: (number | null)[] }[];
};

export type Box = { n: number; min?: number; q1?: number; median?: number; q3?: number; max?: number; mean?: number };

export type WeekdayHour = { cells: { weekday: number; hour: number; valid_hours: number; median: number | null }[]; min_valid_hours: number };
export type Monthly = {
  min_valid_hours: number;
  by_month: ({ month: number } & Box)[];
  by_year_month: ({ year: number; month: number; days_in_record: number } & Box)[];
};

export type Pollution = {
  guideline: { source: string; pm25: number; pm10: number };
  min_valid_hours: number;
  exceedance_by_year: { year: number; days_with_mean: number; days_above: number }[];
  exceedance_by_month: { year: number; month: number; days_with_mean: number; days_above: number }[];
  by_season: ({ season: string } & Box)[];
  pm25_pm10_pairs: {
    station_id: number;
    name: string;
    sensor_class: string;
    days: { day: string; pm25: number; pm10: number; ratio: number | null }[];
    ratio: Box | null;
    pm10_days_above_guideline: number;
  }[];
  reference_reports_pm10: boolean;
};

export type Wind = {
  season: string;
  weather_source: string;
  upper_air: string;
  rose: {
    sectors: number;
    calm_below_ms: number;
    pm25_classes: [number, number | null][];
    counts: number[][];
    calm_hours: number;
    hours: number;
    hours_without_direction: number;
  };
  daily: { day: string; pm25: number; t_mean: number | null; rh_mean: number | null; wind_mean: number | null; heating: boolean }[];
};

export type Flags = {
  thresholds: Meta["flags"];
  summary: { rule: string; sensor_class: string; n: number; stations: number; first_utc: string; last_utc: string }[];
  last_90_days: { day: string; rule: string; n: number }[];
  items: { rule: string; hour: string; value: number | null; score: number | null; detail: Record<string, unknown>; parameter: string; station_id: number; name: string; sensor_class: string }[];
};

export type Missingness = {
  days: string[];
  end_utc: string | null;
  freshness: Freshness;
  stations: { station_id: number; name: string; sensor_class: string; valid_hours: number[] }[];
};

export type Rejected = {
  by_reason: { flag: string; reason: string; parameter: string; n: number }[];
  by_month: { flag: string; reason: string; parameter: string; month: string; n: number }[];
};

export type Coverage = {
  months: { month: string; sensor_class: string; stations: number; station_hours: number; hours_in_month: number; share_of_station_hours: number }[];
};

export type ForecastModel = {
  target: string;
  interval_level: number;
  chosen_on_validation: Record<string, string>;
  trained_at_utc: string;
  data_ends_utc: string;
  splits: Record<"train" | "validation" | "test", [string, string]>;
  test_period: { first_issue_day: string | null; last_issue_day: string | null; last_target_day: string | null };
  versions: { model_version_id: number; name: string; fingerprint: string; train_start: string; train_end: string; created_at_utc: string }[];
  max_input_age_hours: number;
};
