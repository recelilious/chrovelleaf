[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Fixture,
    [switch]$FocusWithTab
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
. (Join-Path $PSScriptRoot 'fixture-window.ps1')
$fw = [Chrovelleaf.FixtureWindow]
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class FirstWindow {
    [DllImport("user32.dll")]
    public static extern bool PostMessage(IntPtr window, uint message, IntPtr key, IntPtr data);
}
"@

function Wait-WindowState([string]$Description, [ScriptBlock]$Check) {
    $deadline = [DateTime]::UtcNow.AddSeconds(12)
    do {
        $app.Refresh()
        if ($app.HasExited) { throw "Example exited while waiting for $Description." }
        $result = & $Check
        if ($result) { return $result }
        Start-Sleep -Milliseconds 100
    } while ([DateTime]::UtcNow -lt $deadline)
    throw "Timed out waiting for $Description."
}

# Post a key pair to the example HWND. The top two bits mark a released key.
function Send-ExampleKey([int]$VirtualKey, [int]$ScanCode) {
    if ($FocusWithTab -and $fw::GetForegroundWindow() -ne $handle) {
        throw 'The example lost the foreground before input.'
    }
    $down = [long](1 + ($ScanCode -shl 16))
    $up = $down -bor 0xC0000000L
    if (-not [FirstWindow]::PostMessage($handle, 0x100, [IntPtr]$VirtualKey, [IntPtr]$down) -or
        -not [FirstWindow]::PostMessage($handle, 0x101, [IntPtr]$VirtualKey, [IntPtr]$up)) {
        throw "Could not deliver virtual key $VirtualKey to the example."
    }
}

function Get-ExampleButton {
    if ($app.MainWindowHandle -ne $handle) { throw 'The example window changed.' }
    # Reacquire the provider on each poll while the Slint accessibility tree starts up.
    $window = [System.Windows.Automation.AutomationElement]::FromHandle($handle)
    $buttons = $window.FindAll([System.Windows.Automation.TreeScope]::Descendants, $buttonCondition)
    if ($buttons.Count -eq 0) { return }
    if ($buttons.Count -ne 1 -or $buttons[0].Current.ProcessId -ne $app.Id) {
        throw 'Expected exactly one button owned by the example.'
    }
    return $buttons[0]
}

$buttonCondition = [System.Windows.Automation.PropertyCondition]::new(
    [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
    [System.Windows.Automation.ControlType]::Button)
$path = (Resolve-Path -LiteralPath $Fixture).ProviderPath
$previous = $fw::GetForegroundWindow()
$app = Start-Process -FilePath $path -PassThru -WindowStyle Hidden
try {
    $handle = Wait-WindowState 'the Chrovelleaf example window' {
        if ($app.MainWindowHandle -ne 0 -and $app.MainWindowTitle -ceq 'Chrovelleaf example') {
            $app.MainWindowHandle
        }
    }
    $save = Wait-WindowState 'an enabled Save button' {
        $button = Get-ExampleButton
        if ($button -and $button.Current.Name -ceq 'Save' -and $button.Current.IsEnabled) { $button }
    }
    if ($FocusWithTab -and $fw::GetForegroundWindow() -ne $handle) {
        # Directed messages can reach a background HWND while UIA still reports
        # keyboard focus in a different application. Activate only this window.
        Write-Verbose 'The example opened in the background. Requesting foreground ownership.'
        [void]$fw::SetForegroundWindow($handle)
        if ($fw::GetForegroundWindow() -ne $handle) {
            # Windows can refuse a background process's activation request.
            # Use the owned title bar, never the Save button or a covering app.
            $bounds = [System.Windows.Automation.AutomationElement]::FromHandle($handle).Current.BoundingRectangle
            [void]$fw::ActivateHitPoint($handle, [int]($bounds.Left + $bounds.Width / 2), [int]($bounds.Top + 14))
        }
        $save = Wait-WindowState 'the example to own the foreground before Tab' {
            if ($fw::GetForegroundWindow() -ne $handle) { return }
            $button = Get-ExampleButton
            if ($button -and $button.Current.Name -ceq 'Save' -and $button.Current.IsEnabled) { $button }
        }
    }
    $identity = $save.GetRuntimeId() -join ','
    if (!$identity) { throw 'Save has no accessible identity.' }
    if ($FocusWithTab) {
        if ($save.Current.HasKeyboardFocus) { throw 'Save already has focus before Tab.' }
        Send-ExampleKey 0x09 0x0F
    } else {
        $save.SetFocus()
    }
    $focused = Wait-WindowState 'keyboard focus on Save' {
        if ($FocusWithTab -and $fw::GetForegroundWindow() -ne $handle) {
            throw 'The example lost the foreground after Tab.'
        }
        $button = Get-ExampleButton
        if ($button -and $button.Current.Name -ceq 'Save' -and $button.Current.HasKeyboardFocus) { $button }
    }
    if (($focused.GetRuntimeId() -join ',') -ne $identity) { throw 'Focus moved to a different Save button.' }
    Send-ExampleKey 0x20 0x39
    $saved = Wait-WindowState 'the Saved label after Space' {
        if ($FocusWithTab -and $fw::GetForegroundWindow() -ne $handle) {
            throw 'The example lost the foreground after Space.'
        }
        $button = Get-ExampleButton
        if ($button -and $button.Current.Name -ceq 'Saved') { $button }
    }
    if (($saved.GetRuntimeId() -join ',') -ne $identity) {
        throw 'The accessible button changed identity.'
    }
    if ($FocusWithTab) {
        if (!$saved.Current.HasKeyboardFocus) { throw 'Saved lost keyboard focus after Space.' }
        'Verified Tab focused Save and Space changed the same focused button to Saved.'
    } else {
        'Verified the focused Save button changed to Saved after directed Space.'
    }
} finally {
    if ($FocusWithTab -and $previous -ne [IntPtr]::Zero -and $handle -and
        $fw::GetForegroundWindow() -eq $handle) {
        [void]$fw::SetForegroundWindow($previous)
    }
    if (!$app.HasExited) {
        [void]$app.CloseMainWindow()
        if (!$app.WaitForExit(5000)) { $app.Kill() }
    }
    $app.Dispose()
}
