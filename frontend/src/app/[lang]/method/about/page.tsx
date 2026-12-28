import type { Metadata } from "next";
import { PageHead } from "@/components/bits";
import { getDict, type Locale } from "@/i18n";
import { ABOUT } from "@/content/about";
import { MethodNav } from "../MethodNav";

export async function generateMetadata({ params }: { params: Promise<{ lang: Locale }> }): Promise<Metadata> {
  return { title: getDict((await params).lang).about.title };
}

export default async function About({ params }: { params: Promise<{ lang: Locale }> }) {
  const { lang } = await params;
  const t = getDict(lang);
  return (
    <main className="page">
      <PageHead title={t.about.title} />
      <MethodNav lang={lang} t={t} current="about" />
      {lang !== "en" && <p className="section__note">{t.about.inEnglish}</p>}
      <article className="section prose about" lang="en">
        {ABOUT.split("\n\n").map((p) => <p key={p.slice(0, 32)}>{p}</p>)}
      </article>
    </main>
  );
}
