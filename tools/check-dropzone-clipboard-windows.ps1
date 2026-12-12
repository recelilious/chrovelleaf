[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Executable,
    [Parameter(Mandatory)][string]$Output
)

$ErrorActionPreference = 'Stop'
$executablePath = (Resolve-Path -LiteralPath $Executable).Path
$outputPath = [IO.Path]::GetFullPath($Output)
if (Test-Path -LiteralPath $outputPath) { throw 'Use a new output directory.' }
[IO.Directory]::CreateDirectory($outputPath) | Out-Null

$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$source = Join-Path $PSScriptRoot 'clipboard-fixture/windows-station.cs'
$station = Join-Path $outputPath 'clipboard-station.exe'
& $compiler /nologo /target:exe "/out:$station" $source
if ($LASTEXITCODE) { exit $LASTEXITCODE }

if (!('ClipboardSequenceForFixture' -as [type])) {
    Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public static class ClipboardSequenceForFixture { [DllImport("user32")] public static extern uint GetClipboardSequenceNumber(); }'
}
$before = [ClipboardSequenceForFixture]::GetClipboardSequenceNumber()
if ($before -eq 0) { throw 'The interactive clipboard sequence is unavailable.' }
$log = Join-Path $outputPath 'clipboard.log'
try {
    $ErrorActionPreference = 'Continue'
    & $station $executablePath $log
    $status = $LASTEXITCODE
} finally {
    $ErrorActionPreference = 'Stop'
}
$unchanged = $before -eq [ClipboardSequenceForFixture]::GetClipboardSequenceNumber()
if (Test-Path -LiteralPath $log) { Get-Content -LiteralPath $log }
Write-Output "windows-clipboard:interactive-sequence-unchanged=$unchanged"
if ($status -ne 0 -or !$unchanged) { exit 1 }

$lines = [IO.File]::ReadAllLines($log)
foreach ($marker in @(
    'windows-clipboard:empty-noninteractive-selection',
    'clipboard-probe:backend:win32',
    'clipboard-shortcut:Control+V:1',
    'clipboard-shortcut:Shift+Insert:1',
    'clipboard-shortcut:Control+Shift+V:1',
    'clipboard-shortcut:Control+V-repeat:2',
    'clipboard-shortcut:Control+V-separate:2',
    'clipboard-shortcut:Shift+V:0',
    'clipboard-shortcut:Control+Alt+V:0',
    'clipboard-shortcut:Control+Insert:0',
    'clipboard-shortcut:Alt+Insert:0',
    'clipboard-native-shortcut:Control+V:1',
    'clipboard-native-shortcut:Shift+Insert:1',
    'clipboard-native-shortcut:Control+Shift+V:1',
    'clipboard-native-shortcut:Control+V-repeat:2',
    'clipboard-native-shortcut:Control+V-separate:2',
    'clipboard-native-shortcut:Shift+V:0',
    'clipboard-native-shortcut:Control+Alt+V:0',
    'clipboard-native-shortcut:Control+Insert:0',
    'clipboard-native-shortcut:Alt+Insert:0',
    'clipboard-format:html-only-standard-and-empty-plain:passed',
    'clipboard-probe:focus,rich,empty,shortcuts,repeat,drag:passed',
    'clipboard-probe:known-text,child,sibling:passed'
)) {
    if ($marker -notin $lines) { throw "Missing proof: $marker" }
}
$pids = [regex]::Matches(($lines -join "`n"), '(?m)^windows-clipboard:(source|recipient)-pid=(\d+)$')
if ($pids.Count -ne 2 -or $pids[0].Groups[2].Value -eq $pids[1].Groups[2].Value) {
    throw 'Expected distinct source and recipient processes.'
}
[ordered]@{
    executableSha256 = (Get-FileHash -LiteralPath $executablePath -Algorithm SHA256).Hash.ToLowerInvariant()
    windowsBuild = [Environment]::OSVersion.Version.ToString()
    isolatedWindowStation = $true
    recipientExit = $status
    interactiveClipboardSequenceUnchanged = $unchanged
    results = $lines
} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $outputPath 'receipt.json') -Encoding utf8
