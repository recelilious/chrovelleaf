# SPDX-License-Identifier: Apache-2.0
#requires -Version 7
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Archive,
    [Parameter(Mandatory)][string]$OutputDirectory,
    [ValidateRange(1, 5)][int]$Repeats = 2,
    [switch]$BridgeCaptureLoss,
    [switch]$WindowsHost,
    [switch]$CrossProcess
)

$ErrorActionPreference = 'Stop'
if ($WindowsHost) { $BridgeCaptureLoss = $true }
if (!$IsWindows) { throw 'Queued Win32 input requires Windows.' }
$checkout = Split-Path -Parent $PSScriptRoot
$common = git -C $checkout rev-parse --path-format=absolute --git-common-dir
if ($LASTEXITCODE) { throw 'Could not resolve the main checkout.' }
$project = Split-Path -Parent $common
. (Join-Path $PSScriptRoot 'quota/desktop-gate.ps1')
$requiresGate = Test-ChrovelleafQuotaState $project
if ($requiresGate) {
    & node (Join-Path $PSScriptRoot 'quota/quota.mjs') gate $project
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
}
$archivePath = (Resolve-Path -LiteralPath $Archive).Path
$run = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputDirectory)
if (Test-Path -LiteralPath $run) { throw 'Choose a new evidence directory.' }
$null = New-Item -ItemType Directory -Path $run
Push-Location -LiteralPath $checkout
try {
    $archiveName = [IO.Path]::GetFileName($archivePath)
    $archiveRoot = [IO.Path]::GetFileNameWithoutExtension($archivePath)
    $retained = Join-Path $run $archiveName
    Copy-Item -LiteralPath $archivePath -Destination $retained
    $auditPath = Join-Path $run 'archive-audit.json'
    & node tools/check-consumer-package.mjs --audit --archive $retained |
        Set-Content -LiteralPath $auditPath -Encoding utf8NoBOM
    if ($LASTEXITCODE) { throw 'The packaged source failed its audit.' }
    & tar -xzf $retained -C $run
    if ($LASTEXITCODE) { throw 'Could not extract the source archive.' }
    & node --input-type=module -e 'import {stageFixture} from "./tools/distribution/consumer.mjs"; stageFixture(process.cwd(),"menus-consumer", process.argv[1], process.argv[2]);' $run $archiveRoot
    if ($LASTEXITCODE) { throw 'Could not stage the external menus consumer.' }

    $target = if ($env:CARGO_TARGET_DIR) {
        $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($env:CARGO_TARGET_DIR)
    } else { Join-Path $run 'target' }
    $stage = Join-Path $run 'fixture'
    if ($WindowsHost) {
        # Forwarding chrovelleaf/windows-host here would also select winit in
        # the build script. Keep the runtime feature on the normal edge only.
        $manifest = Join-Path $stage 'Cargo.toml'
        $source = Get-Content -LiteralPath $manifest -Raw
        $edge = "[dependencies]`nchrovelleaf = { path = `"../$archiveRoot`" }"
        $source = $source.Replace("`r`n", "`n")
        if (!$source.Contains($edge)) { throw 'Expected a direct runtime path in the staged fixture.' }
        $source = $source.Replace($edge, $edge.Replace(' }', ', features = ["windows-host"] }'))
        $source = $source.Replace('[features]', "[features]`nwindows-host-integration = [`"windows-menu-capture-integration`"]")
        Set-Content -LiteralPath $manifest -Value $source -Encoding utf8NoBOM -NoNewline
        & cargo metadata --offline --format-version 1 --manifest-path $manifest --features windows-host-integration > $null
        if ($LASTEXITCODE) { throw 'Could not resolve the combined runtime fixture.' }
    }
    $feature = if ($WindowsHost) { 'windows-host-integration' }
        elseif ($BridgeCaptureLoss) { 'windows-menu-capture-integration' }
        else { 'windows-capture-observer' }
    & cargo build -j2 --offline --locked --target-dir $target --manifest-path (Join-Path $stage 'Cargo.toml') --features $feature
    if ($LASTEXITCODE) { throw 'Could not build the packaged Windows capture consumer.' }
    $fixture = Join-Path $run 'menus.exe'
    Copy-Item -LiteralPath (Join-Path $target 'debug/chrovelleaf-menus-consumer.exe') -Destination $fixture
    $audit = Get-Content -LiteralPath $auditPath -Raw | ConvertFrom-Json
    @{
        sourceRevision = $audit.sourceRevision
        archiveSha256 = (Get-FileHash -LiteralPath $retained).Hash.ToLowerInvariant()
        executableSha256 = (Get-FileHash -LiteralPath $fixture).Hash.ToLowerInvariant()
        fixtureRevision = (& git rev-parse HEAD)
        cargoLockSha256 = (Get-FileHash -LiteralPath (Join-Path $stage 'Cargo.lock')).Hash.ToLowerInvariant()
        windows = [Environment]::OSVersion.VersionString
        captureLossBridge = $BridgeCaptureLoss.IsPresent
        windowsHost = $WindowsHost.IsPresent
        crossProcess = $CrossProcess.IsPresent
    } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $run 'build-receipt.json') -Encoding utf8NoBOM

    $driver = Join-Path $PSScriptRoot 'menu-windows-capture/drive.ps1'
    $arguments = @('-NoProfile','-File',$driver,'-OutputDirectory',$run,'-Fixture',$fixture,'-Repeats',"$Repeats")
    if ($BridgeCaptureLoss) { $arguments += '-BridgeCaptureLoss' }
    if ($CrossProcess) { $arguments += '-CrossProcess' }
    & (Join-Path $PSScriptRoot 'with-desktop.ps1') -RequireQuotaGate:$requiresGate -Program (Get-Command pwsh).Source -ArgumentList $arguments
    exit $LASTEXITCODE
} finally {
    Pop-Location
}
