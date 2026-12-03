[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Executable,
    [Parameter(Mandatory)][string]$Output,
    [ValidateSet(1, 2)][int]$Scale = 1
)

$ErrorActionPreference = 'Stop'
Add-Type @"
using System;
using System.Runtime.InteropServices;

public static class OverlayExitPixel {
    [StructLayout(LayoutKind.Sequential)]
    struct Point { public int X, Y; }

    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr window, ref Point point);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr window, uint flags);
    [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr window);
    [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr window, IntPtr dc);
    [DllImport("gdi32.dll")] static extern uint GetPixel(IntPtr dc, int x, int y);

    public static long NowMicros() { return (DateTime.UtcNow.Ticks - 621355968000000000L) / 10; }

    public static int ReadGreen(IntPtr window, int x, int y) {
        var previous = SetThreadDpiAwarenessContext(new IntPtr(-4));
        try {
            var point = new Point { X = x, Y = y };
            if (!ClientToScreen(window, ref point) || GetAncestor(WindowFromPoint(point), 2) != window) return -1;
            var dc = GetDC(IntPtr.Zero);
            if (dc == IntPtr.Zero) return -1;
            try {
                var color = GetPixel(dc, point.X, point.Y);
                return color == UInt32.MaxValue ? -1 : (int)((color >> 8) & 255);
            } finally { ReleaseDC(IntPtr.Zero, dc); }
        } finally {
            if (previous != IntPtr.Zero) SetThreadDpiAwarenessContext(previous);
        }
    }
}
"@

$log = "$Output.client.log"
$previousScale = $env:SLINT_SCALE_FACTOR
$env:SLINT_SCALE_FACTOR = [string]$Scale
$client = Start-Process -FilePath $Executable -ArgumentList '--probe-exit-paint-timing' -WindowStyle Hidden -RedirectStandardOutput $log -PassThru
try {
    $deadline = [DateTime]::UtcNow.AddSeconds(12)
    $culture = [Globalization.CultureInfo]::InvariantCulture
    do {
        $client.Refresh()
        $point = Get-Content -LiteralPath $log -ErrorAction SilentlyContinue | Where-Object { $_ -like 'point *' } | Select-Object -First 1
        if ($client.MainWindowHandle -ne [IntPtr]::Zero -and $point) { break }
        Start-Sleep -Milliseconds 8
    } while (!$client.HasExited -and [DateTime]::UtcNow -lt $deadline)
    if (!$point -or $client.MainWindowHandle -eq [IntPtr]::Zero) { throw 'The overlay probe did not expose a window and sample point.' }
    $handle = $client.MainWindowHandle
    $fields = $point -split ' '
    $factor = [double]::Parse($fields[3], $culture)
    $x = [int]([double]::Parse($fields[1], $culture) * $factor)
    $y = [int]([double]::Parse($fields[2], $culture) * $factor)
    $pixels = [Collections.Generic.List[object]]::new()
    while (!$client.HasExited -and [DateTime]::UtcNow -lt $deadline) {
        $green = [OverlayExitPixel]::ReadGreen($handle, $x, $y)
        $pixels.Add([pscustomobject]@{ time = [OverlayExitPixel]::NowMicros(); green = $green })
        Start-Sleep -Milliseconds 4
    }
    if (!$client.HasExited -or $client.ExitCode) { throw 'The timed overlay process failed.' }
    $lines = Get-Content -LiteralPath $log
    $dismiss = [long](($lines | Where-Object { $_ -like 'dismiss *' }) -split ' ')[1]
    $returned = [long](($lines | Where-Object { $_ -like 'returned *' }) -split ' ')[1]
    $baseline = $pixels | Where-Object { $_.time -lt $dismiss -and $_.green -ge 0 -and $_.green -le 10 } | Select-Object -Last 1
    if (!$baseline -or $dismiss -le 0 -or $returned -lt $dismiss) { throw 'Missing red baseline or dismissal timestamps.' }
    $pixelChange = $pixels | Where-Object { $_.time -ge $dismiss -and $_.green -gt $baseline.green } | Select-Object -First 1
    $changed = $pixels | Where-Object { $_.time -ge $dismiss -and $_.green -gt 10 } | Select-Object -First 1
    $intermediate = $pixels | Where-Object { $_.time -ge $dismiss -and $_.green -gt 10 -and $_.green -lt 245 } | Select-Object -First 1
    [pscustomobject]@{
        scale = $Scale
        sampleCalls = @($lines | Where-Object { $_ -like 'sample *' })
        dismissWallMs = ($returned - $dismiss) / 1000
        baselineGreen = $baseline.green
        firstChangedPixelDesktopMs = if ($pixelChange) { ($pixelChange.time - $dismiss) / 1000 }
        firstChangedPixelGreen = if ($pixelChange) { $pixelChange.green }
        firstChangedDesktopMs = if ($changed) { ($changed.time - $dismiss) / 1000 }
        firstChangedGreen = if ($changed) { $changed.green }
        firstIntermediateDesktopMs = if ($intermediate) { ($intermediate.time - $dismiss) / 1000 }
        sampleCount = $pixels.Count
        unownedSamples = @($pixels | Where-Object green -lt 0).Count
    } | ConvertTo-Json | Tee-Object -FilePath "$Output.json"
} finally {
    if (!$client.HasExited) { $client.Kill() }
    $client.Dispose()
    $env:SLINT_SCALE_FACTOR = $previousScale
}
