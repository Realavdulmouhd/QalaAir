import type { Dict, Locale } from "@/i18n";
import type { ApiError, Freshness } from "@/lib/api";
import { fmt } from "@/lib/format";
import { FreshnessTag, Notice, errorText } from "./bits";

/* Every data widget is in one of five states, and says which in words:
   loading   the request is still out (Suspense fallback, WidgetLoading below);
   ready     the data is complete and newer than the stale threshold;
   partial   some of what the widget shows is missing, and it names what;
   stale     the newest data is older than the stale threshold, and it gives the time;
   error     the API failed, and nothing is drawn in its place. */

export type WidgetState = "loading" | "ready" | "partial" | "stale" | "error";

export function stateOf(f: Freshness | null | undefined, partial = false): Exclude<WidgetState, "loading" | "error"> {
  if (!f || f.status === "no_data") return "partial";
  if (f.status === "stale") return "stale";
  return partial ? "partial" : "ready";
}

type Props = {
  t: Dict;
  lang: Locale;
  title: string;
  id?: string;
  state: Exclude<WidgetState, "loading">;
  freshness?: Freshness | null;
  /** Source, station and unit, shown under the title so they are never more than a glance away. */
  meta?: React.ReactNode;
  /** Required for partial: what is missing. */
  partialNote?: React.ReactNode;
  error?: ApiError;
  foot?: React.ReactNode;
  span?: 4 | 6 | 8 | 12;
  children?: React.ReactNode;
};

export function Widget({ t, lang, title, id, state, freshness, meta, partialNote, error, foot, span, children }: Props) {
  const last = freshness?.last_observation_utc;
  return (
    <section className={`card widget${span ? ` span-${span}` : ""}`} data-state={state} aria-labelledby={id}>
      <div className="widget__head">
        <div>
          <h2 className="widget__title" id={id}>{title}</h2>
          {meta ? <p className="widget__meta">{meta}</p> : null}
        </div>
        {freshness && state !== "error" ? <FreshnessTag f={freshness} t={t} lang={lang} /> : null}
      </div>
      {state === "error" && error ? (
        <Notice kind="error" title={t.ui.state.error} role="status">
          <p>{errorText(t, error)}. {t.ui.state.errorBody}</p>
        </Notice>
      ) : null}
      {state === "stale" ? (
        <Notice kind="stale" title={t.ui.state.stale}>
          <p>{last ? t.ui.state.staleBody(fmt(lang).dateTime(last)) : t.ui.state.noTime}</p>
        </Notice>
      ) : null}
      {state !== "error" && partialNote ? (
        <Notice kind="partial" title={t.ui.state.partial}>
          <p>{partialNote}</p>
        </Notice>
      ) : null}
      {state !== "error" ? <div className="widget__body">{children}</div> : null}
      {foot ? <p className="widget__foot">{foot}</p> : null}
    </section>
  );
}

export function WidgetLoading({ t, title, span }: { t: Dict; title: string; span?: 4 | 6 | 8 | 12 }) {
  return (
    <section className={`card widget${span ? ` span-${span}` : ""}`} data-state="loading" aria-busy="true">
      <div className="widget__head"><h2 className="widget__title">{title}</h2></div>
      <div className="skeleton" role="status">{t.ui.state.loading}</div>
    </section>
  );
}
