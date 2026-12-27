# SPDX-License-Identifier: Apache-2.0
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('browser','stock','extended','tableview')][string]$Mode,
    [Parameter(Mandatory)][string]$Output,
    [string]$Client,
    [string]$ReferenceRoot = (Join-Path $PSScriptRoot '../../reference')
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
. (Join-Path $PSScriptRoot '../fixture-window.ps1')
$ae = [Windows.Automation.AutomationElement]
$types = [Windows.Automation.ControlType]
$walker = [Windows.Automation.TreeWalker]::RawViewWalker
$gridSpec = [Windows.Automation.GridPattern]
$gridItemSpec = [Windows.Automation.GridItemPattern]
$tableSpec = [Windows.Automation.TablePattern]
$tableItemSpec = [Windows.Automation.TableItemPattern]
$extended = $Mode -eq 'extended'
$browser = $Mode -eq 'browser'
$tableView = $Mode -eq 'tableview'
$serial = 0
$identities = @{}
$samples = [Collections.Generic.List[object]]::new()

function Require($Condition, [string]$Label) {
    if (!$Condition) { throw $Label }
}

function Wait-For([string]$Label, [scriptblock]$Condition) {
    $until = [DateTime]::UtcNow.AddSeconds(12)
    do {
        if ($fixture.HasExited) { throw "Client exited during $Label." }
        try {
            $value = & $Condition
            if ($value) { return $value }
        } catch [Windows.Automation.ElementNotAvailableException] {}
        Start-Sleep -Milliseconds 55
    } while ([DateTime]::UtcNow -lt $until)
    throw "UIA did not reach $Label."
}

function Find-Name([string]$Name) {
    $window.FindFirst([Windows.Automation.TreeScope]::Descendants,
        [Windows.Automation.PropertyCondition]::new($ae::NameProperty, $Name))
}

function Send([string]$Operation) {
    $script:serial++
    [IO.File]::WriteAllText((Join-Path $directory 'command-next'), "$serial`t$Operation")
    Move-Item -LiteralPath (Join-Path $directory 'command-next') -Destination $command -Force
    $receipt = Join-Path $directory 'receipt'
    Wait-For $Operation {
        try {
            # The fixture overwrites its receipt while UIA is polling.
            $stream = [IO.File]::Open($receipt, 'Open', 'Read', [IO.FileShare]'ReadWrite, Delete')
            try {
                $reader = [IO.StreamReader]::new($stream)
                try { $reply = $reader.ReadToEnd() }
                finally { $reader.Dispose() }
            } finally { $stream.Dispose() }
        }
        catch [IO.IOException] { return $false }
        if ($reply.StartsWith("$serial`t") -and $reply.EndsWith("`n")) { $reply.TrimEnd() }
    }
}

function Pattern($Element, $Pattern) {
    $result = $null
    if ($Element.TryGetCurrentPattern($Pattern, [ref]$result)) { $result }
}

