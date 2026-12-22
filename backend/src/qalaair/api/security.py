"""Request hardening: per-client rate limit and security headers.

The rate limiter is in-process (fine for one API replica). Behind several replicas, move it to
the reverse proxy or a shared store.
"""

import ipaddress
import time
from collections import defaultdict
from threading import Lock

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Resource-Policy": "same-site",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
}


class RateLimit(BaseHTTPMiddleware):
    def __init__(self, app, per_minute: int, exempt_networks: list[str] | tuple[str, ...] = ()):
        super().__init__(app)
        # The web server calls the API for every visitor from one address. Exempt it by network,
        # and rate-limit visitors at the reverse proxy in front of the web server instead.
        self.exempt = [ipaddress.ip_network(n) for n in exempt_networks]
        self.capacity = float(per_minute)
        self.rate = per_minute / 60.0
        self.buckets: dict[str, tuple[float, float]] = defaultdict(lambda: (self.capacity, time.monotonic()))
        self.lock = Lock()

    async def dispatch(self, request: Request, call_next) -> Response:
        if request.url.path.endswith("/health"):
            return await call_next(request)
        key = request.client.host if request.client else "unknown"
        if self.exempt and _in_networks(key, self.exempt):
            return await call_next(request)
        with self.lock:
            tokens, last = self.buckets[key]
            now = time.monotonic()
            tokens = min(self.capacity, tokens + (now - last) * self.rate)
            if tokens < 1:
                self.buckets[key] = (tokens, now)
                retry = int((1 - tokens) / self.rate) + 1
                return JSONResponse(
                    {"detail": "rate limit exceeded"}, status_code=429, headers={"Retry-After": str(retry)}
                )
            self.buckets[key] = (tokens - 1, now)
            if len(self.buckets) > 50_000:  # bound memory under address churn
                self.buckets.clear()
        return await call_next(request)


def _in_networks(host: str, networks: list) -> bool:
    try:
        addr = ipaddress.ip_address(host)
    except ValueError:
        return False
    return any(addr in n for n in networks)


class SecurityHeaders(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next) -> Response:
        resp = await call_next(request)
        for k, v in SECURITY_HEADERS.items():
            resp.headers.setdefault(k, v)
        # Health and error replies describe one moment; a shared cache must not replay them.
        if resp.status_code >= 400 or request.url.path.endswith("/health"):
            resp.headers["Cache-Control"] = "no-store"
        else:
            resp.headers.setdefault("Cache-Control", "public, max-age=60")
        return resp
