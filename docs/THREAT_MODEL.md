# Threat model

Method: STRIDE over the data-flow diagram below. Checked against the code in this repository on
2026-12-23.

## Assets

1. Integrity of stored measurements and of what the app shows as measured.
2. Availability of the public site and API.
3. Provider credentials (the OpenAQ API key) and the database password.
4. The host machines and CI pipeline.

No personal data is held.

## Trust boundaries

```mermaid
flowchart LR
    U[Visitor browser] -- "B1: internet" --> RP[Reverse proxy, TLS]
    RP --> W[Next.js server]
    W -- "B2: internal network" --> A[FastAPI]
    A --> D[(PostgreSQL)]
    J[Ingestion CLI] --> D
    J -- "B3: outbound HTTPS" --> S[(S3 archives / provider APIs)]
    T[Basemap tiles] -. "B4: browser fetch" .-> U
```

## Threats and responses

| # | Boundary | STRIDE | Threat | Response | State |
|---|---|---|---|---|---|
| 1 | B1 | Denial of service | Flood of page requests exhausts the API or database | Rate limit at reverse proxy (to set up); API limiter for direct callers; bounded date ranges and `limit ≤ 500`; heavy listings read a materialized view | Partly in place |
| 2 | B1 | Tampering | SQL injection through query parameters | Typed and bounded parameters; bound SQL parameters; tests send injection strings and expect 422 | In place |
| 3 | B1 | Information disclosure | Stack traces or settings leak in errors | Generic 500s; `SecretStr` for secrets | In place |
| 4 | B1 | Tampering | Stored XSS through a station name from a provider file shown in a popup or page | React escapes text; map popups escape every field | In place |
| 5 | B1 | Spoofing | Clickjacking or framing the site to misrepresent it | `frame-ancestors 'none'`, `X-Frame-Options: DENY` | In place |
| 6 | B3 | Tampering | A provider file is altered or wrong (bad units, impossible values, wrong coordinates) | HTTPS only; unit normalisation with rejection; physical ceilings; fault-day rule; study-area check on coordinates; raw values kept for audit | In place |
| 7 | B3 | Spoofing | Third-party station list names a wrong provider or location | Each candidate checked against archive coordinates; providers marked unverified until the OpenAQ API metadata confirms them | In place |
| 8 | B3 | Denial of service | Provider outage or throttling stalls ingestion | Retries with backoff on 408/425/429/5xx; the live client waits out OpenAQ's `x-ratelimit-reset`; failed files and locations counted; run marked `partial`; UI shows data age | In place |
| 9 | B2 | Information disclosure | Provider API key reaches the browser, a log or a URL | Key only in the CLI environment as `SecretStr`; sent only in a header; a test checks logs, stdout, stored errors and reprs; web data layer is `server-only`; browser never calls providers | In place |
| 10 | B2 | Elevation of privilege | Escape from a Docker service or write to its image | Non-root users, read-only root FS, `no-new-privileges`, no published DB/API ports | In place (images not yet built and scanned) |
| 11 | CI | Tampering | Malicious dependency update or unsafe code pattern | Lockfiles; `pip-audit`, `npm audit` and CodeQL in CI; read-only workflow token | In place; add image scan and SBOM |
| 12 | CI | Information disclosure | Workflow token reused by a step | `persist-credentials: false`; `contents: read` | In place |
| 13 | B4 | Information disclosure | Basemap host sees visitor IPs and viewed areas | Disclosed here; self-hosting tiles removes it | Accepted for now |
| 14 | All | Repudiation | Cannot tell which run wrote a bad value | `ingestion_run_id` on each row; run counters; raw values | In place |
| 15 | Product | Tampering of meaning | Stale or estimated data shown as current or measured | Freshness tags and a dated status line on every page; no forecast issued from input over 36 hours old; modelled values in a dashed frame; measured and missing kept apart | In place |
| 16 | B1 | Tampering | Script injection runs in the page | Nonce-based CSP with `'strict-dynamic'` and no `'unsafe-inline'` for scripts; React escaping | In place |
| 17 | B1 | Tampering | A downloaded CSV runs a formula when opened in a spreadsheet | Cells starting with `=`, `+`, `-`, `@`, tab or carriage return get a leading `'`; tested per character | In place |

## Out of scope

Physical access to hosts; attacks on upstream providers' own systems; the visitor's browser.

## When to update this model

Adding authentication or any write endpoint, adding a new data provider, exposing the API
directly to the internet, or running more than one API replica.
