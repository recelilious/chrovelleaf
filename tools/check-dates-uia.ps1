[CmdletBinding()]
param([Parameter(Mandatory)][string]$Fixture)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes

function Find-NamedControl($Window, [string]$Name) {
    $condition = [System.Windows.Automation.PropertyCondition]::new(
        [System.Windows.Automation.AutomationElement]::NameProperty, $Name)
    $Window.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $condition)
}

$start = [System.Diagnostics.ProcessStartInfo]::new((Resolve-Path -LiteralPath $Fixture).Path)
$start.UseShellExecute = $false
$start.CreateNoWindow = $true
$start.EnvironmentVariables['SLINT_BACKEND'] = 'winit-software'
$client = [System.Diagnostics.Process]::Start($start)
try {
    $expected = [ordered]@{
        'One date, February 2024' = 'ControlType.Group'
        'Date range, February 2024' = 'ControlType.Group'
        'Date, Month' = 'ControlType.Spinner'
        'Time, Hour' = 'ControlType.Spinner'
        'Pick a date, Month' = 'ControlType.Spinner'
        'Pick a range, Start date, Month' = 'ControlType.Spinner'
        'Pick a range, End date, Month' = 'ControlType.Spinner'
        'Previous month' = 'ControlType.Button'
        'Calendar' = 'ControlType.Button'
    }
    $deadline = [datetime]::UtcNow.AddSeconds(10)
    $observations = [ordered]@{}
    do {
        if ($client.HasExited) { throw 'The date fixture closed before the UI Automation probe.' }
        $client.Refresh()
        if ($client.MainWindowHandle -ne [IntPtr]::Zero) {
            $window = [System.Windows.Automation.AutomationElement]::FromHandle($client.MainWindowHandle)
            foreach ($name in $expected.Keys) {
                if ($observations.Contains($name)) { continue }
                $control = Find-NamedControl $window $name
                if ($null -eq $control) { continue }
                $patterns = @($control.GetSupportedPatterns() | ForEach-Object { $_.ProgrammaticName })
                $value = $null
                $pattern = $null
                if ($control.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$pattern)) {
                    $value = $pattern.Current.Value
                }
                $observations[$name] = @{ role = $control.Current.ControlType.ProgrammaticName; patterns = $patterns; value = $value }
            }
        }
        if ($observations.Count -eq $expected.Count) { break }
        Start-Sleep -Milliseconds 100
    } while ([datetime]::UtcNow -lt $deadline)

    foreach ($name in $expected.Keys) {
        if (!$observations.Contains($name)) { throw "UI Automation could not find $name." }
        if ($observations[$name].role -ne $expected[$name]) {
            throw "Unexpected role for $name, observed $($observations[$name].role)."
        }
    }

    $previous = Find-NamedControl $window 'Previous month'
    $previous.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
    $trigger = Find-NamedControl $window 'Calendar'
    $expand = $trigger.GetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern)
    $expand.Expand()
    $deadline = [datetime]::UtcNow.AddSeconds(5)
    do {
        $paged = Find-NamedControl $window 'One date, January 2024'
        $dialogCalendar = Find-NamedControl $window 'Pick a date, February 2024'
        if ($paged -and $dialogCalendar -and $expand.Current.ExpandCollapseState -eq 'Expanded') { break }
        Start-Sleep -Milliseconds 50
    } while ([datetime]::UtcNow -lt $deadline)
    if (!$paged -or !$dialogCalendar -or $expand.Current.ExpandCollapseState -ne 'Expanded') {
        throw 'UI Automation did not page the calendar and expand the date picker.'
    }
    [ordered]@{ controls = $observations; previousMonth = $paged.Current.Name; expandedCalendar = $dialogCalendar.Current.Name } |
        ConvertTo-Json -Depth 5 -Compress
} finally {
    if (!$client.HasExited) {
        $null = $client.CloseMainWindow()
        if (!$client.WaitForExit(2000)) { $client.Kill() }
    }
    $client.Dispose()
}
