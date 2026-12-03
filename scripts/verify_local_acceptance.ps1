<#
.SYNOPSIS
    EduFlow 2.0 — Safe, read-only local preflight check for acceptance testing.
.DESCRIPTION
    Checks local tool prerequisites (Python venv, Node/npm, Chrome, PostgreSQL port/psql,
    Docker/Compose) and verifies presence of required .env keys WITHOUT printing any secret values.
    Prints exact commands to run backend, frontend, ML, and Playwright E2E test suites.
#>
[CmdletBinding()]
param(
    [switch]$Strict
)

$ErrorActionPreference = 'Continue'
$RepoRoot = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path (Join-Path $RepoRoot 'backend'))) {
    $RepoRoot = (Get-Location).Path
}

$script:BlockedCount = 0
$script:WarnCount = 0

function Write-Section([string]$Title) {
    Write-Host ""
    Write-Host "=== $Title ===" -ForegroundColor Cyan
}

function Write-Status([string]$Label, [string]$State, [string]$Detail = "") {
    $color = switch ($State) {
        'PASS'    { 'Green' }
        'WARN'    { 'Yellow'; $script:WarnCount++ }
        'BLOCKED' { 'Red';    $script:BlockedCount++ }
        default   { 'Gray' }
    }
    $suffix = if ($Detail) { " — $Detail" } else { "" }
    Write-Host ("[{0}] {1}{2}" -f $State, $Label, $suffix) -ForegroundColor $color
}

function Get-EnvKeyStatus([string]$FilePath) {
    $map = @{}
    if (-not (Test-Path $FilePath)) {
        return $map
    }
    foreach ($line in (Get-Content -Path $FilePath -ErrorAction SilentlyContinue)) {
        if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$') {
            $key = $Matches[1].Trim()
            $val = $Matches[2].Trim()
            # Never store or echo the secret value; only record whether it is non-empty.
            $map[$key] = ($val.Length -gt 0)
        }
    }
    return $map
}

Write-Host "EduFlow 2.0 Local Acceptance Preflight (Read-Only)" -ForegroundColor White
Write-Host "Repository Root: $RepoRoot"

# 1. Python Virtual Environment
Write-Section "1. Python Virtual Environment"
$VenvPython = Join-Path $RepoRoot 'backend\.venv_new\Scripts\python.exe'
if (Test-Path $VenvPython) {
    $pyVer = (& $VenvPython --version 2>&1) -join ' '
    Write-Status "backend\.venv_new" "PASS" $pyVer
} else {
    Write-Status "backend\.venv_new" "BLOCKED" "Missing $VenvPython"
}

# 2. Node.js, npm, and Chrome
Write-Section "2. Node.js, npm, and Google Chrome"
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if ($nodeCmd) {
    $nodeVer = (& node --version 2>&1) -join ' '
    Write-Status "Node.js" "PASS" $nodeVer
} else {
    Write-Status "Node.js" "BLOCKED" "node CLI not found on PATH"
}

$npmCmd = Get-Command npm.cmd -ErrorAction SilentlyContinue
if (-not $npmCmd) { $npmCmd = Get-Command npm -ErrorAction SilentlyContinue }
if ($npmCmd) {
    $npmVer = (& $npmCmd.Source --version 2>&1) -join ' '
    Write-Status "npm" "PASS" $npmVer
} else {
    Write-Status "npm" "BLOCKED" "npm CLI not found on PATH"
}

$ChromePath = "C:\Program Files\Google\Chrome\Application\chrome.exe"
if (Test-Path $ChromePath) {
    Write-Status "Google Chrome" "PASS" $ChromePath
} else {
    $chromeCmd = Get-Command chrome -ErrorAction SilentlyContinue
    if ($chromeCmd) {
        Write-Status "Google Chrome" "PASS" $chromeCmd.Source
    } else {
        Write-Status "Google Chrome" "BLOCKED" "Not found at $ChromePath or PATH"
    }
}

