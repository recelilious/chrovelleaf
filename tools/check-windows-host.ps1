# SPDX-License-Identifier: Apache-2.0
# Use Windows PowerShell through tools/with-desktop.ps1.
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Executable)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class HostKeys {
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] public static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
}
'@
$automation = [Windows.Automation.AutomationElement]
$original = [HostKeys]::GetForegroundWindow()
$start = [Diagnostics.ProcessStartInfo]::new((Resolve-Path -LiteralPath $Executable).Path)
$start.UseShellExecute = $false
$start.EnvironmentVariables['SLINT_BACKEND'] = 'winit-software'
$app = [Diagnostics.Process]::Start($start)

function Wait-HostState([string]$Label, [scriptblock]$Check) {
    $deadline = [DateTime]::UtcNow.AddSeconds(5)
    do {
        if ($app.HasExited) { throw "Window exited while waiting for $Label" }
        try { $result = & $Check; if ($result) { return $result } }
        catch [Windows.Automation.ElementNotAvailableException] {}
        Start-Sleep -Milliseconds 25
    } while ([DateTime]::UtcNow -lt $deadline)
    if (!$window) { throw "Missing $Label" }
    $nodes = $window.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition)
    $seen = foreach ($node in $nodes) {
        $state = $node.Current
        if ($state.Name) { "$($state.Name) enabled=$($state.IsEnabled) focus=$($state.HasKeyboardFocus)" }
    }
    throw "Missing $Label. App controls $($seen -join ', ')"
}

function Get-HostControl([string]$Name) {
    $condition = [Windows.Automation.PropertyCondition]::new($automation::NameProperty, $Name)
    $window.FindFirst([Windows.Automation.TreeScope]::Descendants, $condition)
}

function Confirm-HostFocus([string]$Name) {
    $null = Wait-HostState "focus on $Name" { (Get-HostControl $Name).Current.HasKeyboardFocus }
    Write-Output "Focused $Name"
}

function Send-HostKey([byte]$Key, [switch]$Shift) {
    if ([HostKeys]::GetForegroundWindow() -ne $handle) { throw 'Foreground window changed.' }
    if ($Shift) { [HostKeys]::keybd_event(0x10, 0, 0, [UIntPtr]::Zero) }
    try {
        [HostKeys]::keybd_event($Key, 0, 0, [UIntPtr]::Zero)
        [HostKeys]::keybd_event($Key, 0, 2, [UIntPtr]::Zero)
    } finally {
        if ($Shift) { [HostKeys]::keybd_event(0x10, 0, 2, [UIntPtr]::Zero) }
    }
}

function Switch-CopiesLock([bool]$Locked) {
    Send-HostKey 0x75 # F6 is consumed by the app's winit filter.
    $null = Wait-HostState "Copies locked=$Locked" {
        $editor = Get-HostControl 'Copies'
        $editor -and $editor.Current.IsEnabled -ne $Locked
    }
}

try {
    $handle = Wait-HostState 'native window' {
        $app.Refresh()
        if ($app.MainWindowHandle -ne [IntPtr]::Zero -and $app.MainWindowTitle -eq 'Chrovelleaf print preview') {
            $app.MainWindowHandle
        }
    }
    $window = Wait-HostState 'UI Automation provider' {
        $candidate = $automation::FromHandle($handle)
        if ($candidate.FindFirst([Windows.Automation.TreeScope]::Descendants,
            [Windows.Automation.PropertyCondition]::new($automation::NameProperty, 'Status'))) { $candidate }
    }
    if ($window.Current.ProcessId -ne $app.Id) { throw 'Unexpected provider process.' }
    $null = [HostKeys]::SetForegroundWindow($handle)
    $null = Wait-HostState 'foreground' { [HostKeys]::GetForegroundWindow() -eq $handle }
    $status = Wait-HostState 'Status button' { Get-HostControl 'Status' }
    $status.SetFocus()
    Confirm-HostFocus 'Status'
    Send-HostKey 9
    Confirm-HostFocus 'Copies'
    Switch-CopiesLock $true
    Send-HostKey 9
    Confirm-HostFocus 'Review'
    Switch-CopiesLock $false
    Send-HostKey 9 -Shift
    Confirm-HostFocus 'Copies'
    Switch-CopiesLock $true
    Send-HostKey 9 -Shift
    Confirm-HostFocus 'Status'
    Switch-CopiesLock $false

    $review = Get-HostControl 'Review'
    $review.SetFocus()
    Confirm-HostFocus 'Review'
    Send-HostKey 0x20
    Confirm-HostFocus 'Queue job'
    if ($status.Current.IsEnabled) { throw 'A covered action is still enabled.' }
    Send-HostKey 0x75
    Send-HostKey 9
    Confirm-HostFocus 'Cancel'
    Send-HostKey 0x1b
    Confirm-HostFocus 'Review'
    if (!(Get-HostControl 'Copies').Current.IsEnabled) { throw 'F6 leaked through the modal.' }
    (Get-HostControl 'Queue').SetFocus()
    Confirm-HostFocus 'Queue'
    Send-HostKey 0x20
    $null = Wait-HostState 'open menu' { Get-HostControl 'Clear queue' }
    Send-HostKey 0x1b
    Confirm-HostFocus 'Queue'
    Send-HostKey 0x20
    $null = Wait-HostState 'reopened menu' { Get-HostControl 'Clear queue' }
    Send-HostKey 0x0d
    $null = Wait-HostState 'command result' { Get-HostControl 'Queue cleared' }
    Confirm-HostFocus 'Queue'
    if (!$app.CloseMainWindow() -or !$app.WaitForExit(3000) -or $app.ExitCode) {
        throw 'The Windows host did not shut down cleanly.'
    }
    Write-Output 'Host input, modal restoration and menu dismissal passed.'
} finally {
    if (!$app.HasExited) { $app.Kill(); $app.WaitForExit() }
    $app.Dispose()
    if ($original -ne [IntPtr]::Zero) { $null = [HostKeys]::SetForegroundWindow($original) }
}
