param(
    [Parameter(Mandatory)][string]$OutputDirectory,
    [Parameter(Mandatory)][string]$Fixture
)

$ErrorActionPreference = 'Stop'
Add-Type @'
using System;
using System.Runtime.InteropServices;

public static class ActionBarAnimationEffects {
    [DllImport("user32.dll", EntryPoint = "SystemParametersInfoW", SetLastError = true)]
    private static extern bool Read(uint action, uint uiParam, out int value, uint flags);
    [DllImport("user32.dll", EntryPoint = "SystemParametersInfoW", SetLastError = true)]
    private static extern bool Write(uint action, uint uiParam, IntPtr value, uint flags);

    public static bool Get() {
        if (!Read(0x1042, 0, out int enabled, 0))
            throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
        return enabled != 0;
    }

    public static void Set(bool enabled) {
        // SPI_SETCLIENTAREAANIMATION changes the session setting. Leave the user profile untouched.
        if (!Write(0x1043, 0, new IntPtr(enabled ? 1 : 0), 0))
            throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
    }
}
'@

function Invoke-Probe([string]$Program, [string[]]$Arguments) {
    $info = [Diagnostics.ProcessStartInfo]::new($Program)
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    foreach ($argument in $Arguments) { $info.ArgumentList.Add($argument) }
    $process = [Diagnostics.Process]::Start($info)
    try {
        $stdout = $process.StandardOutput.ReadToEndAsync()
        $stderr = $process.StandardError.ReadToEndAsync()
        if (!$process.WaitForExit(25000)) {
            $process.Kill($true)
            throw "Motion probe timed out: $Program"
        }
        Write-Output $stdout.GetAwaiter().GetResult()
        Write-Output $stderr.GetAwaiter().GetResult()
        if ($process.ExitCode) { throw "Motion probe failed ($($process.ExitCode)): $Program" }
    } finally {
        $process.Dispose()
    }
}

$initial = [ActionBarAnimationEffects]::Get()
try {
    if ($initial) { [ActionBarAnimationEffects]::Set($false) }
    if ([ActionBarAnimationEffects]::Get()) { throw 'Could not disable Windows Animation effects.' }
    Write-Output 'Windows Animation effects off (read back from SystemParametersInfoW)'
    $env:SLINT_BACKEND = 'winit-software'
    $env:SLINT_SCALE_FACTOR = '1'
    $env:ACTIONBAR_SYSTEM_MOTION = 'reduce'
    Invoke-Probe (Resolve-Path -LiteralPath $Fixture).Path @('--collection-lifecycle', $OutputDirectory)
} finally {
    if ([ActionBarAnimationEffects]::Get() -ne $initial) { [ActionBarAnimationEffects]::Set($initial) }
    if ([ActionBarAnimationEffects]::Get() -ne $initial) { throw 'Could not restore Windows Animation effects.' }
    Write-Output "Restored original Windows Animation effects state ($initial)"
}
