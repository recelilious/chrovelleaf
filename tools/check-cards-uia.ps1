[CmdletBinding()]
param([Parameter(Mandatory)][string]$Fixture)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$descendants = [System.Windows.Automation.TreeScope]::Descendants
$condition = [System.Windows.Automation.Condition]::TrueCondition
$listType = [System.Windows.Automation.ControlType]::List
$itemType = [System.Windows.Automation.ControlType]::ListItem
$buttonType = [System.Windows.Automation.ControlType]::Button
$checkType = [System.Windows.Automation.ControlType]::CheckBox
$selectionType = [System.Windows.Automation.SelectionItemPattern]::Pattern
$toggleType = [System.Windows.Automation.TogglePattern]::Pattern

foreach ($case in @(@{ argument = 'cards'; name = 'Cards' }, @{ argument = 'boxes'; name = 'Options' })) {
    $start = [System.Diagnostics.ProcessStartInfo]::new((Resolve-Path -LiteralPath $Fixture).Path, "--uia $($case.argument)")
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.EnvironmentVariables['SLINT_SCALE_FACTOR'] = '1'
    $client = [System.Diagnostics.Process]::Start($start)
    try {
        $list = $null
        $deadline = [datetime]::UtcNow.AddSeconds(8)
        do {
            $client.Refresh()
            if ($client.HasExited) { throw 'The Cards fixture exited before UI Automation connected.' }
            if ($client.MainWindowHandle -ne [IntPtr]::Zero) {
                $window = [System.Windows.Automation.AutomationElement]::FromHandle($client.MainWindowHandle)
                $list = $window.FindAll($descendants, $condition) | Where-Object {
                    $_.Current.ControlType -eq $listType -and $_.Current.Name -eq $case.name
                } | Select-Object -First 1
            }
            if ($list) { break }
            Start-Sleep -Milliseconds 100
        } while ([datetime]::UtcNow -lt $deadline)
        if (!$list) { throw "Missing UI Automation list $($case.name)." }

        $items = @($list.FindAll($descendants, $condition) | Where-Object { $_.Current.ControlType -eq $itemType })
        $amber = $items | Where-Object { $_.Current.Name -eq 'Amber' } | Select-Object -First 1
        $berth = $items | Where-Object { $_.Current.Name -eq 'Berth' } | Select-Object -First 1
        if (!$amber -or !$berth -or $berth.Current.IsEnabled) { throw 'The enabled or disabled item did not match the fixture.' }
        $selection = $null
        $selectionAvailable = $amber.TryGetCurrentPattern($selectionType, [ref]$selection)
        if ($selectionAvailable -and !$selection.Current.IsSelected) { throw 'UI Automation reported Amber as unselected.' }
        $nested = @($amber.FindAll($descendants, $condition))
        $action = $nested | Where-Object { $_.Current.ControlType -eq $buttonType -and $_.Current.Name -eq 'Card details' } |
            Select-Object -First 1
        $check = $nested | Where-Object { $_.Current.ControlType -eq $checkType } | Select-Object -First 1
        $toggle = $null
        if ($case.argument -eq 'cards') {
            if (!$action) { throw 'The Cards item lost its nested Details button.' }
            if (!$check) { throw 'The Cards item lost its checkbox.' }
            if (!$check.TryGetCurrentPattern($toggleType, [ref]$toggle)) { throw 'The Cards checkbox lacks a Toggle pattern.' }
            if ($toggle.Current.ToggleState -ne [System.Windows.Automation.ToggleState]::On) { throw 'The selected Cards checkbox was not On.' }
            $toggle.Toggle()
            $deadline = [datetime]::UtcNow.AddSeconds(2)
            do {
                if ($toggle.Current.ToggleState -eq [System.Windows.Automation.ToggleState]::Off) { break }
                Start-Sleep -Milliseconds 30
            } while ([datetime]::UtcNow -lt $deadline)
            if ($toggle.Current.ToggleState -ne [System.Windows.Automation.ToggleState]::Off) {
                throw 'The Cards checkbox action left selection unchanged.'
            }
        } elseif ($check) {
            throw 'The SelectBox visual checkbox added a second semantic control.'
        }
        [pscustomobject]@{
            list = $list.Current.Name
            items = @($items | ForEach-Object { $_.Current.Name })
            disabled = $berth.Current.Name
            selectionItemPattern = $selectionAvailable
            nestedAction = if ($action) { $action.Current.Name } else { $null }
            checkboxAfterToggle = if ($toggle) { $toggle.Current.ToggleState.ToString() } else { $null }
        } | ConvertTo-Json -Compress
    } finally {
        if (!$client.HasExited) {
            $null = $client.CloseMainWindow()
            if (!$client.WaitForExit(2000)) { $client.Kill() }
        }
        $client.Dispose()
    }
}
