# SPDX-License-Identifier: Apache-2.0
#requires -Version 7
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$OutputDirectory,
    [string]$Archive,
    [ValidateRange(2, 50)][int]$Repeats = 20,
    [switch]$ObserveCursorReposition
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
if (!$IsWindows) { throw 'The queued pointer check requires an interactive Windows session.' }
$checkout = Split-Path -Parent $PSScriptRoot
$paths = & git -C $checkout rev-parse --path-format=absolute --git-common-dir
if ($LASTEXITCODE) { throw 'Could not locate the main project checkout.' }
$project = Split-Path -Parent $paths
. (Join-Path $PSScriptRoot 'quota/desktop-gate.ps1')
$requireQuotaGate = Test-ChrovelleafQuotaState $project
if ($requireQuotaGate) {
    & node (Join-Path $PSScriptRoot 'quota/quota.mjs') gate $project
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
}

$run = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputDirectory)
if (Test-Path -LiteralPath $run) { throw 'Choose a new output directory.' }
$null = New-Item -ItemType Directory -Path $run
$requestedArchive = if ($Archive) { (Resolve-Path -LiteralPath $Archive).ProviderPath }
Push-Location -LiteralPath $checkout
try {
    $metadata = & cargo metadata --offline --locked --no-deps --format-version 1 | ConvertFrom-Json
    if ($LASTEXITCODE) { throw 'Could not resolve the stock package.' }
    $package = $metadata.packages | Where-Object name -eq 'chrovelleaf'
    $archiveRoot = "$($package.name)-$($package.version)"
    if (!$requestedArchive) {
        $packageTarget = Join-Path $run 'package-target'
        & cargo package --offline --locked --no-verify --target-dir $packageTarget
        if ($LASTEXITCODE) { throw 'Cargo could not package the current checkout.' }
        $requestedArchive = Join-Path $packageTarget "package/$archiveRoot.crate"
    }
    $retainedArchive = Join-Path $run "$archiveRoot.crate"
    Copy-Item -LiteralPath $requestedArchive -Destination $retainedArchive
    $auditPath = Join-Path $run 'archive-audit.json'
    & node tools/check-consumer-package.mjs --audit --archive $retainedArchive | Set-Content -LiteralPath $auditPath -Encoding utf8NoBOM
    if ($LASTEXITCODE) { throw 'The stock archive audit failed.' }
    $audit = Get-Content -LiteralPath $auditPath -Raw | ConvertFrom-Json

    & tar -xzf $retainedArchive -C $run
    if ($LASTEXITCODE) { throw 'Could not extract the audited archive.' }
    & node --input-type=module -e "import {stageFixture} from './tools/distribution/consumer.mjs'; stageFixture(process.cwd(), 'actions', process.argv[1], process.argv[2]);" $run $archiveRoot
    if ($LASTEXITCODE) { throw 'Could not stage the standalone action consumer.' }

    $stage = Join-Path $run 'fixture'
    $target = if ($env:CARGO_TARGET_DIR) {
        $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($env:CARGO_TARGET_DIR)
    } else {
        Join-Path $run 'client-target'
    }
    $cargoLog = Join-Path $run 'cargo.jsonl'
    & cargo build --offline --locked -j 2 --target-dir $target --manifest-path (Join-Path $stage 'Cargo.toml') --example link-windows-pointer --features windows-pointer-observer --message-format=json-render-diagnostics |
        Set-Content -LiteralPath $cargoLog -Encoding utf8NoBOM
    if ($LASTEXITCODE) { throw "Could not build the standalone observer. See $cargoLog." }

    $selected = @(Get-Content -LiteralPath $cargoLog | ForEach-Object { $_ | ConvertFrom-Json } |
        Where-Object { $_.reason -eq 'compiler-artifact' -and $_.target.name -eq 'link-windows-pointer' -and $_.executable })
    if ($selected.Count -ne 1) { throw 'Cargo did not identify one observer executable.' }
    $fixture = Join-Path $run 'link-windows-pointer.exe'
    Copy-Item -LiteralPath $selected[0].executable -Destination $fixture
    [ordered]@{
        packageRevision = $audit.sourceRevision
        archiveSha256 = $audit.sha256
        fixtureRevision = (& git rev-parse HEAD)
        executableSha256 = (Get-FileHash -LiteralPath $fixture).Hash.ToLowerInvariant()
        cargoLockSha256 = (Get-FileHash -LiteralPath (Join-Path $stage 'Cargo.lock')).Hash.ToLowerInvariant()
        windows = [Environment]::OSVersion.VersionString
    } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $run 'build-receipt.json') -Encoding utf8NoBOM

    $driver = Join-Path $PSScriptRoot 'link-windows-pointer/drive.ps1'
    $argsForDriver = @('-NoProfile', '-File', $driver, '-OutputDirectory', $run, '-Fixture', $fixture, '-Repeats', "$Repeats")
    if ($ObserveCursorReposition) { $argsForDriver += '-ObserveCursorReposition' }
    & (Join-Path $PSScriptRoot 'with-desktop.ps1') -Program (Get-Command pwsh).Source -ArgumentList $argsForDriver -RequireQuotaGate:$requireQuotaGate
    exit $LASTEXITCODE
} finally {
    Pop-Location
}
