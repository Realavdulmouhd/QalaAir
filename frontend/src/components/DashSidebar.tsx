"use client";
import {
  Activity, AlertTriangle, BookOpen, CalendarRange, ChartLine, CloudSun, Database, Factory, LayoutDashboard, Map as MapIcon,
  PanelLeftClose, PanelLeftOpen,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useSyncExternalStore } from "react";

import { SECTIONS, type Section } from "@/lib/sections";

const ICONS: Record<Section, typeof Activity> = {
  overview: LayoutDashboard,
  live: Activity,
  map: MapIcon,
  forecasting: ChartLine,
  historical: CalendarRange,
  pollution: Factory,
  weather: CloudSun,
  anomalies: AlertTriangle,
  quality: Database,
  methodology: BookOpen,
};

const KEY = "qalaair-sidebar";
const EVENT = "qalaair-sidebar";

function readCollapsed(): boolean {
  try { return localStorage.getItem(KEY) === "collapsed"; } catch { return false; }
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => { window.removeEventListener(EVENT, onChange); window.removeEventListener("storage", onChange); };
}

/** The section list. Collapsing is stored in this browser and set on the enclosing .dash grid. */
export function DashNav({ base, labels, title, collapse, expand }: {
  base: string;
  labels: Record<Section, string>;
  title: string;
  collapse: string;
  expand: string;
}) {
  const path = usePathname();
  const query = useSearchParams().toString();
  const ref = useRef<HTMLElement>(null);
  const collapsed = useSyncExternalStore(subscribe, readCollapsed, () => false);
  useEffect(() => {
    const grid = ref.current?.closest<HTMLElement>(".dash");
    if (grid) grid.dataset.collapsed = String(collapsed);
  }, [collapsed]);
  const flip = () => {
    try { localStorage.setItem(KEY, collapsed ? "open" : "collapsed"); } catch { /* storage blocked */ }
    window.dispatchEvent(new Event(EVENT));
  };
  return (
    <nav ref={ref} className="dash__side" aria-label={title}>
      <button type="button" className="btn dash__collapse" onClick={flip} aria-expanded={!collapsed} aria-label={collapsed ? expand : collapse} title={collapsed ? expand : collapse}>
        {collapsed ? <PanelLeftOpen size={16} aria-hidden /> : <PanelLeftClose size={16} aria-hidden />}
      </button>
      <ul>
        {SECTIONS.map((s) => {
          const Icon = ICONS[s];
          return (
            <li key={s}>
              <Link href={`${base}/${s}${query ? `?${query}` : ""}`} aria-current={path.endsWith(`/dashboard/${s}`) ? "page" : undefined} title={collapsed ? labels[s] : undefined}>
                <Icon size={18} aria-hidden />
                <span className="dash__label">{labels[s]}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
