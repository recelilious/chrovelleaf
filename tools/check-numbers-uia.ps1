[CmdletBinding()]
param([Parameter(Mandatory)][string]$Executable)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class NumericFixtureWindow {
    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool PostMessage(IntPtr window, uint message, IntPtr key, IntPtr data);
}
'@

function Find-Control($Root, [string]$Name, $Type) {
    $nameCondition = [System.Windows.Automation.PropertyCondition]::new(
        [System.Windows.Automation.AutomationElement]::NameProperty, $Name)
    $typeCondition = [System.Windows.Automation.PropertyCondition]::new(
        [System.Windows.Automation.AutomationElement]::ControlTypeProperty, $Type)
    $condition = [System.Windows.Automation.AndCondition]::new($nameCondition, $typeCondition)
    $matches = $Root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $condition)
    if ($matches.Count -gt 1) { throw "Duplicate native control '$Name'." }
    if ($matches.Count -eq 1) { return $matches[0] }
}

function Wait-Value($Pattern, [double]$Expected) {
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        if ([Math]::Abs($Pattern.Current.Value - $Expected) -lt 0.001) { return }
        Start-Sleep -Milliseconds 50
    }
    throw "Automation value is $($Pattern.Current.Value), expected $Expected."
}

$child = Start-Process -FilePath $Executable -WindowStyle Hidden -PassThru
try {
    $deadline = [DateTime]::UtcNow.AddSeconds(12)
    do {
        $child.Refresh()
        if ($child.HasExited) { throw "Numeric example exited with $($child.ExitCode)." }
        if ($child.MainWindowHandle -ne 0) {
            $root = [System.Windows.Automation.AutomationElement]::FromHandle($child.MainWindowHandle)
            $opacity = Find-Control $root 'Opacity' ([System.Windows.Automation.ControlType]::Slider)
            if ($null -ne $opacity) { break }
        }
        Start-Sleep -Milliseconds 100
    } while ([DateTime]::UtcNow -lt $deadline)
    if ($null -eq $opacity) { throw 'Native Opacity slider was not exposed.' }

    $pattern = [System.Windows.Automation.RangeValuePattern]::Pattern
    $single = $opacity.GetCurrentPattern($pattern)
    $start = Find-Control $root 'Playback interval Minimum' ([System.Windows.Automation.ControlType]::Slider)
    $end = Find-Control $root 'Playback interval Maximum' ([System.Windows.Automation.ControlType]::Slider)
    if ($null -eq $start -or $null -eq $end) { throw 'RangeSlider accessible endpoints were not exposed.' }
    $low = $start.GetCurrentPattern($pattern)
    $high = $end.GetCurrentPattern($pattern)
    if ($low.Current.Maximum -ne 75 -or $high.Current.Minimum -ne 25 -or $single.Current.SmallChange -ne 1) {
        throw 'Numeric bounds or step differ from the fixture.'
    }
    $single.SetValue(62)
    Wait-Value $single 62
    $opacity.SetFocus()
    if (-not [NumericFixtureWindow]::PostMessage($child.MainWindowHandle, 0x0100, [IntPtr]0x27, [IntPtr]0x014D0001) -or
        -not [NumericFixtureWindow]::PostMessage($child.MainWindowHandle, 0x0101, [IntPtr]0x27, [IntPtr]0xC14D0001L)) {
        throw 'Could not post the arrow key to the numeric example window.'
    }
    Wait-Value $single 63
    $high.SetValue(68)
    Wait-Value $high 68
    if ($low.Current.Maximum -ne 68) { throw 'The lower thumb reachable bound did not follow the upper thumb.' }

    $input = Find-Control $root 'Copies' ([System.Windows.Automation.ControlType]::Edit)
    $increase = Find-Control $root 'Increase Copies' ([System.Windows.Automation.ControlType]::Button)
    if ($null -eq $input -or $null -eq $increase) { throw 'Editable Amount or its increase button was not exposed.' }
    $edit = $input.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
    $edit.SetValue('6')
    Wait-Value $edit 7
    $increase.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
    Wait-Value $edit 9

    [PSCustomObject]@{
        NumberField = @{ role = 'Edit'; valueAfterSet = 7; valueAfterInvoke = $edit.Current.Value }
        Slider = @{ role = 'Slider'; valueAfterSet = 62; valueAfterWindowKey = $single.Current.Value;
            step = $single.Current.SmallChange }
        RangeSlider = @{ role = 'Slider'; minimum = $low.Current.Value; maximum = $high.Current.Value;
            lowerThumbMaximum = $low.Current.Maximum; upperThumbMinimum = $high.Current.Minimum }
    } | ConvertTo-Json -Depth 3
} finally {
    if (!$child.HasExited) { $child.Kill(); $child.WaitForExit() }
    $child.Dispose()
}
