export const TZ = "Asia/Almaty";
export const MISSING = "n/a";

const dt = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
});
const d = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, day: "numeric", month: "short", year: "numeric" });
const dNoTz = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });

/** UTC instant -> Almaty local date and time, labelled. */
export const localDateTime = (iso: string | null | undefined) => (iso ? `${dt.format(new Date(iso))} Almaty` : MISSING);
export const localDate = (iso: string | null | undefined) => (iso ? d.format(new Date(iso)) : MISSING);
/** A calendar day string (YYYY-MM-DD) that is already local. */
export const calendarDay = (day: string) => dNoTz.format(new Date(`${day}T00:00:00Z`));

export function age(hours: number | null | undefined): string {
  if (hours == null) return "no data";
  if (hours < 0) return "just now";
  if (hours < 1) return `${Math.round(hours * 60)} min old`;
  if (hours < 48) return `${Math.round(hours)} h old`;
  const days = hours / 24;
  if (days < 60) return `${Math.round(days)} days old`;
  return `${(days / 30.44).toFixed(0)} months old`;
}

export const num = (v: number | null | undefined, digits = 1) =>
  v == null || Number.isNaN(v) ? MISSING : v.toLocaleString("en-GB", { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const int = (v: number | null | undefined) => (v == null ? MISSING : Math.round(v).toLocaleString("en-GB"));
export const pct = (v: number | null | undefined, digits = 0) => (v == null ? MISSING : `${(v * 100).toFixed(digits)}%`);

export const AQI_VAR: Record<string, string> = {
  good: "var(--aqi-good)",
  moderate: "var(--aqi-moderate)",
  unhealthy_sensitive: "var(--aqi-usg)",
  unhealthy: "var(--aqi-unhealthy)",
  very_unhealthy: "var(--aqi-very)",
  hazardous: "var(--aqi-hazardous)",
};

export const CLASS_LABEL: Record<string, string> = {
  reference: "Reference monitor",
  low_cost: "Low-cost sensor",
  weather: "Weather station",
};

export const MODEL_LABEL: Record<string, string> = {
  persistence: "Persistence",
  seasonal_naive_7d: "Seasonal naive (7 d)",
  climatology: "Climatology",
  log_ridge: "Ridge regression (log)",
  random_forest: "Random forest",
  lightgbm: "LightGBM",
  lightgbm_no_weather: "LightGBM, no weather",
};

const parts = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
/** Real UTC instant -> Almaty wall-clock time encoded as UTC ms (handles the 2024 UTC+6 -> UTC+5 change). */
export function wallMs(isoUtc: string): number {
  const o = Object.fromEntries(parts.formatToParts(new Date(isoUtc)).map((p) => [p.type, p.value]));
  return Date.UTC(+o.year, +o.month - 1, +o.day, +o.hour, +o.minute);
}
/** Naive local timestamp ("2025-01-15T03:00:00") or day ("2025-01-15") -> wall-clock ms. */
export const naiveMs = (s: string) => Date.parse(s.length === 10 ? `${s}T00:00:00Z` : `${s.slice(0, 19)}Z`);
