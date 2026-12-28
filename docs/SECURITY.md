# Security

QalaAir serves public data, read-only, with no accounts. The main risks are abuse of the API,
a compromised dependency, leaked credentials for data providers, and a page that shows wrong
data as if it were right. The last one is covered in [DATA_QUALITY.md](DATA_QUALITY.md); this
file covers the rest. Threats are listed in [THREAT_MODEL.md](THREAT_MODEL.md).

## Reporting a vulnerability

See [SECURITY.md](../SECURITY.md) at the repository root: private advisories on GitHub, scope, and
what to include. The web app serves the same contact in `/.well-known/security.txt` (RFC 9116).

## Controls in place

Mapped to OWASP ASVS 5.0.0 chapter names where they apply.

| Area | Control | Where |
|---|---|---|
| Input validation | Every query parameter is typed by Pydantic/FastAPI: literals for enums, bounded integers, regex for `method` (`^[a-z0-9_]{1,32}$`), date ranges capped at 62 days hourly, about 3 years daily and 400 days for CSV. Invalid input gets 422 | `api/app.py` |
| Injection | All SQL uses bound parameters. One f-string interpolates `date_trunc` precision from a `Literal["hour","day"]`, never from raw input | `api/app.py` |
| Output | API returns JSON, plus one CSV endpoint. CSV cells that start with `=`, `+`, `-`, `@`, tab or carriage return get a leading `'` so spreadsheets do not run them as formulas; header lines have commas, quotes and line breaks removed. The web app escapes all values; map popups are built with escaped text | `api/app.py` (`csv_cell`), `StationMap.tsx` |
| API headers | `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `CORP: same-site`, `CSP: default-src 'none'; frame-ancestors 'none'` on every reply, 429s included. Health checks and error replies are `Cache-Control: no-store`; data replies may be cached for 60 seconds | `api/security.py` |
| Web headers | Content Security Policy with a fresh nonce on every request: `script-src 'self' 'nonce-…' 'strict-dynamic'`, no `'unsafe-inline'` for scripts, `object-src 'none'`, `frame-ancestors 'none'`, `base-uri` and `form-action` limited to self. `nosniff`, `Referrer-Policy`, `Permissions-Policy` denying camera, microphone and geolocation. HSTS (`max-age=31536000; includeSubDomains`) in production builds only, so local HTTP keeps working. `X-Powered-By` removed | `frontend/src/proxy.ts`, `frontend/next.config.ts` |
| CORS | GET only, origins from configuration | `api/app.py` |
| Rate limiting | Token bucket per client IP, 120 requests a minute by default, 429 with `Retry-After`, CSV included. The browser reaches the API only through the web app's relay for two paths (health and CSV). The relay passes the visitor's address in `X-Forwarded-For`, and the API trusts that header only from the compose network, so each visitor keeps their own bucket. Server-side page renders send no such header and fall under the exemption for the web server's network | `api/security.py`, `frontend/src/app/api/v1/[...path]/route.ts`, `backend/Dockerfile` |
| Secrets | Settings read from environment; `SecretStr` for the database URL and the OpenAQ API key, so neither prints in logs or reprs. The key travels only in the `X-API-Key` header, never in a URL; error messages carry the path and status, never the key. A test checks the key never reaches logs, stdout, stored run errors or the settings repr. `.env` is git-ignored. The browser never calls a data provider | `config.py`, `sources/openaq_api.py`, `tests/test_live_ingest.py` |
| Least privilege | Docker services run as non-root (uid 10001 for the API, `node` for the web), read-only root file systems, `no-new-privileges`. The database and API have no published ports; the web app binds to 127.0.0.1 | Dockerfiles, `docker-compose.yml` |
| Outbound requests | Fixed hosts from configuration; no user-supplied URLs are fetched, so there is no SSRF surface | `sources/http.py` |
| Errors | Unhandled errors return a generic 500; stack traces stay in server logs | FastAPI defaults |
| Supply chain | Locked dependencies (`uv.lock`, `package-lock.json`). CI runs `pip-audit` and `npm audit`, and CodeQL scans Python and TypeScript on every push, pull request and weekly. GitHub Actions are pinned to commit hashes and use read-only `contents` permission and `persist-credentials: false`. Docker base images are pinned by digest. Dependabot proposes updates to actions, Python, npm and Docker weekly | `.github/workflows/ci.yml`, `.github/workflows/codeql.yml`, `.github/dependabot.yml`, Dockerfiles |

## NIST SSDF practices followed

| Practice | How |
|---|---|
| PO.1 Define security requirements | This file and the threat model |
| PS.1 Protect code | Branch protection is expected on the hosting side; no secrets in the repository |
| PS.2 Verify release integrity | Lockfiles with hashes; actions pinned by commit; base images pinned by digest |
| PW.4 Reuse well-secured software | Mainstream, maintained libraries only |
| PW.7, PW.8 Check and test code | CodeQL, Ruff with Bandit rules (`S`) over the whole backend, unit, integration, property and API tests, and a CI job that seeds a test database and runs the Playwright browser and axe accessibility tests |
| RV.1 Identify vulnerabilities | `pip-audit`, `npm audit` and CodeQL on every CI run; private advisories for reports |

## Last scan results (2026-12-23)

- `pip-audit`: one known vulnerability, CVE-2026-92786 (GHSA-fhjh-xqqj-cjf5) in LightGBM 4.7.0,
  with no fixed release. It needs a crafted text model file; QalaAir trains models in process and
  never loads a model file, so it cannot reach the faulty parser. CI ignores this one ID; remove
  the ignore when a fixed LightGBM is out.
- `npm audit --omit=dev`: 0 vulnerabilities.
- Ruff security rules: clean.
- Docker image scanning (for example Trivy or Grype) is not yet in CI, and the images have
  not been built yet. Add an image scan before the first deployment.

## Known gaps

- The rate limiter lives in process memory. With more than one API replica, move limiting to
  the reverse proxy or a shared store.
- No authentication. Every endpoint is public and read-only. Any future write endpoint needs
  authentication before it ships.
- TLS is expected at the reverse proxy; the compose file does not terminate TLS.
- No Docker image scan or SBOM yet.
- The web CSP still allows `'unsafe-inline'` for styles: React writes `style` attributes for
  chart and map sizes. Scripts need the nonce.
- Every page renders per request because the nonce changes each time, so pages are not cached.
