# SPDX-License-Identifier: Apache-2.0
param([Parameter(Mandatory)][int]$ClientPid, [switch]$Browser)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
. (Join-Path $PSScriptRoot '../fixture-window.ps1')
$uia = [Windows.Automation.AutomationElement]
$tree = [Windows.Automation.TreeScope]
$desktop = $uia::RootElement
$slots = @{}
$windows = @{}
$foreground = [Chrovelleaf.FixtureWindow]::GetForegroundWindow()

function Find-Name($Root, [string]$Name, $Scope) {
    $condition = [Windows.Automation.PropertyCondition]::new($uia::NameProperty, $Name)
    $Root.FindFirst($Scope, $condition)
}

function Find-Window([string]$Title) {
    if ($windows.ContainsKey($Title)) { return $windows[$Title] }
    $pidFilter = [Windows.Automation.PropertyCondition]::new($uia::ProcessIdProperty, $ClientPid)
    foreach ($window in $desktop.FindAll($tree::Children, $pidFilter)) {
        $name = $window.Current.Name
        if ($name -eq $Title -or ($Browser -and $name.StartsWith("$Title - "))) {
            $windows[$Title] = $window
            return $window
        }
    }
}

function Invoke-Request($Request) {
    if ($Request.op -eq 'request') {
        $retained = $slots[$Request.slot]
        if (!$retained) { throw "Unknown retained button '$($Request.slot)'." }
        if ($Request.method -eq 'focus') { $retained.element.SetFocus(); return $true }
        if (!$retained.invoke) { return $false }
        $retained.invoke.Invoke()
        return $true
    }
    $window = Find-Window $Request.window
    if (!$window) { return $null }
    if ($Request.op -eq 'window') { return $true }
    if ($Request.op -eq 'observe-focus') {
        $focused = $uia::FocusedElement
        $handle = [IntPtr]$window.Current.NativeWindowHandle
        return @{
            windowHwnd = $handle.ToInt64()
            foregroundHwnd = [Chrovelleaf.FixtureWindow]::GetForegroundWindow().ToInt64()
            element = if ($focused) {
                @{ name = $focused.Current.Name; pid = $focused.Current.ProcessId; runtimeId = $focused.GetRuntimeId() }
            }
        }
    }
    if ($Request.op -eq 'activate') {
        $handle = [IntPtr]$window.Current.NativeWindowHandle
        $null = [Chrovelleaf.FixtureWindow]::SetForegroundWindow($handle)
        if ([Chrovelleaf.FixtureWindow]::GetForegroundWindow() -eq $handle) { return $true }
        if ($Browser) { return $false }
        $modal = Find-Name $window 'Collection modal' $tree::Descendants
        $area = if ($modal) { $modal.Current.BoundingRectangle } else { $window.Current.BoundingRectangle }
        if ($area.IsEmpty) { return $false }
        $safeTop = $modal -or $Request.window -eq 'Chrovelleaf modal collection sibling'
        $x = if ($safeTop) { [int]($area.Left + 16) } else { [int]($area.Left + $area.Width * 0.76) }
        $y = if ($safeTop) { [int]($area.Top + 10) } else { [int]($area.Top + 90) }
        if ([Chrovelleaf.FixtureWindow]::ActivateHitPoint($handle, $x, $y)) { return $true }
        return @{handle = $handle.ToInt64(); foreground = [Chrovelleaf.FixtureWindow]::GetForegroundWindow().ToInt64();
            candidate = "$x,$y"; windowBounds = $window.Current.BoundingRectangle.ToString(); owner = $window.Current.ProcessId}
    }
    $node = Find-Name $window $Request.name $tree::Descendants
    if (!$node) { return $null }
    $pattern = $null
    $available = $node.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern, [ref]$pattern)
    if ($Request.slot) { $slots[$Request.slot] = @{element=$node; invoke=$pattern} }
    if ($Request.op -eq 'invoke') {
        if (!$available) { return $false }
        $pattern.Invoke()
        return $true
    }
    if ($Request.op -ne 'lookup') { throw "Unknown UIA operation '$($Request.op)'." }
    $windowPattern = $null
    $modal = $node.TryGetCurrentPattern([Windows.Automation.WindowPattern]::Pattern, [ref]$windowPattern) -and $windowPattern.Current.IsModal
    $result = @{
        role = $node.Current.ControlType.ProgrammaticName
        enabled = $node.Current.IsEnabled
        focused = $node.Current.HasKeyboardFocus
        offscreen = $node.Current.IsOffscreen
        invoke = $available
        modal = $modal
    }
    if ($Request.details) {
        $bounds = $node.Current.BoundingRectangle
        $result.runtimeId = $node.GetRuntimeId()
        $result.focusable = $node.Current.IsKeyboardFocusable
        if (!$Browser) {
            $rawOffscreen = $node.GetCurrentPropertyValue($uia::IsOffscreenProperty, $true)
            $result.offscreenExplicit = if ($rawOffscreen -is [bool]) { $rawOffscreen }
        }
        $result.bounds = if (!$bounds.IsEmpty) {
            @{ x = $bounds.X; y = $bounds.Y; width = $bounds.Width; height = $bounds.Height }
        }
    }
    return $result
}

try {
    while ($line = [Console]::ReadLine()) {
        try { $reply = @{value = (Invoke-Request ($line | ConvertFrom-Json))} }
        catch { $reply = @{error = $_.Exception.GetBaseException().GetType().Name} }
        [Console]::WriteLine(($reply | ConvertTo-Json -Compress -Depth 6))
    }
} finally {
    if ($foreground -ne [IntPtr]::Zero -and [Chrovelleaf.FixtureWindow]::GetForegroundWindow() -ne $foreground) {
        $null = [Chrovelleaf.FixtureWindow]::SetForegroundWindow($foreground)
    }
}
