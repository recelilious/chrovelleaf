# SPDX-License-Identifier: Apache-2.0
#requires -Version 7
# Launch through tools/with-desktop.ps1. Use only the example from this checkout.
param([Parameter(Mandatory)][string]$Fixture, [switch]$Interrupt)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'fixture-window.ps1')
Add-Type -Path (Join-Path $PSScriptRoot 'link-windows-pointer/input.cs')
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$mouse = [Chrovelleaf.LinkPointerInput]
$desktop = [Chrovelleaf.FixtureWindow]
$oldDpi = $mouse::SetThreadDpiAwarenessContext([IntPtr](-4))
$prior = $desktop::GetForegroundWindow()
$point = [Chrovelleaf.FixtureWindow+Point]::new()
$haveCursor = $desktop::GetCursorPos([ref]$point)
$held = $false
$app = $null

function Assert-SplitterWindow {
    if ($app.HasExited -or $desktop::GetForegroundWindow() -ne $window) { throw 'The splitter lost foreground ownership.' }
}
function Test-PaneRange([string]$Name, [double]$Expected, [double]$Low, [double]$High) {
    $root = [Windows.Automation.AutomationElement]::FromHandle($window)
    $condition = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty, $Name)
    $control = $root.FindFirst([Windows.Automation.TreeScope]::Descendants, $condition)
    if (!$control) { throw "Missing accessible control $Name" }
    $range = $control.GetCurrentPattern([Windows.Automation.RangeValuePattern]::Pattern).Current
    Write-Output "$Name $($range.Value) [$($range.Minimum), $($range.Maximum)]"
    if ([Math]::Abs($range.Value - $Expected) -gt 1 -or $range.Minimum -ne $Low -or $range.Maximum -ne $High) {
        throw "Unexpected accessible range on $Name"
    }
}
function Invoke-PaneDrag([int]$X, [int]$Y, [int]$DX, [int]$DY) {
    Assert-SplitterWindow
    $start = $mouse::CheckedScreenPoint($window, $X, $Y)
    $mouse::QueueMove($start)
    Start-Sleep -Milliseconds 90
    Assert-SplitterWindow
    if ($desktop::RootWindowAtCursor() -ne $window -or $mouse::GetAsyncKeyState(1) -lt 0) {
        throw 'Could not acquire the requested handle.'
    }
    $script:held = $true
    $mouse::QueueButton($mouse::LeftDown)
    Start-Sleep -Milliseconds 60
    # Move the bar in its own axis. Cross the window edge along the other axis.
    $target = [Chrovelleaf.LinkPointerInput+Point]::new()
    $target.X = $start.X + $DX
    $target.Y = $start.Y + $DY
    $mouse::QueueMove($target)
    Start-Sleep -Milliseconds 90
    if ($Interrupt -and $script:interruptPending) {
        $script:interruptPending = $false
        Assert-SplitterWindow
        Test-PaneRange 'Sidebar width' 176 100 320
        $mouse::QueueButton($mouse::LeftUp)
        $script:held = $false
        Start-Sleep -Milliseconds 150
        return
    }
    if ($DX) { $target.Y += $rect.Bottom - $Y + 24 }
    else { $target.X += $rect.Right - $X + 24 }
    Assert-SplitterWindow
    $mouse::QueueMove($target)
    Start-Sleep -Milliseconds 100
    $actual = [Chrovelleaf.FixtureWindow+Point]::new()
    if (!$desktop::GetCursorPos([ref]$actual) -or $actual.X -ne $target.X -or $actual.Y -ne $target.Y -or
        $desktop::RootWindowAtCursor() -eq $window) { throw 'The pointer did not leave the window.' }
    Assert-SplitterWindow
    $mouse::QueueButton($mouse::LeftUp)
    $script:held = $false
    Start-Sleep -Milliseconds 80
    $mouse::QueueMove($start)
    Start-Sleep -Milliseconds 100
}
try {
    if (!$oldDpi -or !$prior -or !$haveCursor) { throw 'Missing desktop state.' }
    foreach ($key in 1,2,4,5,6,16,17,18,91,92) {
        if ($mouse::GetAsyncKeyState($key) -lt 0) { throw 'A mouse button or modifier is already down.' }
    }
    $startInfo = [Diagnostics.ProcessStartInfo]::new((Resolve-Path $Fixture).Path)
    $startInfo.UseShellExecute = $false
    $startInfo.CreateNoWindow = $true
    $startInfo.RedirectStandardOutput = $true
    $startInfo.Environment['SLINT_BACKEND'] = 'winit-software'
    $startInfo.Environment['SLINT_SCALE_FACTOR'] = '1.25'
    $startInfo.ArgumentList.Add('--trace')
    if ($Interrupt) { $startInfo.ArgumentList.Add('--interrupt') }
    $app = [Diagnostics.Process]::Start($startInfo)
    $output = $app.StandardOutput.ReadToEndAsync()
    $rect = [Chrovelleaf.LinkPointerInput+Rect]::new()
    $end = [DateTime]::UtcNow.AddSeconds(12)
    do {
        Start-Sleep -Milliseconds 60
        $app.Refresh()
        if ($app.HasExited) { throw 'Splitter exited before the test.' }
        $window = $app.MainWindowHandle
    } until (($window -and $mouse::GetClientRect($window, [ref]$rect) -and $rect.Right -eq 775) -or [DateTime]::UtcNow -gt $end)
    [uint32]$ownerId = 0
    if (!$window -or !$mouse::GetWindowThreadProcessId($window, [ref]$ownerId) -or $ownerId -ne $app.Id -or
        $rect.Right -ne 775 -or $rect.Bottom -notin 537,538) { throw "Unexpected client $($rect.Right) x $($rect.Bottom)" }
    [void]$desktop::SetFixtureTopmost($window, $true)
    if ($desktop::GetForegroundWindow() -ne $window) {
        $blank = $mouse::CheckedScreenPoint($window, 50, 250)
        if (!$desktop::ActivateHitPoint($window, $blank.X, $blank.Y)) { throw 'Cannot activate the example.' }
    }
    Start-Sleep -Milliseconds 200
    if ($Interrupt) {
        $script:interruptPending = $true
        Invoke-PaneDrag 220 250 50 0
    }
    Invoke-PaneDrag 220 250 70 0
    Invoke-PaneDrag 500 ($rect.Bottom - 130) 0 -50
    Test-PaneRange 'Sidebar width' 232 100 320
    Test-PaneRange 'Output height' 144 60 180
    if (!$app.CloseMainWindow() -or !$app.WaitForExit(3000)) { throw 'Splitter did not close.' }
    $events = $output.GetAwaiter().GetResult().Trim() -split '\r?\n'
    $events
    if ($Interrupt -and ($events -notcontains 'capture released 1' -or
        $events -notcontains 'pane moved 216' -or $events -notcontains 'pane moved 176')) {
        throw 'The captured move and rollback were not both observed.'
    }
    if (@($events -match ' committed ').Count -ne 2 -or $events -notcontains 'pane committed 232' -or
        $events -notcontains 'footer committed 144') { throw 'Expected one commit for each outside release.' }
} finally {
    if ($held) { $mouse::QueueButton($mouse::LeftUp) }
    if ($app -and !$app.HasExited) {
        if (!$app.CloseMainWindow() -or !$app.WaitForExit(2000)) { $app.Kill() }
    }
    if ($haveCursor) { [void]$desktop::SetCursorPos($point.X, $point.Y) }
    if ($prior -and $mouse::IsWindow($prior)) { [void]$desktop::SetForegroundWindow($prior) }
    if ($oldDpi) { [void]$mouse::SetThreadDpiAwarenessContext($oldDpi) }
}
