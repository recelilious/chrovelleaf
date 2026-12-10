[CmdletBinding()]
param([Parameter(Mandatory)][string]$Fixture)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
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
    $save.SetFocus()
    $focused = Wait-WindowState 'keyboard focus on Save' {
        $button = Get-ExampleButton
        if ($button -and $button.Current.Name -ceq 'Save' -and $button.Current.HasKeyboardFocus) { $button }
    }
    $identity = $focused.GetRuntimeId() -join ','
    # Send VK_SPACE down and up only to this HWND, even if another app takes focus.
    if (-not [FirstWindow]::PostMessage($handle, 0x100, [IntPtr]0x20, [IntPtr]0x00390001) -or
        -not [FirstWindow]::PostMessage($handle, 0x101, [IntPtr]0x20, [IntPtr]0xC0390001L)) {
        throw 'Could not deliver Space to the example.'
    }
    $saved = Wait-WindowState 'the Saved label after Space' {
        $button = Get-ExampleButton
        if ($button -and $button.Current.Name -ceq 'Saved') { $button }
    }
    if (!$identity -or ($saved.GetRuntimeId() -join ',') -ne $identity) {
        throw 'The accessible button changed identity.'
    }
    'Verified the focused Save button changed to Saved after directed Space.'
} finally {
    if (!$app.HasExited) {
        [void]$app.CloseMainWindow()
        if (!$app.WaitForExit(5000)) { $app.Kill() }
    }
    $app.Dispose()
}
