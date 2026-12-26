"use client";
import "maplibre-gl/dist/maplibre-gl.css";
import { Pause, Play } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/* Station map. Every marker is a real station at the coordinates its source reports. Nothing is
   drawn between stations: with one reference monitor, any surface would be invented. Markers are
   buttons, so the map can be read with a keyboard alone. */

const BASEMAP = { light: "https://tiles.openfreemap.org/styles/positron", dark: "https://tiles.openfreemap.org/styles/dark" };
const AQI_UPPER = [9.0, 35.4, 55.4, 125.4, 225.4, 325.4];
const PM10_UPPER = [54, 154, 254, 354, 424, 604];
const CATS = ["good", "moderate", "unhealthy_sensitive", "unhealthy", "very_unhealthy", "hazardous"] as const;

export type MapReading = { value: number | null; measured_at_utc: string; status: string; age_hours: number | null } | null;
export type MapStation = {
  id: number;
  name: string;
  provider: string;
  sensorClass: "reference" | "low_cost" | "weather";
  source: string;
  lon: number;
  lat: number;
  pm25: MapReading;
  pm10: MapReading;
  reportsPm10: boolean;
};
export type MapTimeline = { parameter: "pm25" | "pm10"; hoursUtc: string[]; values: Record<number, (number | null)[]> };

