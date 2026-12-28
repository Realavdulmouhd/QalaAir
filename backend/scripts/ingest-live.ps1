# Hourly job for Windows Task Scheduler: read new OpenAQ readings, then try to issue a forecast.
# Writes to backend\logs\ingest-live-YYYY-MM.log and exits with the code of `qalaair ingest-live`
# (0 succeeded, 1 failed, 2 partial). See docs/OPERATIONS.md.
$ErrorActionPreference = "Stop"
$Backend = Split-Path -Parent $PSScriptRoot
$LogDir = Join-Path $Backend "logs"
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
$Log = Join-Path $LogDir ("ingest-live-{0:yyyy-MM}.log" -f (Get-Date))
$Uv = (Get-Command uv).Source
$env:PYTHONUTF8 = "1"
Set-Location $Backend

Add-Content -Path $Log -Encoding ASCII -Value ("=== start {0:yyyy-MM-ddTHH:mm:ssZ}" -f (Get-Date).ToUniversalTime())
cmd /c "`"$Uv`" run qalaair ingest-live >> `"$Log`" 2>&1"
$Code = $LASTEXITCODE
cmd /c "`"$Uv`" run qalaair issue-forecast >> `"$Log`" 2>&1"
Add-Content -Path $Log -Encoding ASCII -Value ("=== end {0:yyyy-MM-ddTHH:mm:ssZ} exit {1}" -f (Get-Date).ToUniversalTime(), $Code)
exit $Code
