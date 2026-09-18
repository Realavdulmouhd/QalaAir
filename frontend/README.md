# QalaAir web app

The Next.js front end for QalaAir. Pages render on the server and read from the QalaAir API;
the browser never calls a data provider directly. Design rules are in
[docs/DESIGN.md](../docs/DESIGN.md).

## Run it

The API must be running first (see the root [README](../README.md)).

```bash
npm ci
QALAAIR_API_URL=http://127.0.0.1:8000 npm run dev
```

Open http://localhost:3000. `npm run build` followed by `npm start` serves the production build.
Both `dev` and `build` first copy the MapLibre worker into `public/vendor/`.

## Check it

```bash
npm run lint
npx tsc --noEmit
```

The browser tests in `e2e/` expect the synthetic data set from `backend/scripts/seed_e2e.py`, an
API backed by it, and a running production build:

```bash
E2E_BASE_URL=http://127.0.0.1:3000 npm run test:e2e
```

Set `PW_CHROMIUM_PATH` to use a Chromium build other than the one Playwright installs.
[docs/TESTING.md](../docs/TESTING.md) lists what each spec covers.

## Layout

| Path | Contents |
|---|---|
| `src/app/` | One folder per page, plus the layout and `globals.css` with the design tokens |
| `src/components/` | Time chart, station map, navigation and small shared parts |
| `src/lib/` | API client and response types, date and number formatting |
| `public/fonts/` | IBM Plex Sans and Plex Mono, served by the app, with their licence (`OFL.txt`) |
| `e2e/` | Playwright specs: pages and accessibility, map, charts, layout |