function Capture([string]$Phase, [string[]]$Names, [int]$StartRow = 0, [int]$Count = $Names.Length) {
    Wait-For "grid dimensions and items after $Phase" {
        if ($grid.Current.RowCount -ne $Count -or $grid.Current.ColumnCount -ne 1) { return $false }
        for ($i = 0; $i -lt $Names.Length; $i++) {
            $cell = $grid.GetItem(($StartRow + $i), 0)
            if (!$cell -or ($cell.Current.Name -notmatch ('(?:^| )' + [regex]::Escape($Names[$i]) + '$'))) { return $false }
        }
        return $true
    } | Out-Null
    Require ($table.Current.RowOrColumnMajor -eq 'RowMajor') 'Table is row-major'
    $rowHeaders = @($table.Current.GetRowHeaders() | Where-Object { $_ })
    $columnHeaders = @($table.Current.GetColumnHeaders() | Where-Object { $_ })
    Require ($rowHeaders.Count -eq 0 -and $columnHeaders.Count -eq 0) 'Container has no headers'

    $cells = for ($i = 0; $i -lt $Names.Length; $i++) {
        $row = $StartRow + $i
        $name = $Names[$i]
        $cell = $grid.GetItem($row, 0)
        $item = Pattern $cell $tableItemSpec::Pattern
        Require $item "TableItem on $name"
        $itemRows = @($item.Current.GetRowHeaderItems() | Where-Object { $_ })
        $itemColumns = @($item.Current.GetColumnHeaderItems() | Where-Object { $_ })
        Require ($itemRows.Count -eq 0 -and $itemColumns.Count -eq 0) "No item headers on $name"
        $coords = $cell.GetCurrentPattern($gridItemSpec::Pattern).Current
        Require ($coords.Row -eq $row -and $coords.Column -eq 0 -and
            $coords.RowSpan -eq 1 -and $coords.ColumnSpan -eq 1 -and $coords.ContainingGrid.Equals($items)) "GridItem coordinates for $name"
        $owner = $walker.GetParent($cell)
        Require (!$extended -or !(Pattern $owner $tableItemSpec::Pattern)) "TableItem scope excludes row $name"
        $id = $cell.GetRuntimeId() -join '.'
        $rowId = $owner.GetRuntimeId() -join '.'
        $identity = "$rowId/$id"
        if ($identities.ContainsKey($name)) { Require ($identities[$name] -ceq $identity) "$name kept its row and cell identities" }
        $identities[$name] = $identity
        [ordered]@{name=$name; id=$id; rowId=$rowId; row=$coords.Row; column=$coords.Column; rowHeaders=0; columnHeaders=0}
    }
    $samples.Add([ordered]@{phase=$Phase; major='RowMajor'; rows=$Count; columns=1; rowHeaders=0; columnHeaders=0; cells=@($cells)})
    ConvertTo-Json -InputObject $samples.ToArray() -Depth 7 | Set-Content (Join-Path $directory 'states.json')
    Write-Output "$Mode $Phase has $Count logical rows and empty container and item headers"
}