export type MapText = {
  aria: string;
  layersTitle: string;
  legendTitle: string;
  pollutant: string;
  classes: { reference: string; low_cost: string; weather: string };
  lowCostNote: string;
  categories: Record<(typeof CATS)[number], string>;
  scaleNote: Record<"pm25" | "pm10", string>;
  unit: string;
  basemapMissing: string;
  noSurface: string;
  fresh: Record<string, string>;
  ageShort: { h: string; d: string; mo: string; y: string };
  popup: { measured: string; status: string; source: string; record: string; none: string; noPm10: string; weather: string; atHour: string };
  timeline: { label: string; play: string; pause: string; now: string; nowAfter: string; hour: string };
  stationPrefix: string;
  locale: string;
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function category(v: number | null, p: "pm25" | "pm10"): number | null {
  if (v == null || v < 0) return null;
  const i = (p === "pm25" ? AQI_UPPER : PM10_UPPER).findIndex((hi) => v <= hi);
  return i < 0 ? 5 : i;
}

function shortAge(h: number | null, a: MapText["ageShort"]): string {
  if (h == null) return "";
  if (h < 48) return `${Math.max(0, Math.round(h))} ${a.h}`;
  if (h < 24 * 60) return `${Math.round(h / 24)} ${a.d}`;
  if (h < 24 * 730) return `${Math.round(h / 24 / 30.44)} ${a.mo}`;
  return `${Math.round(h / 24 / 365.25)} ${a.y}`;
}

function hoursSince(iso: string): number {
  return (Date.now() - Date.parse(iso)) / 3.6e6;
}

function themeNow(): "light" | "dark" {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

export function StationMap({ stations, text, timeline, tall }: { stations: MapStation[]; text: MapText; timeline?: MapTimeline; tall?: boolean }) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<import("maplibre-gl").Map | null>(null);
  const libRef = useRef<typeof import("maplibre-gl") | null>(null);
  const markers = useRef(new Map<number, { marker: import("maplibre-gl").Marker; node: HTMLButtonElement; base: string }>());
  // Markers are made after MapLibre loads; this count tells the drawing effect they exist.
  const [markerCount, setMarkerCount] = useState(0);
  const popupRef = useRef<import("maplibre-gl").Popup | null>(null);
  const [basemap, setBasemap] = useState<"loading" | "ok" | "missing">("loading");
  const [param, setParam] = useState<"pm25" | "pm10">(timeline?.parameter ?? "pm25");
  const [show, setShow] = useState({ reference: true, low_cost: true, weather: true });
  const [hour, setHour] = useState(timeline ? timeline.hoursUtc.length - 1 : -1);
  const [playing, setPlaying] = useState(false);
  const [near, setNear] = useState(false);

  const dt = useMemo(
    () => new Intl.DateTimeFormat(text.locale, { timeZone: "Asia/Almaty", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
    [text.locale],
  );
  const nf = useMemo(() => new Intl.NumberFormat(text.locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }), [text.locale]);
  const pLabel = param === "pm25" ? "PM2.5" : "PM10";
  const inTimeline = timeline != null && timeline.parameter === param && hour >= 0;

  /** The value a marker shows now: the timeline hour if one is chosen, else the latest reading. */
  const valueOf = useCallback(
    (s: MapStation): { v: number | null; when: string | null; status: string | null; age: number | null } => {
      if (inTimeline && timeline) {
        const v = timeline.values[s.id]?.[hour] ?? null;
        // At the newest hour the station's own freshness applies; earlier hours are history by choice.
        const r = param === "pm25" ? s.pm25 : s.pm10;
        const newest = hour === timeline.hoursUtc.length - 1 && r != null && Date.parse(r.measured_at_utc) === Date.parse(timeline.hoursUtc[hour]);
        return { v, when: timeline.hoursUtc[hour], status: newest ? r.status : null, age: newest ? r.age_hours : null };
      }
      const r = param === "pm25" ? s.pm25 : s.pm10;
      return r ? { v: r.value, when: r.measured_at_utc, status: r.status, age: r.age_hours } : { v: null, when: null, status: null, age: null };
    },
    [inTimeline, timeline, hour, param],
  );

  const popupHtml = useCallback(
    (s: MapStation) => {
      const p = text.popup;
      const head = `<b>${esc(s.name)}</b><br>${esc(text.classes[s.sensorClass])}${s.sensorClass === "low_cost" ? `, ${esc(text.lowCostNote)}` : ""}<br>${esc(s.provider)}`;
      if (s.sensorClass === "weather") return `<div class="popup">${head}<br>${esc(p.weather)}</div>`;
      const { v, when, status, age } = valueOf(s);
      let body: string;
      if (param === "pm10" && !s.reportsPm10) body = esc(p.noPm10);
      else if (v == null) body = inTimeline ? `${esc(p.none)} ${esc(p.atHour)} ${esc(dt.format(new Date(timeline!.hoursUtc[hour])))}` : esc(p.none);
      else {
        const cat = category(v, param);
        body = `${pLabel}: <b>${esc(nf.format(v))} ${esc(text.unit)}</b>${cat != null ? ` (${esc(text.categories[CATS[cat]])})` : ""}<br>${esc(p.measured)}: ${esc(dt.format(new Date(when!)))}`;
        if (status) body += `<br>${esc(p.status)}: ${esc(text.fresh[status] ?? status)}${status !== "live" ? `, ${esc(shortAge(age, text.ageShort))}` : ""}`;
      }
      return `<div class="popup">${head}<br>${body}<br>${esc(p.source)}: ${esc(s.source)}<br><a href="${text.stationPrefix}/stations/${s.id}">${esc(p.record)}</a></div>`;
    },
    [text, valueOf, param, inTimeline, timeline, hour, dt, nf, pLabel],
  );

  const openPopup = useCallback(
    (s: MapStation) => {
      const map = mapRef.current;
      const lib = libRef.current;
      if (!map || !lib) return;
      popupRef.current?.remove();
      if ((el.current?.clientWidth ?? 0) < 600) map.jumpTo({ center: [s.lon, s.lat] });
      popupRef.current = new lib.Popup({ maxWidth: "min(300px, 85vw)", offset: 14 }).setLngLat([s.lon, s.lat]).setHTML(popupHtml(s)).addTo(map);
    },
    [popupHtml],
  );

  // Create the map once.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const lib = await import("maplibre-gl");
      lib.setWorkerUrl("/vendor/maplibre-gl-worker.mjs");
      libRef.current = lib;
      const surface = getComputedStyle(document.documentElement).getPropertyValue("--surface").trim();
      const fallback = { version: 8 as const, sources: {}, layers: [{ id: "bg", type: "background" as const, paint: { "background-color": surface } }] };
      let style: string | typeof fallback = fallback;
      try {
        const r = await fetch(BASEMAP[themeNow()], { signal: AbortSignal.timeout(4000) });
        if (r.ok) style = BASEMAP[themeNow()];
      } catch { /* tile host unreachable: plain background, markers still exact */ }
      if (cancelled || !el.current) return;
      setBasemap(typeof style === "string" ? "ok" : "missing");
      const map = new lib.Map({
        container: el.current,
        style,
        center: [76.9, 43.26],
        zoom: 10.6,
        attributionControl: { compact: false, customAttribution: "Stations: OpenAQ, NOAA NCEI" },
        cooperativeGestures: true,
      });
      mapRef.current = map;
      map.addControl(new lib.NavigationControl({ showCompass: false }), "top-right");
      map.addControl(new lib.ScaleControl({ unit: "metric" }), "bottom-right");
      map.on("zoom", () => setNear(map.getZoom() >= 12));
      for (const s of stations) {
        const node = document.createElement("button");
        node.type = "button";
        // Named from the start; the draw step adds value and category once it runs.
        node.setAttribute("aria-label", s.name);
        const marker = new lib.Marker({ element: node }).setLngLat([s.lon, s.lat]).addTo(map);
        markers.current.set(s.id, { marker, node, base: node.className });
      }
      setMarkerCount(stations.length);
    })();
    const ms = markers.current;
    return () => {
      cancelled = true;
      ms.clear();
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, [stations]);

  // Basemap and fallback follow the theme.
  useEffect(() => {
    const mo = new MutationObserver(() => {
      const map = mapRef.current;
      if (!map) return;
      if (basemap === "ok") map.setStyle(BASEMAP[themeNow()]);
      else if (basemap === "missing" && map.getLayer("bg")) {
        map.setPaintProperty("bg", "background-color", getComputedStyle(document.documentElement).getPropertyValue("--surface").trim());
      }
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => mo.disconnect();
  }, [basemap]);

  // Draw marker contents for the current pollutant, hour and layer choice.
  useEffect(() => {
    for (const s of stations) {
      const m = markers.current.get(s.id);
      if (!m) continue;
      const { node, base } = m;
      const visible = show[s.sensorClass];
      node.style.display = visible ? "" : "none";
      if (s.sensorClass === "weather") {
        node.className = `${base} marker marker--weather`;
        node.innerHTML = `<span class="marker__label">W</span>`;
        node.setAttribute("aria-label", `${s.name}, ${text.classes.weather}`);
      } else {
        const { v, status, age } = valueOf(s);
        const noParam = param === "pm10" && !s.reportsPm10;
        const cat = noParam ? null : category(v, param);
        const shape = s.sensorClass === "reference" ? "marker--ref" : "marker--low";
        const old = !inTimeline && status === "stale";
        const showNumber = s.sensorClass === "reference" || near;
        const num = v == null || noParam ? "" : nf.format(v);
        const label = noParam
          ? `${s.name}: ${text.popup.noPm10}`
          : v == null
            ? `${s.name}: ${text.popup.none}`
            : `${s.name}, ${text.classes[s.sensorClass]}: ${pLabel} ${num} ${text.unit}, ${cat != null ? text.categories[CATS[cat]] : ""}${old ? `, ${shortAge(age, text.ageShort)}` : ""}`;
        node.className = `${base} marker ${shape}${cat == null ? " marker--none" : ""}${old ? " marker--old" : ""}`;
        node.title = label;
        const swatch = `<span class="marker__swatch ${cat == null ? "aqi-bg--none" : `aqi-bg--${CATS[cat]}`}"></span>`;
        if (showNumber && num) {
          // The name is built from the button's own text, with the words around the visible number
          // hidden from sight, so what a speech user sees is part of what they can say.
          const at = label.indexOf(` ${num} `);
          node.removeAttribute("aria-label");
          node.innerHTML =
            swatch +
            `<span class="visually-hidden">${esc(label.slice(0, at + 1))}</span><span>${esc(num)}</span>` +
            `<span class="visually-hidden">${esc(label.slice(at + 1 + num.length))}</span>` +
            (old ? `<span aria-hidden="true"> · ${esc(shortAge(age, text.ageShort))}</span>` : "");
        } else {
          node.setAttribute("aria-label", label);
          node.innerHTML = swatch;
        }
      }
      node.onclick = (e) => { e.stopPropagation(); openPopup(s); };
    }
    popupRef.current?.remove();
  }, [stations, show, valueOf, param, near, inTimeline, text, nf, pLabel, openPopup, markerCount]);

  // Timeline playback.
  useEffect(() => {
    if (!playing || !timeline) return;
    const id = window.setInterval(() => {
      setHour((h) => {
        if (h >= timeline.hoursUtc.length - 1) {
          setPlaying(false);
          return h;
        }
        return h + 1;
      });
    }, 600);
    return () => window.clearInterval(id);
  }, [playing, timeline]);

  const count = (c: MapStation["sensorClass"]) => stations.filter((s) => s.sensorClass === c).length;
  const upper = param === "pm25" ? AQI_UPPER : PM10_UPPER;
  const last = timeline ? timeline.hoursUtc.length - 1 : -1;
  const gapH = timeline && last >= 0 ? hoursSince(timeline.hoursUtc[last]) : 0;

  return (
    <div className={`map-shell${tall ? " map-shell--tall" : ""}`}>
      <div className="map-stage">
        <div ref={el} className="map-frame" aria-label={text.aria} role="region" tabIndex={0} />
        <div className="map-panel map-panel--layers" role="group" aria-label={text.layersTitle}>
          <fieldset>
            <legend className="label">{text.pollutant}</legend>
            <div className="segmented" role="group">
              {(["pm25", "pm10"] as const).map((p) => (
                <button key={p} type="button" aria-pressed={param === p} onClick={() => setParam(p)}>{p === "pm25" ? "PM2.5" : "PM10"}</button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="label">{text.layersTitle}</legend>
            {(["reference", "low_cost", "weather"] as const).map((k) => (
              <label key={k}>
                <input type="checkbox" checked={show[k]} onChange={(e) => setShow({ ...show, [k]: e.target.checked })} />
                <span className={`marker marker--key marker--${k === "reference" ? "ref" : k === "low_cost" ? "low" : "weather"}`} aria-hidden>
                  {k === "weather" ? "W" : <span className="marker__swatch" />}
                </span>
                {text.classes[k]} <span className="mono">({count(k)})</span>
              </label>
            ))}
            <p className="map-note">{text.lowCostNote}</p>
          </fieldset>
        </div>
        <div className="map-panel map-panel--legend" aria-label={text.legendTitle} role="group">
          <p className="label">{text.legendTitle}, {pLabel}, {text.unit}</p>
          <div className="scale-bar" aria-hidden>
            {CATS.map((c) => <span key={c} className={`scale-bar__step aqi-bg--${c}`} />)}
          </div>
          <div className="scale-bar__ticks" aria-hidden>
            {upper.map((u, i) => <span key={u}>{i === 0 ? "0" : nf.format(upper[i - 1] + (param === "pm25" ? 0.1 : 1))}</span>)}
          </div>
          <ul className="scale-bar__names">
            {CATS.map((c, i) => (
              <li key={c}>
                <span className={`legend-ramp__swatch aqi-bg--${CATS[i]}`} aria-hidden />
                {text.categories[c]}: <span className="mono">{i === 0 ? "0" : nf.format(upper[i - 1] + (param === "pm25" ? 0.1 : 1))}{i < 5 ? `–${nf.format(upper[i])}` : "+"}</span>
              </li>
            ))}
          </ul>
          <p className="map-note">{text.scaleNote[param]}</p>
          <p className="map-note">{text.noSurface}</p>
        </div>
        {basemap === "missing" && <p className="map-fallback">{text.basemapMissing}</p>}
      </div>
      {timeline && timeline.hoursUtc.length > 0 && (
        <div className="timeline" role="group" aria-label={text.timeline.label}>
          <button type="button" className="btn" onClick={() => {
            // Reduced motion: step one hour per press instead of animating.
            if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setHour((h) => (h >= last ? 0 : h + 1)); return; }
            if (hour >= last) setHour(0);
            setPlaying((p) => !p);
          }} aria-pressed={playing}>
            {playing ? <Pause size={16} aria-hidden /> : <Play size={16} aria-hidden />}
            {playing ? text.timeline.pause : text.timeline.play}
          </button>
          <button type="button" className="btn" onClick={() => { setPlaying(false); setHour(last); }} aria-pressed={hour === last}>
            {text.timeline.now}
          </button>
          <input
            type="range"
            min={0}
            max={last}
            step={1}
            value={hour}
            onChange={(e) => { setPlaying(false); setHour(Number(e.target.value)); }}
            aria-label={text.timeline.hour}
            aria-valuetext={`${dt.format(new Date(timeline.hoursUtc[hour]))}`}
            disabled={timeline.parameter !== param}
          />
          <p className="timeline__time">
            {dt.format(new Date(timeline.hoursUtc[hour]))}
            {gapH >= 2 ? <span className="timeline__now muted"> · {text.timeline.nowAfter.replace("{gap}", shortAge(gapH, text.ageShort))}</span> : null}
          </p>
        </div>
      )}
    </div>
  );
}
