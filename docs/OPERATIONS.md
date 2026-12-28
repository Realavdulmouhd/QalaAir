# Operations

How to run the hourly live job on a Windows PC with Task Scheduler. The job reads new readings
from the OpenAQ API v3 for every location in the station registry, stores them with the same
fields and quality rules as the archive, then tries to issue an operational forecast.

## What the job does

`backend/scripts/ingest-live.ps1` runs two commands from the `backend` folder:

1. `uv run qalaair ingest-live` reads each location's metadata and the readings since the
   newest stored one (at most 30 days back, `QALAAIR_LIVE_LOOKBACK_DAYS`). Rows already stored
   are skipped, so running it twice is safe. It waits out OpenAQ's rate limit (60 requests a
   minute) using the `x-ratelimit-reset` header, and gives up on a location after 5 tries.
2. `uv run qalaair issue-forecast` issues a forecast only if the newest valid reference reading
   is under 36 hours old. Otherwise it records that no forecast was issued and exits 0.

The script exits with the code of `ingest-live`:

| Code | Run status | Meaning |
|---|---|---|
| 0 | `succeeded` | Every location was read |
| 1 | `failed` | Nothing was read: no key, a refused key, or no connection |
| 2 | `partial` | Some locations failed; the rest were stored |

Task Scheduler shows this code as "Last Run Result" (0x0, 0x1 or 0x2).

The newest reference reading in the archive is from 14 November 2025. While the API returns
nothing newer for location 8876, the job stores no new reference rows and no forecast is
issued.

## Before you start

- The repository at `C:\qalaair`, with `uv sync` and `uv run alembic upgrade head` done in
  `C:\qalaair\backend` (see the root README).
- `backend\.env` with `QALAAIR_DATABASE_URL` pointing at your database.
- An OpenAQ API key from your OpenAQ account.

Every block below is one PowerShell 5.1 command. Run them in your own PowerShell window.

## 1. Store the key for your user

You type the key when PowerShell asks for it, so it stays out of the command history. It is
stored as a user environment variable, which Task Scheduler passes to tasks that run as you.

```powershell
[Environment]::SetEnvironmentVariable("QALAAIR_OPENAQ_API_KEY", (Read-Host "OpenAQ API key"), "User")
```

Open a new PowerShell window afterwards so it sees the variable.

## 2. Try the job once by hand

```powershell
Set-Location C:\qalaair\backend
```

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\ingest-live.ps1; $LASTEXITCODE
```

The last line printed is the exit code.

## 3. Register the hourly task

```powershell
$Action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument '-NoProfile -ExecutionPolicy Bypass -File "C:\qalaair\backend\scripts\ingest-live.ps1"' -WorkingDirectory "C:\qalaair\backend"
```

```powershell
$Trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).Date.AddHours((Get-Date).Hour + 1).AddMinutes(7) -RepetitionInterval (New-TimeSpan -Hours 1)
```

```powershell
$Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 30)
```

```powershell
Register-ScheduledTask -TaskName "QalaAir live ingest" -Action $Action -Trigger $Trigger -Settings $Settings -Description "Hourly OpenAQ read for QalaAir"
```

The task runs at 7 minutes past each hour, as your user, while you are signed in. To run it while
signed out, open the task in Task Scheduler and choose "Run whether user is logged on or not".

## 4. Check it

Run it now instead of waiting:

```powershell
Start-ScheduledTask -TaskName "QalaAir live ingest"
```

See the last result and the next run:

```powershell
Get-ScheduledTaskInfo -TaskName "QalaAir live ingest" | Select-Object LastRunTime, LastTaskResult, NextRunTime
```

## 5. Read the log

The script writes one file a month in `C:\qalaair\backend\logs\`, for example
`ingest-live-2026-12.log`. The folder is git-ignored.

```powershell
Get-Content -Path "C:\qalaair\backend\logs\ingest-live-$(Get-Date -Format yyyy-MM).log" -Tail 60
```

Each run in the file looks like this:

- `=== start 2026-12-23T11:07:02Z`
- one JSON line per event, for example `{"location": 8876, "inserted": 0, "event": "live_location_done", ...}`
  or `{"location": 8876, "error": "...", "event": "live_location_failed", ...}`;
- a JSON block with the run's `status` and row counts (`rows_read`, `rows_inserted`,
  `rows_duplicate`, `rows_rejected`, `files_failed`, `error`);
- a JSON block from `issue-forecast` with `"status": "stale"`, `"no_issue_day"` or `"issued"`;
- `=== end 2026-12-23T11:07:40Z exit 0`.

Find runs that did not succeed:

```powershell
Select-String -Path "C:\qalaair\backend\logs\ingest-live-*.log" -Pattern "=== end .* exit [12]|live_location_failed|QALAAIR_OPENAQ_API_KEY is not set|refused the key"
```

The key never appears in the log: it is sent only in a request header and is held as a secret
value in the settings, and a test checks that it does not reach logs, output or stored errors.

## 6. Stop or remove the task

```powershell
Disable-ScheduledTask -TaskName "QalaAir live ingest"
```

```powershell
Unregister-ScheduledTask -TaskName "QalaAir live ingest" -Confirm:$false
```

## Other hosts

On Linux or macOS the same two commands run from cron or a systemd timer, for example
`7 * * * * cd /srv/qalaair/backend && uv run qalaair ingest-live >> logs/ingest-live.log 2>&1`.
Exit codes are the same.
