# SPDX-License-Identifier: Apache-2.0
#requires -Version 7
# Run the text-fields example through tools/with-desktop.ps1 using synthetic data only.
param([Parameter(Mandatory)][string]$Fixture)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$startInfo = [Diagnostics.ProcessStartInfo]::new((Resolve-Path -LiteralPath $Fixture).Path)
$startInfo.UseShellExecute = $false
$startInfo.CreateNoWindow = $true
$startInfo.Environment['SLINT_BACKEND'] = 'winit-software'
$startInfo.Environment['SLINT_SCALE_FACTOR'] = '1'
$startInfo.ArgumentList.Add('--password')
$app = [Diagnostics.Process]::Start($startInfo)
try {
    $end = [DateTime]::UtcNow.AddSeconds(12)
    do {
        Start-Sleep -Milliseconds 80
        $app.Refresh()
        if ($app.HasExited) { throw 'The example exited before inspection.' }
        $window = $app.MainWindowHandle
        if ($window -ne [IntPtr]::Zero) {
            $root = [Windows.Automation.AutomationElement]::FromHandle($window)
            $all = $root.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition)
            $editors = @($all | Where-Object { $_.Current.ControlType -eq [Windows.Automation.ControlType]::Edit })
        }
    } until ($editors.Count -ge 2 -or [DateTime]::UtcNow -gt $end)
    if ($editors.Count -ne 2 -or $root.Current.ProcessId -ne $app.Id) { throw 'Expected two editors in the example.' }
    foreach ($node in $all) {
        if ($node.Current.Name.Contains('demo-only') -or $node.Current.HelpText.Contains('demo-only')) {
            throw 'A metadata field contains the synthetic password.'
        }
    }
    foreach ($label in 'Password', 'Account') {
        $matchesByName = @($editors | Where-Object { $_.Current.Name -eq $label })
        if ($matchesByName.Count -ne 1) { throw "Missing or duplicate $label editor." }
        $editor = $matchesByName[0]
        if ($editor.Current.IsPassword -ne ($label -eq 'Password')) { throw "Incorrect $label role." }
        $value = $editor.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).Current.Value
        $text = $editor.GetCurrentPattern([Windows.Automation.TextPattern]::Pattern).DocumentRange.GetText(-1)
        foreach ($result in $value, $text) {
            if ($label -eq 'Password' -and $result -cne ([string][char]0x25cf * 9)) {
                throw 'The password range or value differs from the expected mask.'
            }
            if ($label -eq 'Account' -and $result -cne 'example-account') {
                throw 'Unexpected ordinary value or range.'
            }
        }
    }
    Write-Output 'Password and ordinary editor roles, metadata, values and text ranges passed.'
} finally {
    if (!$app.HasExited) {
        [void]$app.CloseMainWindow()
        if (!$app.WaitForExit(3000)) { $app.Kill() }
    }
    $app.Dispose()
}
