import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { PhotoCredit } from "@/components/PhotoCredit";
import { Brand, LangSwitch, Nav, ThemeToggle } from "@/components/Nav";
import { THEME_KEY } from "@/lib/theme";
import { getDict, isLocale, localePath, type Locale } from "@/i18n";
import "../globals.css";

const SITE = process.env.QALAAIR_SITE_URL ?? "http://127.0.0.1:3000";

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const t = getDict((await params).lang);
  return {
    metadataBase: new URL(SITE),
    title: { default: t.meta.title, template: "%s · QalaAir" },
    description: t.meta.description,
    manifest: "/manifest.webmanifest",
    icons: {
      icon: [
        { url: "/favicon.ico", sizes: "16x16 32x32 48x48" },
        { url: "/icon.svg", type: "image/svg+xml" },
      ],
      apple: "/apple-touch-icon.png",
    },
    openGraph: { title: t.meta.title, description: t.meta.description, images: [{ url: "/og.png", width: 1200, height: 630, alt: "QalaAir" }] },
  };
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F7F6F2" },
    { media: "(prefers-color-scheme: dark)", color: "#0E1412" },
  ],
};

// Runs before first paint so a stored dark choice never flashes light. It carries the request nonce.
const THEME_SCRIPT = `try{if(localStorage.getItem("${THEME_KEY}")==="dark")document.documentElement.dataset.theme="dark"}catch(e){}`;

export default async function LocaleLayout({ children, params }: { children: React.ReactNode; params: Promise<{ lang: string }> }) {
  const raw = (await params).lang;
  const lang: Locale = isLocale(raw) ? raw : "en";
  const t = getDict(lang);
  const csp = (await headers()).get("content-security-policy") ?? "";
  const nonce = /'nonce-([^']+)'/.exec(csp)?.[1];
  const items = (["overview", "map", "forecast", "history", "method", "about"] as const).map((k) => ({
    path: { overview: "/dashboard/overview", map: "/map", forecast: "/forecast", history: "/history", method: "/method", about: "/method/about" }[k],
    label: t.nav[k],
  }));

  return (
    <html lang={lang} suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        {/* Fetch the text faces with the page, so swapping them in does not move the layout. */}
        <link rel="preload" href="/fonts/ibm-plex-sans-var.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="preload" href="/fonts/ibm-plex-mono-400.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
      </head>
      <body>
        <a href="#content" className="skip">{t.skip}</a>
        <header className="site-header">
          <div className="site-header__inner">
            <Brand label={t.brandHome} />
            <Nav items={items} label={t.navLabel} />
            <div className="header-tools">
              <LangSwitch label={t.langLabel} />
              <ThemeToggle labels={t.theme} />
            </div>
          </div>
        </header>
        <div id="content">{children}</div>
        <footer className="site-footer">
          <div className="site-footer__inner">
            <div>
              <h2>QalaAir</h2>
              <p>{t.footer.independent} {t.footer.notAffiliated}</p>
              <p>{t.footer.notMedical}</p>
              <p className="small muted">{t.footer.copyright}</p>
            </div>
            <div>
              <h2>{t.footer.dataTitle}</h2>
              <p>{t.footer.data}</p>
              <ul>
                <li><Link href={localePath(lang, "/method")}>{t.footer.sources}</Link></li>
                <li><a href="https://github.com/Realavdulmouhd/QalaAir">{t.footer.code}</a></li>
                <li><a href="/.well-known/security.txt">security.txt</a></li>
              </ul>
            </div>
            <div>
              <h2>{t.footer.noticesTitle}</h2>
              <p>{t.footer.times}</p>
              <p>{t.footer.privacy}</p>
              <p className="small">{t.footer.photo} <PhotoCredit /></p>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