# 3. PostgreSQL Connectivity & psql CLI
Write-Section "3. PostgreSQL Connectivity & CLI"
$psqlCmd = Get-Command psql -ErrorAction SilentlyContinue
if ($psqlCmd) {
    $psqlVer = (& $psqlCmd.Source --version 2>&1) -join ' '
    Write-Status "psql CLI" "PASS" $psqlVer
} else {
    Write-Status "psql CLI" "WARN" "psql not found on PATH (Python psycopg/alembic still works if port 5432 is open)"
}

$pgClient = $null
try {
    $pgClient = New-Object System.Net.Sockets.TcpClient
    $async = $pgClient.BeginConnect('127.0.0.1', 5432, $null, $null)
    $connected = $async.AsyncWaitHandle.WaitOne(1000, $false)
    if ($connected -and $pgClient.Connected) {
        $pgClient.EndConnect($async)
        Write-Status "PostgreSQL TCP 127.0.0.1:5432" "PASS" "Port is open and accepting connections"
    } else {
        Write-Status "PostgreSQL TCP 127.0.0.1:5432" "WARN" "Port 5432 unreachable (unit tests using SQLite still run; PG migration tests require 5432)"
    }
} catch {
    Write-Status "PostgreSQL TCP 127.0.0.1:5432" "WARN" "Connection check failed"
} finally {
    if ($pgClient) { $pgClient.Dispose() }
}

# 4. Docker & Compose Availability
Write-Section "4. Docker & Compose Availability"
$dockerCmd = Get-Command docker -ErrorAction SilentlyContinue
if ($dockerCmd) {
    $dockerVer = (& docker --version 2>&1) -join ' '
    Write-Status "Docker CLI" "PASS" $dockerVer
    try {
        $composeVer = (& docker compose version 2>&1) -join ' '
        if ($LASTEXITCODE -eq 0) {
            Write-Status "Docker Compose v2" "PASS" $composeVer
        } else {
            Write-Status "Docker Compose v2" "BLOCKED" "docker compose subcommand failed"
        }
    } catch {
        Write-Status "Docker Compose v2" "BLOCKED" "Unable to query docker compose"
    }
} else {
    Write-Status "Docker CLI" "BLOCKED" "docker not found on PATH (Category 4 container acceptance blocked on this host)"
}

# 5. Environment Keys Check (Names & Presence Only — NEVER Print Values)
Write-Section "5. Environment Key Presence (Values Redacted)"
$rootEnvPath     = Join-Path $RepoRoot '.env'
$backendEnvPath  = Join-Path $RepoRoot 'backend\.env'
$frontendEnvPath = Join-Path $RepoRoot 'frontend\.env'

$rootKeys     = Get-EnvKeyStatus $rootEnvPath
$backendKeys  = Get-EnvKeyStatus $backendEnvPath
$frontendKeys = Get-EnvKeyStatus $frontendEnvPath

Write-Status ".env"          $(if (Test-Path $rootEnvPath)     { 'PASS' } else { 'WARN' }) $(if (Test-Path $rootEnvPath)     { "$($rootKeys.Count) keys defined" } else { 'Not found' })
Write-Status "backend\.env"  $(if (Test-Path $backendEnvPath)  { 'PASS' } else { 'WARN' }) $(if (Test-Path $backendEnvPath)  { "$($backendKeys.Count) keys defined" } else { 'Not found' })
Write-Status "frontend\.env" $(if (Test-Path $frontendEnvPath) { 'PASS' } else { 'WARN' }) $(if (Test-Path $frontendEnvPath) { "$($frontendKeys.Count) keys defined" } else { 'Not found' })

