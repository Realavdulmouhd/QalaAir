# Security

QalaAir serves public data, read-only, with no accounts. The main risks are abuse of the API,
a compromised dependency, leaked credentials for data providers, and a page that shows wrong
data as if it were right. The last one is covered in [DATA_QUALITY.md](DATA_QUALITY.md); this
file covers the rest. Threats are listed in [THREAT_MODEL.md](THREAT_MODEL.md).

## Reporting a vulnerability

Open a private security advisory on the repository, or write to the maintainers. Do not file a
public issue for an unfixed vulnerability.

## Controls in place

Mapped to OWASP ASVS 5.0.0 chapter names where they apply.

| Area | Control | Where |
|---|---|---|
| Input validation | Every query parameter is typed by Pydantic/FastAPI: literals for enums, bounded integers, regex for `method` (`^[a-z0-9_]{1,32}$`), date ranges capped at 62 days hourly and about 3 years daily. Invalid input gets 422 | `api/app.py` |
| Injection | All SQL uses bound parameters. One f-string interpolates `date_trunc` precision from a `Literal["hour","day"]`, never from raw input | `api/app.py` |
| Output | API returns JSON only. The web app escapes all values; map popups are built with escaped text | `StationMap.tsx` |
| API headers | `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `CORP: same-site`, `CSP: default-src 'none'; frame-ancestors 'none'` on every reply, 429s included. Health checks and error replies are `Cache-Control: no-store`; data replies may be cached for 60 seconds | `api/security.py` |
| Web headers | CSP limiting scripts, styles, fonts and images to self plus the basemap host, `nosniff`, `Permissions-Policy` denying camera, microphone and geolocation; `X-Powered-By` removed | `frontend/next.config.ts` |
| CORS | GET only, origins from configuration | `api/app.py` |
| Rate limiting | Token bucket per client IP, 120 requests a minute by default, 429 with `Retry-After`. The web server's network is exempt because it relays every visitor; rate-limit visitors at the reverse proxy | `api/security.py`, `docker-compose.yml` |
| Secrets | Settings read from environment; `SecretStr` for the database URL so it never prints in logs or reprs. `.env` is git-ignored. Provider keys stay on the server: the browser never calls a data provider or the API | `config.py`, `lib/api.ts` (`server-only`) |
| Least privilege | Containers run as non-root (uid 10001 for the API, `node` for the web), read-only root file systems, `no-new-privileges`. The database and API have no published ports; the web app binds to 127.0.0.1 | Dockerfiles, `docker-compose.yml` |
| Outbound requests | Fixed hosts from configuration; no user-supplied URLs are fetched, so there is no SSRF surface | `sources/http.py` |
| Errors | Unhandled errors return a generic 500; stack traces stay in server logs | FastAPI defaults |
| Supply chain | Locked dependencies (`uv.lock`, `package-lock.json`). CI runs `pip-audit` and `npm audit`. GitHub Actions are pinned to commit hashes and use read-only `contents` permission and `persist-credentials: false`. Docker base images are pinned by digest. Dependabot proposes updates to actions, Python, npm and Docker weekly | `.github/workflows/ci.yml`, `.github/dependabot.yml`, Dockerfiles |

## NIST SSDF practices followed

| Practice | How |
|---|---|
| PO.1 Define security requirements | This file and the threat model |
| PS.1 Protect code | Branch protection and review are expected on the hosting side; no secrets in the repository |
| PS.2 Verify release integrity | Lockfiles with hashes; actions pinned by commit; base images pinned by digest |
| PW.4 Reuse well-secured software | Mainstream, maintained libraries only |
| PW.7 Review code / PW.8 Test | Ruff with Bandit rules (`S`) over the whole backend, unit, integration, property and API tests, and a CI job that seeds a test database and runs the Playwright browser and axe accessibility tests |
| RV.1 Identify vulnerabilities | `pip-audit`, `npm audit` on every CI run |

## Last scan results (2026-12-17)

- `pip-audit`: no known vulnerabilities.
- `npm audit --omit=dev`: 0 vulnerabilities.
- Ruff security rules: clean.
- Container image scanning (for example Trivy or Grype) is not yet in CI, and the images have
  not been built yet. Add an image scan before the first deployment.

## Known gaps

- The rate limiter lives in process memory. With more than one API replica, move limiting to
  the reverse proxy or a shared store.
- No authentication. Every endpoint is public and read-only. Any future write endpoint needs
  authentication before it ships.
- TLS is expected at the reverse proxy; the compose file does not terminate TLS.
- No container image scan or SBOM yet.
- The web CSP allows `'unsafe-inline'` scripts and styles because Next.js injects inline
  bootstrap scripts. A nonce-based CSP through middleware would remove that.

