# SPDX-License-Identifier: Apache-2.0
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Client,
    [Parameter(Mandatory)][string]$Output
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Drawing.Common
Add-Type @'
using System;
using System.Runtime.InteropServices;

public static class DividerArchiveWindow {
    [StructLayout(LayoutKind.Sequential)] private struct Point { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] private struct Rect { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] private static extern bool GetClientRect(IntPtr hwnd, out Rect rect);
    [DllImport("user32.dll")] private static extern bool ClientToScreen(IntPtr hwnd, ref Point point);
    [DllImport("user32.dll")] private static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")] private static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);
    [DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr hwnd, IntPtr after,
        int x, int y, int width, int height, uint flags);

    public static int[] ClientBounds(IntPtr hwnd) {
        var point = new Point();
        if (!GetClientRect(hwnd, out Rect rect) || !ClientToScreen(hwnd, ref point))
            throw new InvalidOperationException("Cannot obtain physical client bounds.");
        return new[] { point.X, point.Y, rect.Right - rect.Left, rect.Bottom - rect.Top };
    }

    public static void RaiseFixture(IntPtr hwnd) {
        if (!SetWindowPos(hwnd, new IntPtr(-1), 0, 0, 0, 0, 0x13))
            throw new InvalidOperationException("Cannot raise the fixture window.");
    }

    public static bool OwnsPoint(IntPtr hwnd, int x, int y) {
        return GetAncestor(WindowFromPoint(new Point { X = x, Y = y }), 2) == hwnd;
    }
}
'@

function Wait-Control($window, [string]$name, $process) {
    $deadline = [DateTime]::UtcNow.AddSeconds(8)
    $condition = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty, $name)
    do {
        if ($process.HasExited) { throw "Client exited with $($process.ExitCode) while waiting for $name." }
        $node = $window.FindFirst([Windows.Automation.TreeScope]::Descendants, $condition)
        if ($node) { return $node }
        Start-Sleep -Milliseconds 60
    } while ([DateTime]::UtcNow -lt $deadline)
    throw "Missing UIA element $name."
}

function Confirm-Divider($window, $process, $clientBox, $pixels, $spec, [int]$stroke, [int]$gray, [int]$phase) {
    $current = (Wait-Control $window $spec.Name $process).Current
    $rect = $current.BoundingRectangle
    $box = @(($rect.X - $clientBox[0]), ($rect.Y - $clientBox[1]), $rect.Width, $rect.Height)
    $vertical = $spec.Orientation -eq 'Vertical'
    if ($current.ControlType.ProgrammaticName -ne 'ControlType.Separator' -or $current.IsOffscreen -or
        $current.IsKeyboardFocusable -or $current.Orientation.ToString() -ne $spec.Orientation) {
        throw "Unexpected UIA semantics for $($spec.Name)."
    }
    if ($box[2] -ne $spec.Width -or $box[3] -ne $spec.Height -or
        ($null -ne $spec.X -and ($box[0] -ne $spec.X -or $box[1] -ne $spec.Y))) {
        throw "$($spec.Name) measured box $box with expected size $($spec.Width) $($spec.Height) and origin $($spec.X) $($spec.Y)."
    }
    if ($spec.Container) {
        $panel = $spec.Container
        if ($box[0] -lt $panel[0] -or $box[1] -lt $panel[1] -or
            $box[0] + $box[2] -gt $panel[0] + $panel[2] -or $box[1] + $box[3] -gt $panel[1] + $panel[3]) {
            throw "$($spec.Name) measured box $box outside its layout $panel."
        }
    }

    $major = if ($vertical) { 1 } else { 0 }
    $minor = 1 - $major
    $first = [int][Math]::Floor($box[$minor] + ($box[$minor + 2] - $stroke) / 2 + 0.5)
    $checks = 0
    foreach ($fraction in @(0.25, 0.5, 0.75)) {
        $along = [int][Math]::Floor($box[$major] + $box[$major + 2] * $fraction)
        for ($across = $first - 1; $across -le $first + $stroke; $across++) {
            $point = if ($vertical) { @($across, $along) } else { @($along, $across) }
            $pixel = $pixels.GetPixel($point[0], $point[1])
            $expected = if ($across -lt $first -or $across -ge $first + $stroke) { 255 } else { $gray }
            if ($pixel.R -ne $expected -or $pixel.G -ne $expected -or $pixel.B -ne $expected) {
                throw "$($spec.Name) client pixel $point was $($pixel.Name), expected grayscale $expected."
            }
            $checks++
        }
    }
    [pscustomobject]@{ phase = $phase; name = $spec.Name; orientation = $spec.Orientation; box = $box;
        stroke = $stroke; exactPixels = $checks }
}

