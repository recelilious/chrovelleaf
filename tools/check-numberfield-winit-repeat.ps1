[CmdletBinding()]
param([Parameter(Mandatory)][string]$Executable, [Parameter(Mandatory)][string]$Log)

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/fixture-window.ps1"
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class StepperRepeatWindow {
    private delegate bool WindowVisitor(IntPtr window, IntPtr data);
    [StructLayout(LayoutKind.Sequential)]
    public struct Point { public int x; public int y; }
    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool ClientToScreen(IntPtr hwnd, ref Point point);
    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool PostMessage(IntPtr hwnd, uint message, IntPtr wparam, IntPtr lparam);
    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool ShowWindowAsync(IntPtr hwnd, int command);
    [DllImport("user32.dll")]
    private static extern bool EnumWindows(WindowVisitor visit, IntPtr data);
    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr window, StringBuilder title, int capacity);

    public static IntPtr FindFixture(uint child) {
        IntPtr found = IntPtr.Zero;
        EnumWindows((window, data) => {
            uint pid;
            GetWindowThreadProcessId(window, out pid);
            if (pid != child) return true;
            var title = new StringBuilder(96);
            GetWindowText(window, title, title.Capacity);
            if (title.ToString() != "Chrovelleaf numeric behavior fixture") return true;
            found = window;
            return false;
        }, IntPtr.Zero);
        return found;
    }
}
'@

function Wait-Log([string]$Pattern, [int]$Skip = 0) {
    $deadline = [DateTime]::UtcNow.AddSeconds(6)
    do {
        $lines = @(Get-Content -LiteralPath $Log -ErrorAction SilentlyContinue | Select-Object -Skip $Skip)
        foreach ($line in $lines) { if ($line -match $Pattern) { return $line } }
        if ($child.HasExited) { throw "Winit repeat probe exited with $($child.ExitCode)." }
        Start-Sleep -Milliseconds 8
    } while ([DateTime]::UtcNow -lt $deadline)
    Get-Content -LiteralPath $Log -ErrorAction SilentlyContinue | Out-Host
    throw "Missing winit repeat event $Pattern."
}

function Key([int]$Code, [int]$Scan, [bool]$Down) {
    $message = if ($Down) { 0x0100 } else { 0x0101 }
    $flags = if ($Down) { 0L } else { 0xC0000000L }
    if (-not [StepperRepeatWindow]::PostMessage($hwnd, $message, [IntPtr]$Code, [IntPtr]($flags -bor ($Scan -shl 16) -bor 1))) {
        throw 'Could not send a key to the owned winit window.'
    }
}

function Activate-Fixture {
    $point = [StepperRepeatWindow+Point]::new()
    $point.x = 220
    $point.y = 14
    if (-not [StepperRepeatWindow]::ClientToScreen($hwnd, [ref]$point)) {
        throw 'Could not locate the client area of the owned winit window.'
    }
    for ($attempt = 0; $attempt -lt 12; $attempt++) {
        if ([Chrovelleaf.FixtureWindow]::GetForegroundWindow() -eq $hwnd -or
            [Chrovelleaf.FixtureWindow]::ActivateHitPoint($hwnd, $point.x, $point.y)) { return }
        Start-Sleep -Milliseconds 40
    }
    throw 'Could not activate the owned winit window.'
}

function Start-BlurredHold {
    $lines = @(Get-Content -LiteralPath $Log)
    $lastActivation = $lines | Where-Object { $_ -match '^(in)?active ' } | Select-Object -Last 1
    if ($lastActivation -match '^inactive ') {
        Activate-Fixture
        $null = Wait-Log '^active \d+$' $lines.Count
    }
    Key 0x74 0x3f $true
    Key 0x74 0x3f $false
    Key 0x20 0x39 $true
    Key 0x75 0x40 $true
    Key 0x75 0x40 $false
}

function Assert-Value([int]$Expected) {
    $last = Get-Content -LiteralPath $Log | Where-Object { $_ -match '^value \d+$' } | Select-Object -Last 1
    if ($last -ne "value $Expected") { throw "Expected value $Expected after cancellation. Saw $last." }
}

$env:SLINT_SCALE_FACTOR = '1'
Set-Content -LiteralPath $Log -Value '' -Encoding utf8
$child = Start-Process -FilePath $Executable -ArgumentList @('--stepper-repeat-winit', ('"{0}"' -f $Log)) -WindowStyle Hidden -PassThru
try {
    $null = Wait-Log '^ready 0$'
    $hwnd = 0
    for ($attempt = 0; $attempt -lt 80 -and $hwnd -eq 0; $attempt++) {
        $hwnd = [StepperRepeatWindow]::FindFixture($child.Id)
        if ($hwnd -eq 0) { Start-Sleep -Milliseconds 50 }
    }
    if ($hwnd -eq 0) { throw 'Missing winit window.' }
    Activate-Fixture
    $null = Wait-Log '^active 0$'

    Start-BlurredHold
    Key 0x20 0x39 $false
    $null = Wait-Log '^release 1$'
    Start-Sleep -Milliseconds 540
    Assert-Value 1

    $skip = @(Get-Content -LiteralPath $Log).Count
    Start-BlurredHold
    $null = Wait-Log '^value 3$' $skip
    Key 0x20 0x39 $false
    $release = Wait-Log '^release \d+$' $skip
    $value = [int]($release -replace '^release ', '')
    Start-Sleep -Milliseconds 220
    Assert-Value $value

    $skip = @(Get-Content -LiteralPath $Log).Count
    Start-BlurredHold
    $null = Wait-Log "^outside $($value + 1)$" $skip
    if (-not [StepperRepeatWindow]::ShowWindowAsync($hwnd, 6)) { throw 'Could not minimize the fixture.' }
    $deactivation = Wait-Log '^inactive \d+$' $skip
    $value = [int]($deactivation -replace '^inactive ', '')
    Start-Sleep -Milliseconds 560
    Assert-Value $value
    $skip = @(Get-Content -LiteralPath $Log).Count
    if (-not [StepperRepeatWindow]::ShowWindowAsync($hwnd, 9)) { throw 'Could not restore the fixture.' }
    Start-Sleep -Milliseconds 180
    $restored = Get-Content -LiteralPath $Log | Select-Object -Skip $skip | Where-Object { $_ -eq "active $value" }
    if (-not $restored) { Activate-Fixture }
    $null = Wait-Log "^active $value$" $skip
    Start-Sleep -Milliseconds 520
    Assert-Value $value
    Key 0x20 0x39 $false
    $null = Wait-Log "^release $value$" $skip
    Get-Content -LiteralPath $Log
} finally {
    if (!$child.HasExited) { $child.Kill(); $child.WaitForExit() }
    $child.Dispose()
}
