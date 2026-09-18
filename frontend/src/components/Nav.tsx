"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  ["/", "Overview"],
  ["/map", "Map"],
  ["/stations", "Stations"],
  ["/forecast", "Forecast"],
  ["/weather", "Weather"],
  ["/anomalies", "Anomalies"],
  ["/quality", "Data quality"],
  ["/status", "System"],
  ["/sources", "Sources & method"],
] as const;

export function Nav() {
  const path = usePathname();
  return (
    <nav className="nav" aria-label="Sections">
      {ITEMS.map(([href, label]) => {
        const active = href === "/" ? path === "/" : path.startsWith(href);
        return (
          <Link key={href} href={href} aria-current={active ? "page" : undefined}>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