function Invoke-Scene([string]$mode) {
    $start = @{ FilePath = $clientExe; PassThru = $true }
    if ($mode -eq 'geometry') { $start.ArgumentList = '--divider-geometry' }
    $process = Start-Process @start
    try {
        $expected = if ($mode -eq 'geometry') { '360 220' } else { '640 440' }
        $deadline = [DateTime]::UtcNow.AddSeconds(12)
        do {
            $process.Refresh()
            if ($process.HasExited) { throw "Client exited with $($process.ExitCode) before opening the $mode window." }
            $hwnd = $process.MainWindowHandle
            if ($hwnd -ne [IntPtr]::Zero) {
                $box = [DividerArchiveWindow]::ClientBounds($hwnd)
                if ("$($box[2]) $($box[3])" -eq $expected) { break }
            }
            Start-Sleep -Milliseconds 60
        } while ([DateTime]::UtcNow -lt $deadline)
        if ($hwnd -eq [IntPtr]::Zero) { throw "The $mode fixture window did not open." }
        [DividerArchiveWindow]::RaiseFixture($hwnd)
        $window = [Windows.Automation.AutomationElement]::FromHandle($hwnd)
        if ($window.Current.ProcessId -ne $process.Id -or $process.MainModule.FileName -ne $clientExe) {
            throw 'The UIA window or running executable does not match the launched fixture.'
        }
        $box = [DividerArchiveWindow]::ClientBounds($hwnd)
        if ("$($box[2]) $($box[3])" -ne $expected) { throw "Unexpected $mode client bounds $box." }
        # UIA can publish the final bounds while the opening animation still affects screen pixels.
        Start-Sleep -Milliseconds 400
        $results = foreach ($phase in $(if ($mode -eq 'geometry') { 0..3 } else { 0 })) {
            $next = if ($mode -eq 'geometry') { Wait-Control $window "Divider geometry $phase" $process }
            else { $null = Wait-Control $window 'Combined probe divider' $process }
            Start-Sleep -Milliseconds 150
            $pixels = [Drawing.Bitmap]::new($box[2], $box[3])
            try {
                foreach ($point in @(@(2, 2), @(($box[2] - 3), ($box[3] - 3)), @(($box[2] / 2), ($box[3] / 2)))) {
                    if (![DividerArchiveWindow]::OwnsPoint($hwnd, $box[0] + $point[0], $box[1] + $point[1])) {
                        throw 'The fixture is obscured. No screenshot was taken.'
                    }
                }
                $graphics = [Drawing.Graphics]::FromImage($pixels)
                try { $graphics.CopyFromScreen($box[0], $box[1], 0, 0, $pixels.Size) }
                finally { $graphics.Dispose() }
                $pixels.Save((Join-Path $evidence "$mode-$phase.png"), [Drawing.Imaging.ImageFormat]::Png)
                if ($mode -eq 'combined') {
                    Confirm-Divider $window $process $box $pixels @{ Name = 'Combined probe divider';
                        Orientation = 'Horizontal'; X = 490; Y = 380; Width = 90; Height = 2 } 2 225 $phase
                } else {
                    $stroke = @(2, 1, 4, 4)[$phase]
                    $gray = if ($phase -ge 2) { 41 } else { 225 }
                    $vertical = $phase % 2 -eq 1
                    $orientation = if ($vertical) { 'Vertical' } else { 'Horizontal' }
                    Confirm-Divider $window $process $box $pixels @{ Name = 'Horizontal absolute divider';
                        Orientation = 'Horizontal'; X = 20; Y = 25; Width = 90; Height = $stroke } $stroke $gray $phase
                    Confirm-Divider $window $process $box $pixels @{ Name = 'Vertical absolute divider';
                        Orientation = 'Vertical'; X = 135; Y = 25; Width = $stroke; Height = 72 } $stroke $gray $phase
                    Confirm-Divider $window $process $box $pixels @{ Name = 'Explicit divider box';
                        Orientation = $orientation; X = 215; Y = 25; Width = 84; Height = 24 } $stroke $gray $phase
                    $width = if ($vertical) { $stroke } else { 112 }
                    $height = if ($vertical) { 40 } else { $stroke }
                    Confirm-Divider $window $process $box $pixels @{ Name = 'Horizontal layout divider';
                        Orientation = $orientation; Width = $width; Height = $height; Container = @(20, 110, 112, 40) } $stroke $gray $phase
                    Confirm-Divider $window $process $box $pixels @{ Name = 'Vertical layout divider';
                        Orientation = $orientation; Width = $width; Height = $height; Container = @(175, 110, 112, 40) } $stroke $gray $phase
                }
            } finally { $pixels.Dispose() }
            if ($mode -eq 'geometry' -and $phase -lt 3) {
                $invoke = $next.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern)
                $invoke.Invoke()
            }
        }
        if (!$process.CloseMainWindow() -or !$process.WaitForExit(5000) -or $process.ExitCode -ne 0) {
            throw "The $mode window did not exit normally."
        }
        [pscustomobject]@{ mode = $mode; clientSize = $box[2..3]; cases = $results; exitCode = $process.ExitCode }
    } finally {
        if (!$process.HasExited) {
            $null = $process.CloseMainWindow()
            if (!$process.WaitForExit(3000)) { Stop-Process -Id $process.Id }
        }
        $process.Dispose()
    }
}

$clientExe = (Resolve-Path -LiteralPath $Client).Path
$evidence = (New-Item -ItemType Directory -Path $Output).FullName
$oldScale = $env:SLINT_SCALE_FACTOR
$oldAwareness = [DividerArchiveWindow]::SetThreadDpiAwarenessContext([IntPtr](-4))
if ($oldAwareness -eq [IntPtr]::Zero) { throw 'Cannot enable per-monitor physical coordinates for the probe.' }
try {
    $env:SLINT_SCALE_FACTOR = '1'
    $combined = Invoke-Scene 'combined'
    $geometry = Invoke-Scene 'geometry'
    [pscustomobject]@{
        executable = $clientExe
        sha256 = (Get-FileHash -LiteralPath $clientExe).Hash.ToLowerInvariant()
        forcedSlintScale = 1
        runs = @($combined, $geometry)
    } | ConvertTo-Json -Depth 8 | Tee-Object -FilePath (Join-Path $evidence 'receipt.json')
} finally {
    $env:SLINT_SCALE_FACTOR = $oldScale
    $null = [DividerArchiveWindow]::SetThreadDpiAwarenessContext($oldAwareness)
}
