import "server-only";
import { connection } from "next/server";

/* Server-side access to the QalaAir API. The browser never talks to upstream data providers and
   never sees credentials: pages render on the server and ship HTML plus the data they display. */

const BASE = process.env.QALAAIR_API_URL ?? "http://127.0.0.1:8000";

export type Result<T> = { ok: true; data: T } | { ok: false; error: string; status?: number };

export async function api<T>(path: string, timeoutMs = 8000): Promise<Result<T>> {
  await connection(); // render at request time: this data changes and must show its real age
  try {
    const res = await fetch(`${BASE}/api/v1${path}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { accept: "application/json" },
    });
    if (!res.ok) return { ok: false, status: res.status, error: `API answered ${res.status}` };
    return { ok: true, data: (await res.json()) as T };
  } catch (e) {
    const msg = e instanceof Error && e.name === "TimeoutError" ? "API timed out" : "API unreachable";
    return { ok: false, error: msg };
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
    last_24h: { t_utc: string; value: number }[];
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
  skill_vs_persistence?: number;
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
