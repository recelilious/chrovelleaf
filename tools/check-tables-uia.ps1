[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Executable,
    [Parameter(Mandatory)][string]$Output
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$start = [System.Diagnostics.ProcessStartInfo]::new((Resolve-Path -LiteralPath $Executable).Path)
$start.UseShellExecute = $false
$start.CreateNoWindow = $true
$start.EnvironmentVariables['SLINT_SCALE_FACTOR'] = '1'
$child = [System.Diagnostics.Process]::Start($start)
$scope = [System.Windows.Automation.TreeScope]::Descendants
$any = [System.Windows.Automation.Condition]::TrueCondition

function Find-Node($root, [string]$Name, [string]$Role) {
    $root.FindAll($scope, $any) | Where-Object {
        $_.Current.Name -ceq $Name -and $_.Current.ControlType.ProgrammaticName -eq "ControlType.$Role"
    } | Select-Object -First 1
}

try {
    $deadline = [DateTime]::UtcNow.AddSeconds(12)
    do {
        $child.Refresh()
        if ($child.HasExited) { throw "The tables example exited with code $($child.ExitCode)." }
        if ($child.MainWindowHandle -ne [IntPtr]::Zero) {
            $window = [System.Windows.Automation.AutomationElement]::FromHandle($child.MainWindowHandle)
            $table = Find-Node $window 'Inventory' 'Table'
            $tree = Find-Node $window 'Folders' 'Tree'
            if ($table -and $tree) { break }
        }
        Start-Sleep -Milliseconds 100
    } while ([DateTime]::UtcNow -lt $deadline)
    if (!$table -or !$tree) { throw 'The named Table and Tree did not appear in UI Automation.' }

    $bravo = Find-Node $table 'Bravo' 'ListItem'
    $archive = Find-Node $tree 'Archive' 'ListItem'
    if (!$bravo -or !$archive -or $bravo.Current.IsEnabled -or $archive.Current.IsEnabled) {
        throw 'The disabled table and tree items did not appear with disabled state.'
    }
    $disabledNames = @($bravo.Current.Name, $archive.Current.Name)
    $check = Find-Node $table 'Alpha' 'CheckBox'
    $toggle = $null
    if (!$check -or !$check.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$toggle)) {
        throw 'The table checkbox did not expose TogglePattern.'
    }
    $toggle.Toggle()
    $deadline = [DateTime]::UtcNow.AddSeconds(2)
    while ($toggle.Current.ToggleState -eq [System.Windows.Automation.ToggleState]::Off -and [DateTime]::UtcNow -lt $deadline) {
        Start-Sleep -Milliseconds 50
    }
    if ($toggle.Current.ToggleState -ne [System.Windows.Automation.ToggleState]::On) {
        throw 'The table checkbox toggle did not select Alpha.'
    }

    $expand = Find-Node $tree 'Expand Documents' 'Button'
    $invoke = $null
    if (!$expand -or !$expand.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$invoke)) {
        throw 'The tree branch expander did not expose InvokePattern.'
    }
    $invoke.Invoke()
    $deadline = [DateTime]::UtcNow.AddSeconds(2)
    do {
        $reports = Find-Node $tree 'Reports' 'ListItem'
        if ($reports) { break }
        Start-Sleep -Milliseconds 50
    } while ([DateTime]::UtcNow -lt $deadline)
    if (!$reports) { throw 'The expander did not expose the Reports branch.' }

    $record = [pscustomobject]@{
        table = $table.Current.ControlType.ProgrammaticName
        tree = $tree.Current.ControlType.ProgrammaticName
        disabled = $disabledNames
        alphaToggle = $toggle.Current.ToggleState.ToString()
        expandedChild = $reports.Current.Name
    } | ConvertTo-Json -Compress
    $record | Set-Content -LiteralPath $Output -Encoding utf8
    $record
} finally {
    if (!$child.HasExited) {
        $null = $child.CloseMainWindow()
        if (!$child.WaitForExit(2000)) { $child.Kill() }
    }
    $child.Dispose()
}
