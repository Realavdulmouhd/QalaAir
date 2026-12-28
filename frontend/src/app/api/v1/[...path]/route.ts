import type { NextRequest } from "next/server";

/* Relays the two API calls a browser makes itself: the CSV download and the health check. The
   API stays on the internal network; every other path is refused here. The visitor's address
   goes on in X-Forwarded-For, which the API trusts only from this relay, so its per-client
   rate limit counts each visitor, not this server. */

const BASE = process.env.QALAAIR_API_URL ?? "http://127.0.0.1:8000";
const ROUTES: { path: RegExp; params: string[] }[] = [
  { path: /^health$/, params: [] },
  { path: /^stations\/\d{1,9}\/readings\.csv$/, params: ["start", "end", "parameter"] },
];
const PASSED_HEADERS = ["content-type", "content-disposition", "cache-control", "retry-after"];

/** The address the nearest proxy saw: the last X-Forwarded-For entry, which Next.js fills from the socket when absent. */
function visitor(request: NextRequest): string | undefined {
  const chain = request.headers.get("x-forwarded-for");
  return chain?.split(",").map((a) => a.trim()).filter(Boolean).at(-1);
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const path = (await params).path.join("/");
  const route = ROUTES.find((r) => r.path.test(path));
  if (!route) return new Response("Not found\n", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });

  const query = new URLSearchParams();
  for (const name of route.params) {
    const value = request.nextUrl.searchParams.get(name);
    if (value) query.set(name, value);
  }
  const ip = visitor(request);
  try {
    const upstream = await fetch(`${BASE}/api/v1/${path}${query.size ? `?${query}` : ""}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
      headers: { accept: "*/*", ...(ip ? { "x-forwarded-for": ip } : {}) },
    });
    const headers = new Headers({ "content-security-policy": "default-src 'none'; frame-ancestors 'none'" });
    for (const name of PASSED_HEADERS) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }
    return new Response(upstream.body, { status: upstream.status, headers });
  } catch {
    return new Response("API unreachable\n", { status: 502, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  }
}
