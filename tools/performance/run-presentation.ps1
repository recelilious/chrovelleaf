# SPDX-License-Identifier: Apache-2.0
# Run a probe in a separate process and require the requested DXGI path.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Program,
    [string[]]$ArgumentList = @(),
    [switch]$Flip,
    [switch]$Dirty,
    [switch]$Warp,
    [switch]$FrameStatistics
)
$ErrorActionPreference = 'Stop'
$previous = $env:CHROVELLEAF_PRESENT
$previousTrace = $env:CHROVELLEAF_PRESENT_TRACE
$trace = [System.IO.Path]::GetTempFileName()
try {
    if (($Dirty -or $Warp) -and !$Flip) { throw 'Dirty and WARP presentation require -Flip.' }
    $env:CHROVELLEAF_PRESENT = if ($Warp) { 'flip-warp' } elseif ($Dirty) { 'flip-dirty' } elseif ($Flip) { 'flip' } else { $null }
    if ($FrameStatistics -and !$Flip) { throw 'Frame statistics require -Flip.' }
    $env:CHROVELLEAF_PRESENT_TRACE = if ($FrameStatistics) { 'frames' } else { '1' }
    $desktop = Join-Path (Split-Path -Parent $PSScriptRoot) 'with-desktop.ps1'
    $report = & $desktop -Program $Program -ArgumentList $ArgumentList 2> $trace
    $code = $LASTEXITCODE
    $messages = [string](Get-Content -Raw -LiteralPath $trace)
    if ($code -ne 0) { throw "Probe exited with code $code. $messages" }
    if ($Flip -and ($messages -notmatch 'Chrovelleaf: DXGI flip, D3D11' -or
            $messages -match 'Chrovelleaf: DXGI unavailable' -or
            ($Dirty -or $Warp) -ne ($messages -match 'two buffers, dirty') -or
            [bool]$Warp -ne ($messages -match 'dirty, WARP'))) {
        throw "Could not confirm the flip presenter. Check --fast-rendering and the opaque window hook. $messages"
    }
    if ($FrameStatistics -and $messages -notmatch 'DXGI refresh pairs after 2 s: consecutive=[1-9]') {
        throw "No usable swap-chain refresh counts. $messages"
    }
    if ($messages) { Write-Verbose $messages.Trim() }
    $report
} finally {
    $env:CHROVELLEAF_PRESENT = $previous
    $env:CHROVELLEAF_PRESENT_TRACE = $previousTrace
    Remove-Item -LiteralPath $trace -Force
}