$requiredBackendKeys = @(
    'SECRET_KEY',
    'ALGORITHM',
    'ACCESS_TOKEN_EXPIRE_MINUTES',
    'DATABASE_URL',
    'REDIS_URL',
    'GEMINI_API_KEY',
    'GEMINI_MODEL',
    'FIREBASE_PROJECT_ID'
)
foreach ($k in $requiredBackendKeys) {
    $hasBackend = $backendKeys.ContainsKey($k) -and $backendKeys[$k]
    $hasRoot    = $rootKeys.ContainsKey($k) -and $rootKeys[$k]
    if ($hasBackend -or $hasRoot) {
        $src = if ($hasBackend -and $hasRoot) { 'backend\.env + .env' } elseif ($hasBackend) { 'backend\.env' } else { '.env' }
        Write-Status "Key $k" "PASS" "SET (non-empty) in $src"
    } elseif ($backendKeys.ContainsKey($k) -or $rootKeys.ContainsKey($k)) {
        Write-Status "Key $k" "WARN" "Present but EMPTY"
    } else {
        Write-Status "Key $k" "WARN" "MISSING from backend\.env and .env"
    }
}

$optionalZoomKeys = @('ZOOM_ACCOUNT_ID', 'ZOOM_CLIENT_ID', 'ZOOM_CLIENT_SECRET', 'ZOOM_SDK_KEY', 'ZOOM_SDK_SECRET')
$zoomSetCount = 0
foreach ($k in $optionalZoomKeys) {
    if (($backendKeys.ContainsKey($k) -and $backendKeys[$k]) -or ($rootKeys.ContainsKey($k) -and $rootKeys[$k])) {
        $zoomSetCount++
    }
}
if ($zoomSetCount -eq $optionalZoomKeys.Count) {
    Write-Status "Zoom S2S/SDK Keys" "PASS" "All $($optionalZoomKeys.Count) keys SET"
} else {
    Write-Status "Zoom S2S/SDK Keys" "WARN" "$zoomSetCount/$($optionalZoomKeys.Count) keys set (native WebRTC active; live Zoom S2S acceptance blocked)"
}

$requiredFrontendKeys = @('VITE_API_URL', 'VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_AUTH_DOMAIN', 'VITE_FIREBASE_PROJECT_ID')
foreach ($k in $requiredFrontendKeys) {
    $hasFe   = $frontendKeys.ContainsKey($k) -and $frontendKeys[$k]
    $hasRoot = $rootKeys.ContainsKey($k) -and $rootKeys[$k]
    if ($hasFe -or $hasRoot) {
        Write-Status "Key $k" "PASS" "SET (non-empty)"
    } else {
        Write-Status "Key $k" "WARN" "MISSING or EMPTY in frontend\.env / .env"
    }
}

# 6. Exact Verification Commands
Write-Section "6. Exact Local Verification Commands"
Write-Host @"
# Backend Full Pytest Suite (run from backend/)
cd "$RepoRoot\backend"
.\.venv_new\Scripts\python.exe -m pytest tests -q

# PostgreSQL Migration Data Preservation (requires PostgreSQL on 5432, run from backend/)
cd "$RepoRoot\backend"
.\.venv_new\Scripts\python.exe -m pytest tests/test_legacy_integrated_migration_data_preservation.py -q

# ML AffectNet ONNX Validation (run from backend/)
cd "$RepoRoot\backend"
.\.venv_new\Scripts\python.exe -m pytest ..\ml\tests\test_affectnet_validation.py -q

# Frontend Typecheck, Lint, Unit Tests, and Build (run from frontend/)
cd "$RepoRoot\frontend"
.\node_modules\.bin\tsc.cmd --noEmit
npm.cmd run lint
npm.cmd test
npm.cmd run build

# Playwright E2E Suite (run from frontend/)
cd "$RepoRoot\frontend"
npm.cmd run test:e2e
"@

Write-Section "Summary"
Write-Host "Blocked items: $script:BlockedCount | Warnings: $script:WarnCount"
if ($Strict -and $script:BlockedCount -gt 0) {
    exit 1
}
exit 0
