# Security policy

## Reporting a vulnerability

Report it privately through GitHub:
https://github.com/Realavdulmouhd/QalaAir/security/advisories/new

Please do not open a public issue, pull request or discussion for a problem that is not fixed yet.
Include what you found, where (file, endpoint or page), how to reproduce it, and what an attacker
could do with it. Once a fix is out, the advisory is
published and you are credited unless you ask not to be.

The same address is in `/.well-known/security.txt` on the web app.

## Scope

In scope:

- the code in this repository: the API (`backend/`), the web app (`frontend/`), the Docker and
  CI files;
- a deployment built from it, when you test only your own copy.

Out of scope:

- the data itself: OpenAQ, AirNow, NOAA and other providers own their measurements; report
  data errors to them, or open a normal issue if QalaAir shows a value wrongly;
- third-party services (OpenAQ, OpenFreeMap tiles, GitHub);
- denial of service by volume, social engineering, and findings that need a compromised
  machine or browser.

Do not test against a deployment you do not run yourself.

## Supported versions

Only the latest commit on `main` gets fixes.

Controls and known gaps are listed in [docs/SECURITY.md](docs/SECURITY.md); threats in
[docs/THREAT_MODEL.md](docs/THREAT_MODEL.md).
