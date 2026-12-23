import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { LogoMark } from "@/components/Logo";
import { Nav } from "@/components/Nav";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "QalaAir: PM2.5 in Almaty", template: "%s · QalaAir" },
  description:
    "Independent environmental data project: measured PM2.5 in Almaty, its quality, forecasts with stated uncertainty, and the sources behind every number.",
  icons: { icon: "/mark.svg" },
};
export const viewport: Viewport = { themeColor: "#f8fafb" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preload" href="/fonts/ibm-plex-sans-latin-400-normal.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="preload" href="/fonts/ibm-plex-sans-latin-600-normal.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
      </head>
      <body>
        <a href="#content" className="skip">Skip to content</a>
        <header className="masthead">
          <div className="masthead__inner">
            <Link href="/" className="brand" aria-label="QalaAir home">
              <LogoMark />
              <span className="brand__word">QalaAir</span>
            </Link>
            <p className="masthead__dek">Measured PM2.5 for Almaty, with source, age and quality.</p>
            <Nav />
          </div>
        </header>
        <main id="content">{children}</main>
        <footer className="footer">
          <div className="footer__inner">
            <p>
              <strong>QalaAir is an independent project.</strong> It is not run by, affiliated with or endorsed by
              the Government of Kazakhstan, Kazhydromet, the U.S. Department of State, OpenAQ or NOAA.
            </p>
            <p>
              Environmental information, not medical advice. Data: OpenAQ and its upstream providers; NOAA NCEI
              GHCNh. See <Link href="/sources">sources and licences</Link>.
            </p>
            <p>Times are Almaty local time (UTC+5) unless marked UTC. Storage is UTC.</p>
          </div>
        </footer>
      </body>
    </html>
  );
}
