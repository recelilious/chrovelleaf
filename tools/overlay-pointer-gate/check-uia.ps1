# SPDX-License-Identifier: Apache-2.0
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Executable, [switch]$ExpectSeparator)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class PopoverMouse {
    [StructLayout(LayoutKind.Sequential)] public struct Point { public int X; public int Y; }
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out Point point);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern void mouse_event(uint flags, int dx, int dy, int data, IntPtr extra);
}
'@
$automation = [Windows.Automation.AutomationElement]
$start = [Diagnostics.ProcessStartInfo]::new((Resolve-Path -LiteralPath $Executable).Path, '--probe-general-popover-ax')
$start.UseShellExecute = $false
$start.EnvironmentVariables['SLINT_SLOW_ANIMATIONS'] = '24'
$client = [Diagnostics.Process]::Start($start)
$originalCursor = [PopoverMouse+Point]::new()
$restoreCursor = [PopoverMouse]::GetCursorPos([ref]$originalCursor)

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

function Point-At($Node) {
    $bounds = $Node.Current.BoundingRectangle
    if ($bounds.IsEmpty -or ![PopoverMouse]::SetCursorPos(
        [int]($bounds.X + $bounds.Width / 2), [int]($bounds.Y + $bounds.Height / 2))) {
        throw "Could not position the pointer over $($Node.Current.Name)."
    }
    Start-Sleep -Milliseconds 100
    return $bounds.ToString()
}

try {
    $null = Wait-Element 'Independent child'
    if ($ExpectSeparator) {
        $divider = Wait-Element 'Combined probe divider'
        if ($divider.Current.ControlType -ne [Windows.Automation.ControlType]::Separator) {
            throw 'The combined application did not expose a native UI Automation separator.'
        }
        Write-Output 'Verified a native UI Automation separator in the Popover window.'
    }
    Start-Sleep -Milliseconds 5000
    $close = Wait-Element 'Close independent probe'
    Invoke-Button $close
    $live = Wait-Element 'Updated independent child'
    $focused = $live.Current.HasKeyboardFocus
    Invoke-Button $live
    $null = Wait-Element 'Independent action received'
    $null = [PopoverMouse]::SetForegroundWindow($client.MainWindowHandle)
    $clickBounds = Point-At (Wait-Element 'Underlying click target')
    [PopoverMouse]::mouse_event(0x0002, 0, 0, 0, [IntPtr]::Zero)
    [PopoverMouse]::mouse_event(0x0004, 0, 0, 0, [IntPtr]::Zero)
    $null = Wait-Element 'Underlying click received'
    $wheelBounds = Point-At (Wait-Element 'Underlying scroll target')
    [PopoverMouse]::mouse_event(0x0800, 0, 0, -120, [IntPtr]::Zero)
    $null = Wait-Element 'Underlying wheel received'
    if (!(Wait-Element 'Updated independent child')) { throw 'Native input missed the live exit.' }
    $null = Wait-Element 'Updated independent child' -Absent
    @{provider = 'UI Automation'; invocation = 'delivered'; focusedDuringExit = $focused;
        realMouseClick = 'passed-through'; realMouseWheel = 'passed-through'; childRemoved = $true;
        clickBounds = $clickBounds; wheelBounds = $wheelBounds; animationSlowdown = 24} | ConvertTo-Json -Compress
} catch {
    if ($wheelBounds) { Write-Output "Native wheel target bounds: $wheelBounds" }
    throw
} finally {
    if ($restoreCursor) { $null = [PopoverMouse]::SetCursorPos($originalCursor.X, $originalCursor.Y) }
    if (!$client.HasExited) {
        $null = $client.CloseMainWindow()
        if (!$client.WaitForExit(2000)) { $client.Kill() }
    }
    $client.Dispose()
}
