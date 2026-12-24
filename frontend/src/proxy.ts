import { type NextRequest, NextResponse } from "next/server";

/* Runs before every page request. It gives each response a fresh CSP nonce, which Next.js adds to
   its own scripts, and serves English at the root by rewriting /forecast to /en/forecast. */

const PREFIXED = new Set(["ru", "kk"]);

function policy(nonce: string): string {
  const dev = process.env.NODE_ENV === "development";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    // React style props and MapLibre set inline styles; styles cannot run code.
    `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' data: blob: https://tiles.openfreemap.org",
    "font-src 'self'",
    "connect-src 'self' https://tiles.openfreemap.org",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const first = pathname.split("/")[1] ?? "";
  if (first === "en") {
    const url = request.nextUrl.clone();
    url.pathname = pathname.slice(3) || "/";
    return NextResponse.redirect(url, 308);
  }
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = policy(nonce);
  const headers = new Headers(request.headers);
  headers.set("content-security-policy", csp);
  const response = PREFIXED.has(first)
    ? NextResponse.next({ request: { headers } })
    : NextResponse.rewrite(new URL(`/en${pathname === "/" ? "" : pathname}${search}`, request.url), { request: { headers } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  // Pages only: not the API relay, build output, or files with an extension such as /mark.svg.
  matcher: ["/((?!api/|_next/|\\.well-known/|.*\\.[A-Za-z0-9]+$).*)"],
};
