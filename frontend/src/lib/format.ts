import { getDict, type Dict, type Locale } from "@/i18n";

/* Dates and numbers in each language's own conventions: day-month order and decimal commas in
   Russian and Kazakh, a decimal point in English. Every time is Almaty local time (UTC+5); a view
   names the zone once. */

export const TZ = "Asia/Almaty";
export const TAG: Record<Locale, string> = { en: "en-GB", ru: "ru-RU", kk: "kk-KZ" };

export type Fmt = ReturnType<typeof makeFmt>;

const cache = new Map<Locale, Fmt>();

export function fmt(lang: Locale): Fmt {
  let f = cache.get(lang);
  if (!f) {
    f = makeFmt(lang);
    cache.set(lang, f);
  }
  return f;
}

function makeFmt(lang: Locale) {
  const tag = TAG[lang];
  const dateTime = new Intl.DateTimeFormat(tag, {
    timeZone: TZ, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  const date = new Intl.DateTimeFormat(tag, { timeZone: TZ, day: "numeric", month: "short", year: "numeric" });
  const dayUtc = new Intl.DateTimeFormat(tag, { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
  const shortDay = new Intl.DateTimeFormat(tag, { timeZone: "UTC", day: "numeric", month: "short" });
  const hour = new Intl.DateTimeFormat(tag, { timeZone: TZ, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const wall = new Intl.DateTimeFormat(tag, { timeZone: "UTC", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const month = new Intl.DateTimeFormat(tag, { timeZone: "UTC", month: "short" });
  const monthLong = new Intl.DateTimeFormat(tag, { timeZone: "UTC", month: "long" });
  // A missing value is said in words, never shown as a blank, a dash or a zero.
  const missing = getDict(lang).noValue;
  const n = (v: number | null | undefined, digits = 1) =>
    v == null || Number.isNaN(v) ? missing : v.toLocaleString(tag, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return {
    tag,
    /** UTC instant, shown as Almaty date and time. */
    dateTime: (iso: string | null | undefined) => (iso ? dateTime.format(new Date(iso)) : missing),
    date: (iso: string | null | undefined) => (iso ? date.format(new Date(iso)) : missing),
    hour: (iso: string) => hour.format(new Date(iso)),
    /** A calendar day string (YYYY-MM-DD) that is already local. */
    day: (d: string) => dayUtc.format(new Date(`${d}T00:00:00Z`)),
    /** A naive Almaty wall-clock time ("2025-01-15T03:00:00") as stored by the series endpoint. */
    wall: (t: string) => wall.format(new Date(`${t.slice(0, 19)}Z`)),
    shortDay: (d: string) => shortDay.format(new Date(`${d}T00:00:00Z`)),
    month: (m: number) => month.format(new Date(Date.UTC(2001, m - 1, 1))),
    monthLong: (m: number) => monthLong.format(new Date(Date.UTC(2001, m - 1, 1))),
    num: n,
    int: (v: number | null | undefined) => (v == null ? missing : Math.round(v).toLocaleString(tag)),
    pct: (v: number | null | undefined, digits = 0) =>
      v == null ? missing : (v * 100).toLocaleString(tag, { minimumFractionDigits: digits, maximumFractionDigits: digits }) + "%",
  };
}

export function age(hours: number | null | undefined, t: Dict["age"]): string {
  if (hours == null) return t.noData;
  if (hours < 0) return t.justNow;
  if (hours < 1) return t.min(Math.round(hours * 60));
  if (hours < 48) return t.h(Math.round(hours));
  const days = hours / 24;
  if (days < 60) return t.d(Math.round(days));
  if (days < 730) return t.mo(Math.round(days / 30.44));
  return t.y(Math.round(days / 365.25));
}

export const AQI_ORDER = ["good", "moderate", "unhealthy_sensitive", "unhealthy", "very_unhealthy", "hazardous"] as const;
/** US EPA 2024 PM2.5 breakpoints, upper edge of each category, µg/m³ (24-hour mean). */
export const AQI_UPPER = [9.0, 35.4, 55.4, 125.4, 225.4, 325.4];

export function aqiCategory(v: number | null | undefined): (typeof AQI_ORDER)[number] | null {
  if (v == null || v < 0) return null;
  const c = Math.floor(v * 10 + 1e-9) / 10;
  const i = AQI_UPPER.findIndex((hi) => c <= hi);
  return AQI_ORDER[i < 0 ? 5 : i];
}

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
