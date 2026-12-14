# Runs on this Windows PC (in India, so data.gov.in accepts the connection),
# fetches today's mandi rates and pushes them to GitHub for the Kisan Setu app.
# Started by the Windows scheduled task "Kisan Setu mandi rates".
# The API key is read from %USERPROFILE%\.kisan-setu-mandi-key (never committed).

$ErrorActionPreference = 'Continue'
$repo = $PSScriptRoot
$keyFile = Join-Path $env:USERPROFILE '.kisan-setu-mandi-key'
$logDir = Join-Path $repo 'logs'
New-Item -ItemType Directory -Force $logDir | Out-Null
$log = Join-Path $logDir 'run.log'

function Write-Log($msg) {
  "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $msg" | Out-File -Append -Encoding utf8 $log
}

# Keep the log short.
if ((Test-Path $log) -and (Get-Item $log).Length -gt 200KB) {
  Get-Content $log -Tail 300 | Set-Content -Encoding utf8 $log
}

try {
  Set-Location $repo
  if (-not (Test-Path $keyFile)) { throw "Key file missing: $keyFile" }
  $env:DATA_GOV_IN_API_KEY = (Get-Content -Raw $keyFile).Trim()

  # data/ is rebuilt on every run, so drop any leftovers before pulling.
  git checkout --quiet -- data 2>&1 | Out-Null
  git clean --quiet -fd data 2>&1 | Out-Null
  git pull --quiet --rebase 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "git pull failed" }

  $out = & node scripts/fetch-rates.mjs 2>&1 | ForEach-Object { "$_" }
  $code = $LASTEXITCODE
  Write-Log (($out | Select-Object -Last 3) -join ' | ')
  if ($code -ne 0) { throw "fetch failed (exit $code)" }

  git add -A data
  git diff --cached --quiet
  if ($LASTEXITCODE -eq 0) { Write-Log 'No change in rates'; exit 0 }

  git commit --quiet -m "Update mandi rates $(Get-Date -Format 'yyyy-MM-dd HH:mm') IST"
  git push --quiet 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "git push failed" }
  Write-Log 'Pushed new rates'
}
catch {
  Write-Log "ERROR: $($_.Exception.Message)"
  exit 1
}
finally {
  Remove-Item Env:\DATA_GOV_IN_API_KEY -ErrorAction SilentlyContinue
}

