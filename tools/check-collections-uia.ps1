[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Fixture,
    [ValidateSet('initial', 'append', 'append-custom')][string]$LoadingState
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$fixtureArgs = if ($LoadingState) { "--loading-probe $LoadingState" } else { '--probe' }
$start = [System.Diagnostics.ProcessStartInfo]::new((Resolve-Path -LiteralPath $Fixture).Path, $fixtureArgs)
$start.UseShellExecute = $false
$start.CreateNoWindow = $true
$start.EnvironmentVariables['SLINT_SCALE_FACTOR'] = '1'
$client = [System.Diagnostics.Process]::Start($start)
try {
    $deadline = [datetime]::UtcNow.AddSeconds(8)
    $tree = [System.Windows.Automation.TreeScope]::Descendants
    $all = [System.Windows.Automation.Condition]::TrueCondition
    do {
        $client.Refresh()
        if ($client.HasExited) { throw 'The collections fixture exited before UI Automation connected.' }
        if ($client.MainWindowHandle -ne [IntPtr]::Zero) {
            $window = [System.Windows.Automation.AutomationElement]::FromHandle($client.MainWindowHandle)
            $list = $window.FindAll($tree, $all) | Where-Object Current -ne $null | Where-Object {
                $_.Current.Name -eq 'Files' -and $_.Current.ControlType -eq [System.Windows.Automation.ControlType]::List
            } | Select-Object -First 1
        }
        if ($null -ne $list) { break }
        Start-Sleep -Milliseconds 100
    } while ([datetime]::UtcNow -lt $deadline)
    if ($null -eq $list) { throw 'UI Automation did not expose the Files list.' }

    if ($LoadingState) {
        $expected = @{
            initial = 'Loading…'
            append = 'Loading more…'
            'append-custom' = 'Fetching files'
        }[$LoadingState]
        $progress = @($list.FindAll($tree, $all) | Where-Object {
            $_.Current.ControlType -eq [System.Windows.Automation.ControlType]::ProgressBar
        })
        if ($progress.Count -ne 1 -or $progress[0].Current.Name -ne $expected -or
            $progress[0].Current.IsKeyboardFocusable -or $progress[0].Current.IsOffscreen) {
            throw "UI Automation did not expose one visible nonfocusable progress bar named '$expected'."
        }
        $range = $null
        if ($progress[0].TryGetCurrentPattern([System.Windows.Automation.RangeValuePattern]::Pattern, [ref]$range)) {
            throw 'Indeterminate loading exposed a numeric range.'
        }
        [pscustomobject]@{ state = $LoadingState; name = $progress[0].Current.Name; role = 'ProgressBar'; range = $false } |
            ConvertTo-Json -Compress
        return
    }

    $items = @($list.FindAll($tree, $all) | Where-Object {
        $_.Current.ControlType -eq [System.Windows.Automation.ControlType]::ListItem
    })
    $alpha = $items | Where-Object { $_.Current.Name -eq 'Alpha' } | Select-Object -First 1
    $bravo = $items | Where-Object { $_.Current.Name -eq 'Bravo' } | Select-Object -First 1
    if ($items.Count -gt 6 -or $null -eq $alpha -or $null -eq $bravo -or $bravo.Current.IsEnabled) {
        throw 'UI Automation list item names, disabled state or realization did not match the fixture.'
    }
    $selection = $null
    $pattern = [System.Windows.Automation.SelectionItemPattern]::Pattern
    $selectionAvailable = $alpha.TryGetCurrentPattern($pattern, [ref]$selection)
    $selected = if ($selectionAvailable) { $selection.Current.IsSelected } else { $null }
    if ($selectionAvailable -and !$selected) { throw 'UI Automation reported Alpha as unselected.' }
    $check = $alpha.FindAll($tree, $all) | Where-Object {
        $_.Current.ControlType -eq [System.Windows.Automation.ControlType]::CheckBox
    } | Select-Object -First 1
    $toggle = $null
    if ($null -eq $check -or $check.Current.Name -ne 'Select Alpha' -or
        !$check.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$toggle) -or
        $toggle.Current.ToggleState -ne [System.Windows.Automation.ToggleState]::On) {
        throw 'UI Automation did not expose the selected Alpha checkbox.'
    }
    $toggle.Toggle()
    $deadline = [datetime]::UtcNow.AddSeconds(2)
    while ($toggle.Current.ToggleState -eq [System.Windows.Automation.ToggleState]::On -and
        [datetime]::UtcNow -lt $deadline) {
        Start-Sleep -Milliseconds 50
    }
    if ($toggle.Current.ToggleState -ne [System.Windows.Automation.ToggleState]::Off -or
        ($selectionAvailable -and $selection.Current.IsSelected)) {
        throw 'The shared checkbox action did not clear the row selection.'
    }
    $invoke = $null
    [pscustomobject]@{
        list = $list.Current.Name
        items = @($items | ForEach-Object { $_.Current.Name })
        disabled = $bravo.Current.Name
        alphaSelectionPattern = $selectionAvailable
        alphaSelected = $selected
        alphaCheckbox = $check.Current.Name
        alphaCheckboxAfterToggle = $toggle.Current.ToggleState.ToString()
        alphaInvokePattern = $alpha.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$invoke)
    } | ConvertTo-Json -Compress
} finally {
    if (!$client.HasExited) {
        $null = $client.CloseMainWindow()
        if (!$client.WaitForExit(2000)) { $client.Kill() }
    }
    $client.Dispose()
}
