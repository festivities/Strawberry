#!/usr/bin/env pwsh
<#
.SYNOPSIS
    Strawberry quality gate: repo hygiene, Go format/vet/race-test/linux-cross-build, and web typecheck/test/build.
#>
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $repoRoot
try {
    Write-Host "==> [1/3] Repo hygiene check" -ForegroundColor Cyan
    & "$PSScriptRoot\check-repo.ps1"
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    if (Test-Path -LiteralPath (Join-Path $repoRoot 'go.mod')) {
        Write-Host "==> [2/3] Go format, vet, race tests, and Linux amd64 static build" -ForegroundColor Cyan
        $goDirs = @('cmd', 'internal') | Where-Object { Test-Path -LiteralPath (Join-Path $repoRoot $_) }
        if ($goDirs.Count -gt 0) {
            $unformatted = @(gofmt -l @goDirs)
            if ($unformatted.Count -gt 0) {
                Write-Host "gofmt failed on:" -ForegroundColor Red
                $unformatted | ForEach-Object { Write-Host "  $_" -ForegroundColor Red }
                exit 1
            }
        }

        go vet ./...
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

        go test -race -count=1 ./...
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

        $prevCGO = $env:CGO_ENABLED
        $prevGOOS = $env:GOOS
        $prevGOARCH = $env:GOARCH
        try {
            $env:CGO_ENABLED = '0'
            $env:GOOS = 'linux'
            $env:GOARCH = 'amd64'
            go build ./...
            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
        }
        finally {
            $env:CGO_ENABLED = $prevCGO
            $env:GOOS = $prevGOOS
            $env:GOARCH = $prevGOARCH
        }
        Write-Host "Go gate OK" -ForegroundColor Green
    } else {
        Write-Host "==> [2/3] Skipping Go gate (no go.mod yet)" -ForegroundColor Yellow
    }

    if (Test-Path -LiteralPath (Join-Path $repoRoot 'web\package.json')) {
        Write-Host "==> [3/3] Web typecheck, tests, and production bundle" -ForegroundColor Cyan
        npm --prefix web run typecheck
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

        npm --prefix web test
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

        npm --prefix web run build
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
        Write-Host "Web gate OK" -ForegroundColor Green
    } else {
        Write-Host "==> [3/3] Skipping Web gate (no web/package.json yet)" -ForegroundColor Yellow
    }

    Write-Host "ALL GATES PASSED" -ForegroundColor Green
}
finally {
    Pop-Location
}
