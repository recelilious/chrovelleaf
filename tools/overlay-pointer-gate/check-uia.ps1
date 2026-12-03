# SPDX-License-Identifier: Apache-2.0
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Executable, [switch]$ExpectSeparator)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
. (Join-Path $PSScriptRoot '../fixture-window.ps1')
$automation = [Windows.Automation.AutomationElement]
$fixtureWindow = [Chrovelleaf.FixtureWindow]
$originalForeground = $fixtureWindow::GetForegroundWindow()
$originalCursor = [Chrovelleaf.FixtureWindow+Point]::new()
if (!$fixtureWindow::GetCursorPos([ref]$originalCursor)) { throw 'Could not record the desktop cursor.' }
$start = [Diagnostics.ProcessStartInfo]::new((Resolve-Path -LiteralPath $Executable).Path, '--probe-general-popover-ax')
$start.UseShellExecute = $false
$start.EnvironmentVariables['SLINT_SLOW_ANIMATIONS'] = '24'
$client = [Diagnostics.Process]::Start($start)

function Wait-Element([string]$Name, [switch]$Absent) {
    $condition = [Windows.Automation.PropertyCondition]::new($automation::NameProperty, $Name)
    $deadline = [DateTime]::UtcNow.AddSeconds(10)
    do {
        if ($client.HasExited) { throw "Popover client exited while waiting for $Name." }
        $client.Refresh()
        if ($client.MainWindowHandle -ne [IntPtr]::Zero) {
            $window = $automation::FromHandle($client.MainWindowHandle)
            $node = $window.FindFirst([Windows.Automation.TreeScope]::Descendants, $condition)
            if ([bool]$node -ne $Absent.IsPresent) { return $node }
        }
        Start-Sleep -Milliseconds 35
    } while ([DateTime]::UtcNow -lt $deadline)
    throw "Unexpected UI Automation presence for $Name."
}

function Invoke-Button($Node) {
    if ($Node.Current.ControlType -ne [Windows.Automation.ControlType]::Button -or
        !$Node.Current.IsKeyboardFocusable -or !$Node.Current.IsEnabled -or $Node.Current.IsOffscreen) {
        throw "UI Automation presented an invalid button: $($Node.Current.Name)."
    }
    $pattern = $Node.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern)
    $pattern.Invoke()
}

function Get-HitPoint($Node) {
    $bounds = $Node.Current.BoundingRectangle
    if ($Node.Current.ProcessId -ne $client.Id -or $bounds.IsEmpty) {
        throw "Invalid fixture target $($Node.Current.Name)."
    }
    return [pscustomobject]@{ X = [int]($bounds.X + $bounds.Width / 2);
        Y = [int]($bounds.Y + $bounds.Height / 2); Bounds = $bounds.ToString() }
}

function Point-At($Node) {
    $point = Get-HitPoint $Node
    if ($fixtureWindow::GetForegroundWindow() -ne $fixtureHandle -or
        !$fixtureWindow::SetCursorPos($point.X, $point.Y)) {
        throw "Could not position the pointer over the active fixture's $($Node.Current.Name)."
    }
    Start-Sleep -Milliseconds 100
    return $point
}

function Request-Foreground {
    if ($fixtureWindow::GetForegroundWindow() -eq $fixtureHandle) { return $true }
    if (!$fixtureWindow::SetForegroundWindow($fixtureHandle)) { return $false }
    $deadline = [DateTime]::UtcNow.AddMilliseconds(500)
    do {
        if ($fixtureWindow::GetForegroundWindow() -eq $fixtureHandle) { return $true }
        Start-Sleep -Milliseconds 20
    } while ([DateTime]::UtcNow -lt $deadline)
    return $false
}

