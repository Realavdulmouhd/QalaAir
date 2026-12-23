"use client";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";
import type { StationCollection } from "@/lib/api";

/* Station map. Points are real station coordinates as the source reports them. No surface is
   interpolated between them: with this few reference monitors, any surface would be invented. */

const BASEMAP = "https://tiles.openfreemap.org/styles/positron";
// MapLibre paint properties take literal colours, so the design tokens are repeated here.
const COLOR = { paper: "#f8fafb", sunk: "#e2e7ea", ink: "#0e1a24", reference: "#2457a6", lowCost: "#a77700", weather: "#7a1f4b" };
const FALLBACK_STYLE = {
  version: 8 as const,
  sources: {},
  layers: [{ id: "bg", type: "background" as const, paint: { "background-color": COLOR.sunk } }],
};

type Freshness = { status: string; last_observation_utc: string | null };

/** Feature properties may arrive as the original objects or as JSON text, depending on how MapLibre stored them. */
export function readFreshness(value: unknown): Freshness {
  return typeof value === "string" ? JSON.parse(value) : (value as Freshness);
}

/** A last value of 0 is a reading; only null or a missing property means no value. */
export function readLastValue(value: unknown): number | null {
  return value == null || value === "null" ? null : Number(value);
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function StationMap({ data }: { data: StationCollection }) {
  const el = useRef<HTMLDivElement>(null);
  const [basemap, setBasemap] = useState<"loading" | "ok" | "missing">("loading");
  const [show, setShow] = useState({ reference: true, low_cost: true, weather: true });
  const mapRef = useRef<import("maplibre-gl").Map | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const maplibregl = await import("maplibre-gl");
      maplibregl.setWorkerUrl("/vendor/maplibre-gl-worker.mjs"); // served from public/, see npm run vendor
      let style: string | typeof FALLBACK_STYLE = FALLBACK_STYLE;
      try {
        const r = await fetch(BASEMAP, { signal: AbortSignal.timeout(4000) });
        if (r.ok) style = BASEMAP;
      } catch { /* basemap host unreachable: keep plain background */ }
      if (cancelled || !el.current) return;
      setBasemap(style === BASEMAP ? "ok" : "missing");
      const map = new maplibregl.Map({
        container: el.current,
        style,
        center: [76.9, 43.26],
        zoom: 10.4,
        attributionControl: { compact: false, customAttribution: "Stations: OpenAQ, NOAA NCEI" },
        cooperativeGestures: true,
      });
      mapRef.current = map;
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
      map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-right");
      map.on("load", () => {
        map.addSource("stations", { type: "geojson", data });
        map.addLayer({
          id: "low_cost", type: "circle", source: "stations", filter: ["==", ["get", "sensor_class"], "low_cost"],
          paint: { "circle-radius": 5, "circle-color": COLOR.paper, "circle-stroke-color": COLOR.lowCost, "circle-stroke-width": 2 },
        });
        map.addLayer({
          id: "weather", type: "circle", source: "stations", filter: ["==", ["get", "sensor_class"], "weather"],
          paint: { "circle-radius": 6, "circle-color": COLOR.weather, "circle-stroke-color": COLOR.paper, "circle-stroke-width": 2 },
        });
        map.addLayer({
          id: "reference", type: "circle", source: "stations", filter: ["==", ["get", "sensor_class"], "reference"],
          paint: { "circle-radius": 8, "circle-color": COLOR.reference, "circle-stroke-color": COLOR.ink, "circle-stroke-width": 2 },
        });
        for (const layer of ["reference", "low_cost", "weather"]) {
          map.on("mouseenter", layer, () => (map.getCanvas().style.cursor = "pointer"));
          map.on("mouseleave", layer, () => (map.getCanvas().style.cursor = ""));
          map.on("click", layer, (e: import("maplibre-gl").MapLayerMouseEvent) => {
            const f = e.features?.[0];
            if (!f) return;
            const p = f.properties as Record<string, unknown>;
            const fresh = readFreshness(p.freshness);
            const last = readLastValue(p.last_value);
            const when = fresh.last_observation_utc
              ? new Date(fresh.last_observation_utc).toLocaleString("en-GB", { timeZone: "Asia/Almaty", dateStyle: "medium", timeStyle: "short" })
              : "never";
            const value = last != null && p.sensor_class !== "weather"
              ? `<br>Last PM2.5: <b>${last.toFixed(1)} µg/m³</b> at ${esc(when)}`
              : `<br>Last report: ${esc(when)}`;
            const at = (f.geometry as GeoJSON.Point).coordinates as [number, number];
            // A 280 px popup cannot sit beside a marker on a phone-width map, so centre the marker first.
            if (map.getContainer().clientWidth < 600) map.jumpTo({ center: at });
            new maplibregl.Popup({ maxWidth: "min(280px, 85vw)" })
              .setLngLat(at)
              .setHTML(
                `<b>${esc(String(p.name))}</b><br>${esc(String(p.provider))}` +
                `${String(p.provider_verified) === "false" ? " <i>(provider unverified)</i>" : ""}` +
                `${value}<br>Status: ${esc(fresh.status)}${fresh.status === "stale" ? " (historical)" : ""}` +
                (p.sensor_class !== "weather" ? `<br><a href="/stations/${Number(p.id)}">Station record</a>` : ""),
              )
              .addTo(map);
          });
        }
      });
    })();
    return () => { cancelled = true; mapRef.current?.remove(); };
  }, [data]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    for (const [k, v] of Object.entries(show)) if (map.getLayer(k)) map.setLayoutProperty(k, "visibility", v ? "visible" : "none");
  }, [show]);

  const count = (c: string) => data.features.filter((f) => f.properties.sensor_class === c).length;

  return (
    <div className="grid grid--main">
      <div className="map-frame">
        <div ref={el} style={{ position: "absolute", inset: 0 }} aria-label="Map of monitoring stations in Almaty" role="region" />
        {basemap === "missing" && (
          <p className="map-fallback">Basemap unavailable. Station positions are still exact; streets are not shown.</p>
        )}
      </div>
      <aside className="map-legend" aria-label="Map legend and layer controls">
        <h3>Layers</h3>
        {([
          ["reference", "Reference monitor", <svg key="r" width="18" height="18"><circle cx="9" cy="9" r="7" fill={COLOR.reference} stroke={COLOR.ink} strokeWidth="2" /></svg>],
          ["low_cost", "Low-cost sensor", <svg key="l" width="18" height="18"><circle cx="9" cy="9" r="5" fill={COLOR.paper} stroke={COLOR.lowCost} strokeWidth="2" /></svg>],
          ["weather", "Weather station", <svg key="w" width="18" height="18"><circle cx="9" cy="9" r="6" fill={COLOR.weather} stroke={COLOR.paper} strokeWidth="2" /></svg>],
        ] as const).map(([k, label, icon]) => (
          <label key={k} className="map-legend__row">
            <input type="checkbox" checked={show[k]} onChange={(e) => setShow({ ...show, [k]: e.target.checked })} />
            {icon} {label} <span className="figure">({count(k)})</span>
          </label>
        ))}
        <p style={{ fontSize: ".8rem", color: "var(--ink-2)" }}>
          Size, fill and outline separate the classes, so colour is never the only cue. Click a point for its source, last value and age.
          No pollution surface is drawn between points: one reference monitor cannot support one.
        </p>
      </aside>
    </div>
  );
}
