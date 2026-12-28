"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { getDict, localePath, stripLocale } from "@/i18n";

export default function NotFound() {
  const { lang } = stripLocale(usePathname());
  const t = getDict(lang);
  return (
    <main className="page">
      <h1>{t.notFound.title}</h1>
      <p className="lede">{t.notFound.body}</p>
      <p><Link href={localePath(lang, "/")}>{t.notFound.home}</Link> · <Link href={localePath(lang, "/map")}>{t.notFound.map}</Link></p>
    </main>
  );
}
