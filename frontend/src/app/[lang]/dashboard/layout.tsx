import { Suspense } from "react";
import { DashNav } from "@/components/DashSidebar";
import { SECTIONS, type Section } from "@/lib/sections";
import { getDict, localePath, type Locale } from "@/i18n";

export default async function DashboardLayout({ children, params }: { children: React.ReactNode; params: Promise<{ lang: string }> }) {
  const lang = (await params).lang as Locale;
  const t = getDict(lang);
  const d = t.ui.dash;
  const labels = Object.fromEntries(SECTIONS.map((s) => [s, d.sections[s][0]])) as Record<Section, string>;
  return (
    <div className="dash" data-collapsed="false">
      <div className="dash__rail">
        <Suspense fallback={<nav className="dash__side" aria-label={d.sidebar} />}>
          <DashNav base={localePath(lang, "/dashboard")} labels={labels} title={d.sidebar} collapse={d.collapse} expand={d.expand} />
        </Suspense>
      </div>
      <div className="dash__main">{children}</div>
    </div>
  );
}
