import { en, type Dict } from "./en";
import { kk } from "./kk";
import { ru } from "./ru";

export type { Dict };
export const LOCALES = ["en", "ru", "kk"] as const;
export type Locale = (typeof LOCALES)[number];

const DICTS: Record<Locale, Dict> = { en, ru, kk };

export const isLocale = (v: string): v is Locale => (LOCALES as readonly string[]).includes(v);
export const getDict = (lang: string): Dict => DICTS[isLocale(lang) ? lang : "en"];

/** English lives at the root; Russian and Kazakh under /ru and /kk. */
export function localePath(lang: Locale, path: string): string {
  if (lang === "en") return path;
  return path === "/" ? `/${lang}` : `/${lang}${path}`;
}

/** The path with any locale prefix removed, so the same page can be linked in each language. */
export function stripLocale(path: string): { lang: Locale; rest: string } {
  const first = path.split("/")[1] ?? "";
  if (first === "ru" || first === "kk") return { lang: first, rest: path.slice(first.length + 1) || "/" };
  return { lang: "en", rest: path || "/" };
}
