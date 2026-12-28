import Link from "next/link";
import { localePath, type Dict, type Locale } from "@/i18n";

const PAGES = [["sources", ""], ["quality", "/quality"], ["anomalies", "/anomalies"], ["weather", "/weather"], ["status", "/status"], ["about", "/about"]] as const;

export function MethodNav({ lang, t, current }: { lang: Locale; t: Dict; current: (typeof PAGES)[number][0] }) {
  return (
    <nav className="subnav" aria-label={t.method.sectionNav}>
      {PAGES.map(([key, path]) => (
        <Link key={key} href={localePath(lang, `/method${path}`)} aria-current={key === current ? "page" : undefined}>
          {t.method.pages[key]}
        </Link>
      ))}
    </nav>
  );
}
