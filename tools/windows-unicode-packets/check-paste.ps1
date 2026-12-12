# SPDX-License-Identifier: Apache-2.0
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Executable,
    [Parameter(Mandatory)][string]$Output
)

$ErrorActionPreference = 'Stop'
Add-Type -Path "$PSScriptRoot/input.cs"
$exe = (Resolve-Path -LiteralPath $Executable).Path
$directory = [IO.Path]::GetFullPath($Output)
if (Test-Path -LiteralPath $directory) { throw 'Use a new output directory.' }
[IO.Directory]::CreateDirectory($directory) | Out-Null
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$source = (Resolve-Path -LiteralPath "$PSScriptRoot/../clipboard-fixture/windows-station.cs").Path
$station = Join-Path $directory 'clipboard-station.exe'
& $compiler /nologo /target:exe "/out:$station" $source
if ($LASTEXITCODE) { exit $LASTEXITCODE }

$before = [PacketInput]::GetClipboardSequenceNumber()
if ($before -eq 0) { throw 'Could not read the interactive clipboard sequence.' }
$log = Join-Path $directory 'paste.log'
& $station $exe $log --unicode-packets
$status = $LASTEXITCODE
$unchanged = $before -eq [PacketInput]::GetClipboardSequenceNumber()
$lines = [IO.File]::ReadAllLines($log)
$lines | Write-Output
if ($status -ne 0 -or !$unchanged -or 'unicode-packet-paste:win32-clipboard:one-edit' -notin $lines -or
    'windows-clipboard:empty-noninteractive-selection' -notin $lines) {
    throw 'The private Windows paste probe failed.'
}
$processes = [regex]::Matches(($lines -join "`n"), '(?m)^windows-clipboard:(source|recipient)-pid=(\d+)$')
if ($processes.Count -ne 2 -or $processes[0].Groups[2].Value -eq $processes[1].Groups[2].Value) {
    throw 'Expected separate clipboard owner and input client processes.'
}
[ordered]@{
    executableSha256 = (Get-FileHash -LiteralPath $exe).Hash.ToLowerInvariant()
    windowsBuild = [Environment]::OSVersion.Version.ToString()
    isolatedWindowStation = $true
    interactiveClipboardUnchanged = $unchanged
    results = $lines
} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $directory 'receipt.json') -Encoding utf8
