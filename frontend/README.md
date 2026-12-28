# QalaAir web app

The Next.js front end for QalaAir. Pages render on the server and read from the QalaAir API. The
browser never calls a data provider; it reaches the API only through two relayed paths (health and
the CSV download). Design rules and tokens are in [docs/DESIGN.md](../docs/DESIGN.md).

## Run it

The API must be running first (see the root [README](../README.md)).

macOS or Linux:

```bash
npm ci
QALAAIR_API_URL=http://127.0.0.1:8000 npm run dev
```

Windows PowerShell:

```powershell
npm ci
$env:QALAAIR_API_URL = "http://127.0.0.1:8000"
npm run dev
```

Open http://localhost:3000. English is at the root, Russian under `/ru`, Kazakh under `/kk`.
`npm run build` followed by `npm start` serves the production build. Both `dev` and `build` first
copy the MapLibre worker into `public/vendor/`.

Set `QALAAIR_SITE_URL` to the public address of the site so link previews
point at the right host.

## Check it

```bash
npm run lint
npx tsc --noEmit
npm run check:palette
```

`check:palette` reads the colour tokens from `src/app/globals.css`, prints contrast and colour
distance tables, and exits 1 if a token falls below the limits in DESIGN.md.

The browser tests in `e2e/` expect the synthetic data set from `backend/scripts/seed_e2e.py`, an
API backed by it, and a running production build:

```bash
E2E_BASE_URL=http://127.0.0.1:3000 npm run test:e2e
```

Each spec runs twice, at 1360 px and at 390 px. Set `PW_CHROMIUM_PATH` to use a Chromium build
other than the one Playwright installs. [docs/TESTING.md](../docs/TESTING.md) lists what each spec
covers.

## Layout

| Path | Contents |
|---|---|
| `src/app/[lang]/` | One folder per page; the layout, header, status line and footer |
| `src/app/api/v1/` | Relay for the two API paths the browser may call |
| `src/app/globals.css` | Design tokens and all styles |
| `src/proxy.ts` | Locale routing and the per-request Content Security Policy nonce |
| `src/i18n/` | One strings file per language: `en.ts`, `ru.ts`, `kk.ts` |
| `src/components/` | Charts, stripes, hour-by-month grid, map, tables, navigation |
| `src/content/about.ts` | The About text |
| `src/lib/` | API client and response types, date and number formatting |
| `public/` | Mark, link preview image, photo, `security.txt` |
| `scripts/` | Palette check and the link preview image renderer |
| `e2e/` | Playwright specs |
