"use client";
import { Moon, Sun } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { localePath, stripLocale } from "@/i18n";
import { THEME_KEY } from "@/lib/theme";
import { LogoFull, LogoMark } from "./Logo";

export type NavItem = { path: string; label: string };

/** The most specific item whose path starts the current path is the active one. */
export function activeItem(items: NavItem[], rest: string): string | null {
  const hits = items.filter(({ path }) => rest === path || rest.startsWith(`${path}/`) || (path === "/map" && rest.startsWith("/stations")));
  return hits.sort((a, b) => b.path.length - a.path.length)[0]?.path ?? null;
}

export function Nav({ items, label }: { items: NavItem[]; label: string }) {
  const { lang, rest } = stripLocale(usePathname());
  const active = activeItem(items, rest);
  return (
    <nav className="nav" aria-label={label}>
      {items.map(({ path, label: text }) => (
        <Link key={path} href={localePath(lang, path)} aria-current={path === active ? "page" : undefined}>
          {text}
        </Link>
      ))}
    </nav>
  );
}

/** Full logo everywhere except the dashboard, whose bar carries the mark alone. */
export function Brand({ label }: { label: string }) {
  const { lang, rest } = stripLocale(usePathname());
  const dash = rest.startsWith("/dashboard");
  return (
    <Link href={localePath(lang, "/")} className={dash ? "brand brand--mark" : "brand"} aria-label={label}>
      {dash ? <LogoMark size={32} /> : <LogoFull height={28} />}
    </Link>
  );
}

const CODES = [["en", "EN", "English"], ["ru", "RU", "Русский"], ["kk", "KZ", "Қазақша"]] as const;

export function LangSwitch({ label }: { label: string }) {
  const { lang, rest } = stripLocale(usePathname());
  return (
    <nav className="langs" aria-label={label}>
      {CODES.map(([code, short, name]) => (
        <Link key={code} href={localePath(code, rest)} hrefLang={code} lang={code} aria-current={code === lang ? "true" : undefined} title={name}>
          <span aria-hidden>{short}</span>
          <span className="visually-hidden">{name}</span>
        </Link>
      ))}
    </nav>
  );
}


/** Light by default. The choice is stored in this browser only; the inline script in the layout applies it before paint. */
export function ThemeToggle({ labels }: { labels: { dark: string; light: string } }) {
  const dark = useSyncExternalStore(subscribeTheme, () => document.documentElement.dataset.theme === "dark", () => false);
  const flip = () => {
    const next = !dark;
    if (next) document.documentElement.dataset.theme = "dark";
    else delete document.documentElement.dataset.theme;
    try { localStorage.setItem(THEME_KEY, next ? "dark" : "light"); } catch { /* storage blocked: the choice lasts for this page only */ }
  };
  return (
    <button type="button" className="btn theme-toggle" aria-pressed={dark} onClick={flip} aria-label={labels.dark} title={dark ? labels.light : labels.dark}>
      {dark ? <Sun size={16} aria-hidden /> : <Moon size={16} aria-hidden />}
    </button>
  );
}

function subscribeTheme(onChange: () => void) {
  const mo = new MutationObserver(onChange);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => mo.disconnect();
}
