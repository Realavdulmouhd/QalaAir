import type { Dict, Locale } from "@/i18n";
import type { ApiError, Freshness } from "@/lib/api";
import { age, fmt } from "@/lib/format";

export function FreshnessTag({ f, t, lang }: { f: Freshness; t: Dict; lang: Locale }) {
  const when = f.last_observation_utc ? fmt(lang).dateTime(f.last_observation_utc) : null;
  return (
    <span className={`badge badge--${f.status}`} title={when ? `${t.lastObservation} ${when}` : undefined} data-freshness={f.status}>
      <span className="badge__dot" aria-hidden />
      {t.fresh[f.status]}
      {f.status !== "no_data" && f.status !== "live" ? `, ${age(f.age_hours, t.age)}` : ""}
    </span>
  );
}

export function LowCostTag({ t }: { t: Dict }) {
  return <span className="badge badge--lowcost">{t.ui.lowCostTag}</span>;
}

/** EPA category colours appear only here, in the legend and in the scale bar, always with the name. */
export function AqiTag({ category, t }: { category: string; t: Dict }) {
  const label = t.aqi[category as keyof Dict["aqi"]] ?? category;
  return (
    <span className="chip-aqi" data-aqi={category}>
      <span className={`chip-aqi__swatch aqi-bg--${category}`} aria-hidden />
      {label}
    </span>
  );
}

type NoticeKind = "stale" | "partial" | "bad" | "error" | "info";

/** One pattern for every state that needs saying: stale data, missing data, errors and caveats. */
export function Notice({ kind, title, children, role }: {
  kind: NoticeKind;
  title: string;
  children?: React.ReactNode;
  role?: "status" | "alert";
}) {
  return (
    <div className={`notice notice--${kind}`} role={role}>
      <p className="notice__title">{title}</p>
      {children ? <div className="notice__body">{children}</div> : null}
    </div>
  );
}

export const errorText = (t: Dict, e: ApiError) =>
  e.kind === "status" ? t.errors.status(e.status) : t.errors[e.kind];

export function Unavailable({ what, error, t }: { what: string; error: ApiError; t: Dict }) {
  return (
    <Notice kind="error" title={t.unavailable(what)} role="status">
      <p>{errorText(t, error)}. {t.unavailableBody}</p>
    </Notice>
  );
}

export function PageHead({ title, lede, eyebrow }: { title: string; lede?: React.ReactNode; eyebrow?: string }) {
  return (
    <header className="page-head">
      {eyebrow ? <span className="label">{eyebrow}</span> : null}
      <h1>{title}</h1>
      {lede ? <p className="lede">{lede}</p> : null}
    </header>
  );
}

export function SectionHead({ id, title, note, aside, eyebrow }: { id?: string; title: string; note?: React.ReactNode; aside?: React.ReactNode; eyebrow?: string }) {
  return (
    <div className="section__head">
      <div>
        {eyebrow ? <span className="label eyebrow">{eyebrow}</span> : null}
        <h2 id={id}>{title}</h2>
      </div>
      {note || aside ? (
        <div className="section__note">
          {note ? <p>{note}</p> : null}
          {aside ? <p className="section__aside">{aside}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
