# Third-party notices

QalaAir is licensed under the Apache License 2.0 (see `LICENSE`). It ships the following
material from other projects under their own licences.

## Almaty station candidate list

`backend/src/qalaair/ingest/almaty_candidates.json` is derived from `data/raw/almaty_sensors.csv`
in [Dimasena/almaty-air](https://github.com/Dimasena/almaty-air), used under the MIT License:

```
MIT License

Copyright (c) 2026 Almaty Air contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Photograph: Smog over Almaty

`frontend/public/photos/smog-over-almaty-1600.webp` and `smog-over-almaty-800.webp` are resized
copies of "Smog over Almaty.jpg" by Igors Jefimovs, taken 12 January 2014, from Wikimedia
Commons: https://commons.wikimedia.org/wiki/File:Smog_over_Almaty.jpg

It is licensed under the Creative Commons Attribution 3.0 Unported licence (CC BY 3.0):
https://creativecommons.org/licenses/by/3.0/

Changes: scaled to 1600 and 800 pixels wide, converted to WebP, and the embedded metadata
removed. Not cropped or recoloured. The History page credits it as "Smog over Almaty, 12 January
2014. Photo: Igors Jefimovs, CC BY 3.0, via Wikimedia Commons", linked to the file page and the
licence.

## Fonts: IBM Plex Sans and IBM Plex Mono

`frontend/public/fonts/ibm-plex-sans-var.woff2`, `ibm-plex-mono-400.woff2` and
`ibm-plex-mono-500.woff2` are IBM Plex, Copyright © 2017 IBM Corp. with Reserved Font Name
"Plex", under the SIL Open Font License 1.1. The full licence is in
`frontend/public/fonts/OFL.txt`. Project page: https://github.com/IBM/plex. The logo's wordmark
is the word "QalaAir" drawn as outlines from IBM Plex Sans; no font file is embedded in it.

## Basemap

The map loads its basemap at run time from OpenFreeMap (https://openfreemap.org), styles
"positron" and "dark". The map data is © OpenStreetMap contributors under the Open Database
License (https://www.openstreetmap.org/copyright), with OpenMapTiles schema; the map shows this
attribution in its corner. No tiles are stored in this repository.

## Libraries bundled in the web app

Apache ECharts (Apache License 2.0), MapLibre GL JS (BSD 3-Clause), Lucide icons (ISC) and
Next.js and React (MIT) are installed from npm at the versions pinned in
`frontend/package-lock.json`. Their licence texts ship inside each package.
