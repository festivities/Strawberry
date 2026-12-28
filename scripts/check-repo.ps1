#!/usr/bin/env pwsh
<#
.SYNOPSIS
    Strawberry repository hygiene & clean-room compliance checker.
    Fails if any tracked or staged file violates clean-room, secret, or binary rules.
#>
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $repoRoot
try {
    $failures = [System.Collections.Generic.List[string]]::new()

    # 1. Verify .opencode/line-play-artifacts remains ignored by git
    git check-ignore -q ".opencode/line-play-artifacts" 2>$null
    if ($LASTEXITCODE -ne 0) {
        $failures.Add("CRITICAL: .opencode/line-play-artifacts is NOT git-ignored!")
    }

    # Gather tracked + staged files (excluding deletions)
    $tracked = @(git ls-files)
    $staged  = @(git diff --cached --name-only --diff-filter=ACMR)
    $allFiles = @($tracked + $staged | Where-Object { $_ -and $_.Trim() -ne '' } | Sort-Object -Unique)

    $forbiddenExtensions = @(
        '.apk', '.xapk', '.apks', '.aab', '.dex', '.odex', '.vdex', '.oat', '.art',
        '.so', '.ipa', '.dylib',
        '.avb', '.avc', '.awd', '.awc', '.ast', '.mworld', '.mworldpack', '.aniproj',
        '.i64', '.idb', '.id0', '.id1', '.id2', '.nam', '.til',
        '.keystore', '.jks', '.p12', '.pfx', '.pem', '.key', '.secret',
        '.pcap', '.pcapng', '.exe', '.dll', '.sqlite', '.db',
        # Pictures, sounds, fonts, layouts and archives: the operator brings the game's own, so none belongs here (owner's
        # rule, .agents/AGENTS.md). Strawberry's few drawings are SVG inside its CSS.
        '.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.bmp', '.ico', '.svg', '.pvr', '.ktx', '.astc', '.psd',
        '.ogg', '.mp3', '.wav', '.m4a', '.aac', '.opus', '.flac', '.mp4', '.webm', '.mov',
        '.ttf', '.otf', '.woff', '.woff2', '.eot', '.fnt',
        '.plist', '.artsitem', '.bin', '.dat', '.zip', '.7z', '.rar', '.tar', '.gz'
    )

    $forbiddenPathRegexes = @(
        '(^|/)\.opencode/',
        '(^|/)secrets/',
        '(^|/)Payload/',
        '\.app/',
        '(^|/)\.env($|\.)',
        '\.local\.(json|toml|yaml|yml)$',
        '(^|/)strawberry\.local\.',
        'sessions\.json',
        '(^|/)node_modules/',
        '(^|/)web/dist/'
    )

    $secretContentRegexes = @(
        @{ Name = 'Embedded picture, sound or font'; Pattern = 'data:(image/(?!svg)|audio/|video/|font/|application/(octet-stream|font))' },
        @{ Name = 'Private key PEM block'; Pattern = '-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----' },
        @{ Name = 'Hex-Rays raw dump header'; Pattern = '//-----\s*\([0-9A-Fa-f]{8,16}\)' },
        @{ Name = 'Hex-Rays stack warning'; Pattern = '// positive sp value has been detected' },
        @{ Name = 'Embedded Discord bot/OAuth secret'; Pattern = '(?i)discord[_-]?client[_-]?secret\s*[:=]\s*["'']?[A-Za-z0-9._-]{20,}' }
    )

    $maxBytes = 2 * 1024 * 1024 # 2 MiB guard against accidental binaries/assets

    foreach ($rel in $allFiles) {
        $norm = $rel -replace '\\', '/'
        $ext = [System.IO.Path]::GetExtension($norm).ToLowerInvariant()

        if ($forbiddenExtensions -contains $ext) {
            $failures.Add("Forbidden file extension: $norm")
        }

        foreach ($rx in $forbiddenPathRegexes) {
            if ($norm -match $rx) {
                $failures.Add("Forbidden path ($rx): $norm")
            }
        }

        $full = Join-Path $repoRoot $rel
        if (-not (Test-Path -LiteralPath $full -PathType Leaf)) {
            continue
        }

        $info = Get-Item -LiteralPath $full
        if ($info.Length -gt $maxBytes) {
            $failures.Add("File exceeds 2 MiB guard ($($info.Length) bytes): $norm")
        }

        # Skip self when scanning content signatures
        if ($norm -eq 'scripts/check-repo.ps1') {
            continue
        }

        # Scan text-sized files for secret/dump markers
        if ($info.Length -le $maxBytes) {
            $bytes = [System.IO.File]::ReadAllBytes($full)
            $isBinary = $false
            $probeLen = [Math]::Min($bytes.Length, 4096)
            for ($i = 0; $i -lt $probeLen; $i++) {
                if ($bytes[$i] -eq 0) {
                    $isBinary = $true
                    break
                }
            }
            if ($isBinary) {
                $failures.Add("Binary file: $norm")
            }
            else {
                $text = [System.Text.Encoding]::UTF8.GetString($bytes)
                foreach ($rule in $secretContentRegexes) {
                    if ($text -match $rule.Pattern) {
                        $failures.Add("Forbidden content ($($rule.Name)): $norm")
                    }
                }
            }
        }
    }

    if ($failures.Count -gt 0) {
        Write-Host "check-repo FAILED ($($failures.Count) issue(s)):" -ForegroundColor Red
        foreach ($f in $failures) {
            Write-Host "  - $f" -ForegroundColor Red
        }
        exit 1
    }

    Write-Host "check-repo OK ($($allFiles.Count) tracked/staged files checked)" -ForegroundColor Green
}
finally {
    Pop-Location
}