$directory = (New-Item -ItemType Directory -Path $Output).FullName
$command = Join-Path $directory 'command'
$arg = if ($tableView) { '--accessibility' } else { '--grid-semantics' }
$exe = if ($browser) { (Get-Command node).Source } else { (Resolve-Path -LiteralPath $Client).Path }
$start = [Diagnostics.ProcessStartInfo]::new($exe)
$start.UseShellExecute = $false
if ($browser) {
    $start.ArgumentList.Add((Resolve-Path (Join-Path $PSScriptRoot '../../reference/listview-table.cjs')).Path)
    $start.ArgumentList.Add($directory)
    $start.ArgumentList.Add((Resolve-Path -LiteralPath $ReferenceRoot).Path)
} else {
    $start.ArgumentList.Add($arg)
    $start.ArgumentList.Add($(if ($tableView) { $command } else { $directory }))
}
$env:SLINT_BACKEND = 'winit-software'
$env:SLINT_SCALE_FACTOR = '1'
$prior = [Chrovelleaf.FixtureWindow]::GetForegroundWindow()
$fixture = [Diagnostics.Process]::Start($start)
$testHandle = [IntPtr]::Zero
try {
    $target = $fixture
    if ($browser) {
        $target = Wait-For 'dedicated Chromium process' {
            try { $info = Get-Content (Join-Path $directory 'ready') -Raw | ConvertFrom-Json; Get-Process -Id $info.pid }
            catch { return $false }
        }
    }
    $testHandle = Wait-For 'foreground fixture window' {
        $target.Refresh()
        if ($target.MainWindowHandle -ne [IntPtr]::Zero -and
            ($target.MainWindowTitle -eq 'Collection Grid Semantics' -or
                $target.MainWindowTitle -eq 'Chrovelleaf table and tree views' -or
                ($browser -and $target.MainWindowTitle.StartsWith('Chrovelleaf ListView Table reference')))) {
            $target.MainWindowHandle
        }
    }
    $window = $ae::FromHandle($testHandle)
    [void][Chrovelleaf.FixtureWindow]::SetForegroundWindow($testHandle)
    if ([Chrovelleaf.FixtureWindow]::GetForegroundWindow() -ne $testHandle) {
        $bounds = $window.Current.BoundingRectangle
        Require ([Chrovelleaf.FixtureWindow]::ActivateHitPoint($testHandle, [int]($bounds.Left + 4),
            [int]($bounds.Top + 4))) 'Activate the owned window'
    }
    $items = Wait-For 'named collection' { Find-Name $(if ($tableView) { 'Inventory' } else { 'Items' }) }
    $grid = Pattern $items $gridSpec::Pattern
    $table = Pattern $items $tableSpec::Pattern
    if ($tableView) {
        $cell = $grid.GetItem(1, 1)
        Require ($grid.Current.ColumnCount -eq 4 -and $cell.Current.Name -ceq '10 units' -and
            (Pattern $cell $gridItemSpec::Pattern) -and $table) 'TableView supports both Grid and Table'
        $item = Pattern $cell $tableItemSpec::Pattern
        Require ($item -and $table.Current.GetColumnHeaders().Length -eq 4 -and
            $item.Current.GetColumnHeaderItems()[0].Equals($grid.GetItem(0, 1)) -and
            $item.Current.GetRowHeaderItems()[0].Equals($grid.GetItem(1, 0))) 'TableView headers use Grid providers'
        $samples.Add([ordered]@{control='TableView'; grid=$true; gridItem=$true; table=$true; tableItem=$true})
    } else {
        if (!$browser) {
            $ordinary = Wait-For 'ordinary list' { Find-Name 'Ordinary list' }
            $plain = Find-Name 'Plain item'
            Require ($ordinary.Current.ControlType -eq $types::List -and $plain.Current.ControlType -eq $types::ListItem -and
                !(Pattern $ordinary $tableSpec::Pattern) -and !(Pattern $plain $tableItemSpec::Pattern)) 'Ordinary list stays outside Table scope'
        }
        if ($Mode -eq 'stock') {
            Require ($items.Current.ControlType -eq $types::List -and !$grid -and !$table -and
                !(Pattern (Find-Name 'First') $tableItemSpec::Pattern)) 'Stock ListView has no grid or table patterns'
            $samples.Add([ordered]@{control='ListView'; grid=$false; table=$false; tableItem=$false})
        } else {
            Require ($items.Current.ControlType -eq $types::DataGrid -and $grid -and $table) 'Prepared and reference ListView expose Grid and Table'
            Capture 'initial' @('First','Second','Third')
            Send 'reorder' | Out-Null
            Capture 'reorder' @('Third','First','Second')
            Send 'insert' | Out-Null
            Capture 'insert' @('Third','Fourth','First','Second')
            Send 'remove-disabled' | Out-Null
            Capture 'remove' @('Third','First','Second')
            Require (!(Find-Name 'Fourth')) 'Removed row no longer projects'
            if ($extended) {
                Send 'million' | Out-Null
                Send 'focus' | Out-Null
                Send 'end' | Out-Null
                Capture 'million-end' @('Row 999999') 999999 1000000
                $unrealized = $false
                try { $unrealized = !$grid.GetItem(0, 0) }
                catch { $unrealized = $_.Exception.GetBaseException() -is [Windows.Automation.ElementNotAvailableException] }
                Require $unrealized 'Offscreen cell lookup does not realize a new row'
                $stats = ((Send 'sample').Split("`t")[-1]).Split(',')
                Require ([int]$stats[0] -gt 0 -and [int]$stats[0] -le 7 -and [int]$stats[1] -lt 100) 'Table patterns preserve bounded virtualization'
                $samples.Add([ordered]@{phase='million-model-cost'; realized=[int]$stats[0]; reads=[int]$stats[1]})
            }
        }
    }
    ConvertTo-Json -InputObject @($samples.ToArray()) -Depth 7 | Set-Content (Join-Path $directory 'states.json')
} finally {
    $restore = $testHandle -ne [IntPtr]::Zero -and [Chrovelleaf.FixtureWindow]::GetForegroundWindow() -eq $testHandle
    if (!$fixture.HasExited) {
        if ($browser) { [IO.File]::WriteAllText($command, "0`tquit") }
        else { [void]$fixture.CloseMainWindow() }
        if (!$fixture.WaitForExit(3000)) { $fixture.Kill($true); [void]$fixture.WaitForExit(2000) }
    }
    $fixture.Dispose()
    if ($restore -and $prior -ne [IntPtr]::Zero) { [void][Chrovelleaf.FixtureWindow]::SetForegroundWindow($prior) }
}