function Refuse-DesktopInput([string]$Kind, $Target) {
    $actual = [Chrovelleaf.FixtureWindow+Point]::new()
    $null = $fixtureWindow::GetCursorPos([ref]$actual)
    throw "Refused $Kind at $($Target.Bounds). Cursor=$($actual.X),$($actual.Y) hit=$($fixtureWindow::RootWindowAtCursor()) foreground=$($fixtureWindow::GetForegroundWindow()) fixture=$fixtureHandle."
}

try {
    $origin = Wait-Element 'Independent origin'
    $fixtureHandle = $client.MainWindowHandle
    if (!$fixtureWindow::SetFixtureTopmost($fixtureHandle, $true)) { throw 'Could not raise the verified fixture window.' }
    if (!(Request-Foreground)) {
        $activation = Get-HitPoint (Wait-Element 'Independent action pending')
        if (!$fixtureWindow::ActivateHitPoint($fixtureHandle, $activation.X, $activation.Y)) {
            throw 'Could not activate the verified fixture window.'
        }
    }
    Invoke-Button $origin
    $null = Wait-Element 'Independent child'
    if ($ExpectSeparator) {
        $divider = Wait-Element 'Combined probe divider'
        if ($divider.Current.ControlType -ne [Windows.Automation.ControlType]::Separator) {
            throw 'The combined application did not expose a native UI Automation separator.'
        }
        Write-Output 'Verified a native UI Automation separator in the Popover window.'
    }
    Start-Sleep -Milliseconds 5000
    if (!(Request-Foreground)) { throw 'The fixture lost activation before close.' }
    $close = Wait-Element 'Close independent probe'
    Invoke-Button $close
    $live = Wait-Element 'Updated independent child'
    $focused = $live.Current.HasKeyboardFocus
    Invoke-Button $live
    $null = Wait-Element 'Independent action received'
    $click = Point-At (Wait-Element 'Underlying click target')
    if (!$fixtureWindow::ClickAtCursor($fixtureHandle, $click.X, $click.Y)) {
        Refuse-DesktopInput 'click' $click
    }
    $null = Wait-Element 'Underlying click received'
    $wheel = Point-At (Wait-Element 'Underlying scroll target')
    if (!$fixtureWindow::WheelAtCursor($fixtureHandle, $wheel.X, $wheel.Y, -120)) {
        Refuse-DesktopInput 'wheel' $wheel
    }
    $null = Wait-Element 'Underlying wheel received'
    if (!(Wait-Element 'Updated independent child')) { throw 'Native input missed the live exit.' }
    $null = Wait-Element 'Updated independent child' -Absent
    $report = @{provider = 'UI Automation'; invocation = 'delivered'; focusedDuringExit = $focused;
        realMouseClick = 'passed-through'; realMouseWheel = 'passed-through'; childRemoved = $true;
        clickBounds = $click.Bounds; wheelBounds = $wheel.Bounds; animationSlowdown = 24}
} finally {
    try {
        if (!$client.HasExited) {
            if ($fixtureHandle) { $null = $fixtureWindow::SetFixtureTopmost($fixtureHandle, $false) }
            $null = $client.CloseMainWindow()
            if (!$client.WaitForExit(2000)) { $client.Kill() }
        }
        $client.Dispose()
    } finally {
        if ($originalForeground -ne [IntPtr]::Zero -and $fixtureWindow::GetForegroundWindow() -ne $originalForeground) {
            $null = $fixtureWindow::SetForegroundWindow($originalForeground)
        }
        $foregroundRestored = $originalForeground -eq [IntPtr]::Zero -or $fixtureWindow::GetForegroundWindow() -eq $originalForeground
        $cursorRestored = $fixtureWindow::SetCursorPos($originalCursor.X, $originalCursor.Y)
        if (!$foregroundRestored) { Write-Warning 'Could not restore the previous foreground window.' }
        if (!$cursorRestored) { Write-Warning 'Could not restore the previous cursor position.' }
    }
}
$report.foregroundRestored = $foregroundRestored
$report.cursorRestored = $cursorRestored
$report | ConvertTo-Json -Compress
