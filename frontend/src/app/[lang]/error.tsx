"use client";
import { usePathname } from "next/navigation";
import { Notice } from "@/components/bits";
import { getDict, stripLocale } from "@/i18n";

export default function Error({ reset }: { error: Error; reset: () => void }) {
  const t = getDict(stripLocale(usePathname()).lang);
  return (
    <main className="page">
      <Notice kind="error" title={t.error.title} role="alert">
        <p>{t.error.body} <button type="button" className="btn" onClick={reset}>{t.error.retry}</button></p>
      </Notice>
    </main>
  );
}
