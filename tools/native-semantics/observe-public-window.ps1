# SPDX-License-Identifier: Apache-2.0
param([Parameter(Mandatory)][string]$Binary, [Parameter(Mandatory)][string]$Logs)
$ErrorActionPreference = 'Stop'
$env:SLINT_BACKEND = 'winit-software'
$env:SLINT_DEBUG_PERFORMANCE = 'refresh_lazy,console'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class PublicWindow {
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint owner);
}
"@

# Observe only the launched process. No foreground input or screen capture is needed.
$client = Start-Process -FilePath $Binary -PassThru -NoNewWindow `
    -RedirectStandardOutput (Join-Path $Logs 'stdout.log') -RedirectStandardError (Join-Path $Logs 'stderr.log')
try {
    $started = $client.StartTime.ToUniversalTime().ToString('o')
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $title = $null
    [uint32]$owner = 0
    $imageHash = $null
    while (!$client.HasExited) {
        if ($clock.Elapsed.TotalSeconds -gt 45) { throw 'Public example timed out' }
        $client.Refresh()
        if (!$title -and $client.MainWindowTitle -eq 'Chrovelleaf public consumer' -and
            [PublicWindow]::IsWindowVisible($client.MainWindowHandle)) {
            $thread = [PublicWindow]::GetWindowThreadProcessId($client.MainWindowHandle, [ref]$owner)
            if (!$thread -or $owner -ne $client.Id) { throw 'Public window belongs to a different process' }
            $imageHash = (Get-FileHash -LiteralPath $client.MainModule.FileName -Algorithm SHA256).Hash.ToLowerInvariant()
            $title = $client.MainWindowTitle
        }
        Start-Sleep -Milliseconds 40
    }
    $client.WaitForExit()
    @{title = $title; visible = [bool]$title; exitCode = $client.ExitCode
      processId = $client.Id; startedUtc = $started
      windowOwner = $owner; executableSha256 = $imageHash} | ConvertTo-Json -Compress
} finally {
    if (!$client.HasExited) { $client.Kill(); $client.WaitForExit() }
    $client.Dispose()
}
