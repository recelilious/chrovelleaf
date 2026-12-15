# SPDX-License-Identifier: Apache-2.0
[CmdletBinding()]
param(
    [Parameter(Mandatory)][int]$ProcessId,
    [Parameter(Mandatory)][ValidateSet('chromium', 'extended', 'stock')][string]$Mode,
    [string]$ExpectedNames = '',
    [switch]$ActivateCopy
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
if (!('Chrovelleaf.FixtureWindow' -as [type])) { . (Join-Path $PSScriptRoot '../fixture-window.ps1') }
$element = [Windows.Automation.AutomationElement]
$types = [Windows.Automation.ControlType]
$descendants = [Windows.Automation.TreeScope]::Descendants
$process = Get-Process -Id $ProcessId
$gridType = if ($Mode -eq 'stock') { $types::List } else { $types::DataGrid }
$rowType = if ($Mode -eq 'stock') { $types::ListItem } else { $types::DataItem }
$expected = @($ExpectedNames.Split(',', [StringSplitOptions]::RemoveEmptyEntries) | Sort-Object)

function Find-Control($Parent, $Type, [string]$Name) {
    $condition = [Windows.Automation.AndCondition]::new(
        [Windows.Automation.PropertyCondition]::new($element::ControlTypeProperty, $Type),
        [Windows.Automation.PropertyCondition]::new($element::NameProperty, $Name))
    $Parent.FindFirst($descendants, $condition)
}

function Read-Selection($Window) {
    $foreground = [Chrovelleaf.FixtureWindow]::GetForegroundWindow()
    if ($foreground -ne $process.MainWindowHandle) { return }
    $grid = Find-Control $Window $gridType 'Items'
    $copy = Find-Control $Window $types::Button 'Copy'
    $focus = $element::FocusedElement
    if (!$grid -or !$copy -or !$focus -or ![Windows.Automation.Automation]::Compare($copy, $focus)) { return }
    $pattern = $grid.GetCurrentPattern([Windows.Automation.SelectionPattern]::Pattern).Current
    if ($Mode -ne 'stock' -and !$pattern.CanSelectMultiple) { throw 'The grid no longer reports multiple selection.' }
    $rows = foreach ($name in 'First', 'Second', 'Third') {
        $row = Find-Control $grid $rowType $name
        if (!$row) { return }
        $item = $row.GetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern).Current
        if (!$item.SelectionContainer -or ![Windows.Automation.Automation]::Compare($grid, $item.SelectionContainer)) {
            throw "Unexpected selection container for $name."
        }
        [ordered]@{name = $name; id = $row.GetRuntimeId() -join '.'; selected = $item.IsSelected}
    }
    $members = @(foreach ($member in $pattern.GetSelection()) {
        [ordered]@{name = $member.Current.Name; id = $member.GetRuntimeId() -join '.'}
    })
    $rowIds = @($rows | ForEach-Object { $_.id } | Where-Object { $_ } | Sort-Object -Unique)
    if ($rowIds.Count -ne 3) { throw 'Expected three distinct row provider identities.' }
    [ordered]@{
        mode = $Mode; processId = $ProcessId; window = $foreground.ToInt64()
        focus = $focus.Current.Name; canSelectMultiple = $pattern.CanSelectMultiple
        rows = $rows; members = $members
    }
}

$timer = [Diagnostics.Stopwatch]::StartNew()
do {
    $process.Refresh()
    if ($process.HasExited) { throw "The $Mode fixture exited." }
    if ($process.MainWindowHandle -ne [IntPtr]::Zero) {
        $window = $element::FromHandle($process.MainWindowHandle)
        if ($ActivateCopy) {
            $copy = Find-Control $window $types::Button 'Copy'
            if ($copy) {
                [void][Chrovelleaf.FixtureWindow]::SetForegroundWindow($process.MainWindowHandle)
                $copy.SetFocus()
                $ActivateCopy = $false
            }
        }
        $sample = Read-Selection $window
        if ($sample) {
            $selected = @($sample.rows | Where-Object { $_.selected })
            $names = @($selected | ForEach-Object { $_.name } | Sort-Object)
            $memberIds = @($sample.members | ForEach-Object { $_.id } | Sort-Object)
            $expectedIds = @(if ($Mode -eq 'stock') { $selected | ForEach-Object { $_.id } | Sort-Object })
            if (($names -join ',') -ceq ($expected -join ',') -and ($memberIds -join ',') -ceq ($expectedIds -join ',')) {
                $sample | ConvertTo-Json -Depth 4 -Compress
                return
            }
        }
    }
    Start-Sleep -Milliseconds 50
} while ($timer.Elapsed.TotalSeconds -lt 8)
throw "UIA selection did not settle for $Mode [$ExpectedNames]. Last sample: $($sample | ConvertTo-Json -Depth 4 -Compress)"
