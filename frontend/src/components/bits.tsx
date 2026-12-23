import type { Freshness } from "@/lib/api";
import { AQI_VAR, age, localDateTime } from "@/lib/format";

const FRESH_LABEL = { live: "Live", delayed: "Delayed", stale: "Stale", no_data: "No data" } as const;

export function FreshnessTag({ f }: { f: Freshness }) {
  return (
    <span className={`tag tag--${f.status}`} title={f.last_observation_utc ? `Last observation ${localDateTime(f.last_observation_utc)}` : undefined}>
      {FRESH_LABEL[f.status]}
      {f.status !== "no_data" && f.status !== "live" ? ` · ${age(f.age_hours)}` : ""}
    </span>
  );
}

export function AqiChip({ category, label }: { category: string; label: string }) {
  return (
    <span className="aqi-chip">
      <span className="aqi-chip__swatch" style={{ background: AQI_VAR[category] }} aria-hidden />{label}
    </span>
  );
}

export function Unavailable({ what, error }: { what: string; error: string }) {
  return (
    <div className="notice notice--bad" role="status">
      <strong>{what} is unavailable right now.</strong>
      <p>
        {error}. Nothing is shown in its place: QalaAir does not fill gaps with estimates. Other sections
        of this page still work.
      </p>
    </div>
  );
}

export function PageHead({ title, lede }: { title: string; lede?: React.ReactNode }) {
  return (
    <header>
      <h1>{title}</h1>
      {lede ? <p className="lede">{lede}</p> : null}
    </header>
  );
}
