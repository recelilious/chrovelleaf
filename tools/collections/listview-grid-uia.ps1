# SPDX-License-Identifier: Apache-2.0
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Client,
    [Parameter(Mandatory)][ValidateSet('stock','extended')][string]$Mode,
    [Parameter(Mandatory)][string]$Probe
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
. (Join-Path $PSScriptRoot '../fixture-window.ps1')
Add-Type -ReferencedAssemblies @(
    [Windows.Automation.AutomationElement].Assembly.Location
    [Windows.Automation.ControlType].Assembly.Location
    (Join-Path $PSHOME 'ref/System.Threading.dll')
) -TypeDefinition @'
using System.Windows.Automation;

public static class GridSelectionEvents
{
    private static readonly object Gate = new object();
    private static string events = "";
    public static readonly AutomationPropertyChangedEventHandler Handler = OnChanged;

    public static string Read()
    {
        lock (Gate) { return events; }
    }

    private static void OnChanged(object sender, AutomationPropertyChangedEventArgs change)
    {
        if (!(sender is AutomationElement element) || !(change.NewValue is bool selected))
            return;
        try
        {
            string entry = element.Current.Name + ":" + selected + "|";
            lock (Gate) { events += entry; }
        }
        catch (ElementNotAvailableException) { }
    }
}
'@

function Require($Condition, [string]$Label) {
    if (!$Condition) { throw $Label }
}

function Wait-For([string]$Label, [scriptblock]$Condition) {
    $deadline = [DateTime]::UtcNow.AddSeconds(8)
    do {
        if ($fixture.HasExited) { throw "Client exited during $Label." }
        $value = & $Condition
        if ($value) { return $value }
        Start-Sleep -Milliseconds 50
    } while ([DateTime]::UtcNow -lt $deadline)
    throw "UI Automation did not reach: $Label."
}

function Find-Node([string]$Name, $Type) {
    $condition = [Windows.Automation.AndCondition]::new(
        [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty, $Name),
        [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty, $Type))
    $window.FindFirst([Windows.Automation.TreeScope]::Descendants, $condition)
}

function Focused([string]$Name) {
    $focused = [Windows.Automation.AutomationElement]::FocusedElement
    $focused -and $focused.Current.ProcessId -eq $fixture.Id -and $focused.Current.Name -ceq $Name
}

function Is-Selected([string]$Name) {
    $row = Find-Node $Name $rowType
    $row -and $row.GetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern).Current.IsSelected
}

function Is-Checked([string]$Name) {
    $check = Find-Node "Select $Name" $types::CheckBox
    $check -and $check.GetCurrentPattern([Windows.Automation.TogglePattern]::Pattern).Current.ToggleState -eq 'On'
}

function Verify-Selection([string[]]$Expected, [string]$Focus, [switch]$CheckMembership) {
    $null = Wait-For "selection [$Expected] with $Focus focused" {
        if ($Focus -and !(Focused $Focus) -and ($extended -or $Focus -eq 'Copy' -or !(Focused 'Items'))) {
            return $false
        }
        foreach ($name in $names) {
            $want = $name -cin $Expected
            if ((Is-Selected $name) -ne $want -or (Is-Checked $name) -ne $want) { return $false }
        }
        return $true
    }
    if ($CheckMembership) {
        & "$PSScriptRoot/check-selection-membership.ps1" -ProcessId $fixture.Id -Mode $Mode -ExpectedNames ($Expected -join ',')
    }
}

function Send([string]$Operation, [string]$Keys = '*', [string]$Changes = '*',
              [string]$Focus = '*', [string]$Actions = '*', [switch]$Stats) {
    $script:serial++
    [IO.File]::WriteAllText((Join-Path $directory 'command'), "$serial`t$Operation")
    $receipt = Join-Path $directory 'receipt'
    $reply = Wait-For $Operation {
        try {
            # The live Rust client may publish the next receipt while this reader is polling.
            $stream = [IO.File]::Open($receipt, 'Open', 'Read', [IO.FileShare]::ReadWrite)
            try {
                $reader = [IO.StreamReader]::new($stream)
                try { $state = $reader.ReadToEnd().TrimEnd("`r","`n").Split("`t") }
                finally { $reader.Dispose() }
            } finally { $stream.Dispose() }
        }
        catch [IO.IOException] { return $false }
        if ($state.Count -eq 6 -and $state[0] -ceq "$serial") { return ,$state }
        return $false
    }
    $wanted = @($Keys, $Changes, $Focus, $Actions)
    for ($i = 0; $i -lt $wanted.Length; $i++) {
        Require ($wanted[$i] -eq '*' -or $reply[$i + 1] -ceq $wanted[$i]) "$Operation returned $reply"
    }
    if ($Stats) { return $reply[5] }
}

function Identity([string]$Name) {
    $row = Find-Node $Name $rowType
    $cell = Find-Node "Select $Name $Name" $types::DataItem
    $check = Find-Node "Select $Name" $types::CheckBox
    foreach ($element in @($row, $cell, $check)) {
        $element.GetRuntimeId() -join '.'
    }
}

$env:SLINT_BACKEND = 'winit-software'
$env:SLINT_SCALE_FACTOR = '1'
$extended = $Mode -eq 'extended'
$types = [Windows.Automation.ControlType]
$gridType = if ($extended) { $types::DataGrid } else { $types::List }
$rowType = if ($extended) { $types::DataItem } else { $types::ListItem }
$names = @('First', 'Second', 'Third')
$serial = 0
$walker = [Windows.Automation.TreeWalker]::RawViewWalker
$previousWindow = [Chrovelleaf.FixtureWindow]::GetForegroundWindow()
$directory = [IO.Directory]::CreateTempSubdirectory('chrovelleaf-grid-uia-').FullName
$start = [Diagnostics.ProcessStartInfo]::new((Resolve-Path -LiteralPath $Client).Path)
$start.UseShellExecute = $false
$start.ArgumentList.Add('--grid-semantics')
$start.ArgumentList.Add($directory)
$fixture = [Diagnostics.Process]::Start($start)
$testHandle = [IntPtr]::Zero
$registered = $false
try {
    $testHandle = Wait-For 'the fixture window' {
        $fixture.Refresh()
        if ($fixture.MainWindowTitle -eq 'Collection Grid Semantics') { $fixture.MainWindowHandle }
    }
    $window = [Windows.Automation.AutomationElement]::FromHandle($testHandle)
    [void][Chrovelleaf.FixtureWindow]::SetForegroundWindow($testHandle)
    if ([Chrovelleaf.FixtureWindow]::GetForegroundWindow() -ne $testHandle) {
        $bounds = $window.Current.BoundingRectangle
        Require ([Chrovelleaf.FixtureWindow]::ActivateHitPoint($testHandle, [int]($bounds.Left + 4), [int]($bounds.Top + 4))) 'Activate the fixture through its own padding'
    }
    $grid = Wait-For "ListView type $($gridType.ProgrammaticName)" { Find-Node 'Items' $gridType }
    & (Resolve-Path -LiteralPath $Probe).Path $fixture.Id $Mode --listview-grid-roles
    Require ($LASTEXITCODE -eq 0) 'Native UIA AriaRole comparison'
    $plain = Find-Node 'Plain item' $types::ListItem
    $ordinary = $walker.GetParent($plain)
    Require ($ordinary.Current.Name -ceq 'Ordinary list' -and $ordinary.Current.ControlType -eq $types::List) 'Ordinary list and standalone item retain standard roles'

    $gridPattern = $null
    Require ($grid.TryGetCurrentPattern([Windows.Automation.GridPattern]::Pattern, [ref]$gridPattern) -eq $extended) 'GridPattern availability'
    if ($extended) {
        Require ($gridPattern.Current.RowCount -eq 3 -and $gridPattern.Current.ColumnCount -eq 1) 'Grid dimensions'
        $selection = $grid.GetCurrentPattern([Windows.Automation.SelectionPattern]::Pattern)
        Require $selection.Current.CanSelectMultiple 'Grid is multiselectable'
    }
    for ($index = 0; $index -lt $names.Count; $index++) {
        $name = $names[$index]
        $row = Find-Node $name $rowType
        $checkbox = Find-Node "Select $name" $types::CheckBox
        Require ($row -and $checkbox -and $walker.GetParent($row).Current.Name -ceq 'Items') "ListView row and named checkbox for $name"
        $parent = $walker.GetParent($checkbox)
        if ($extended) {
            $cell = $gridPattern.GetItem($index, 0)
            $coords = $cell.GetCurrentPattern([Windows.Automation.GridItemPattern]::Pattern).Current
            Require ($cell.Current.Name -ceq "Select $name $name" -and $parent.Equals($cell) -and
                $walker.GetParent($cell).Equals($row) -and $coords.Row -eq $index -and $coords.Column -eq 0) (
                "Grid and GridItem hierarchy for $name. " +
                "cell '$($cell.Current.Name)' at $($coords.Row),$($coords.Column), " +
                "checkbox parent '$($parent.Current.Name)', cell parent '$($walker.GetParent($cell).Current.Name)'.")
        } else {
            Require ($parent.Equals($row)) "Stock checkbox parent for $name"
        }
    }
    "WINDOWS UIA $Mode $($gridType.ProgrammaticName) rows=$($rowType.ProgrammaticName) GridPattern=$extended named checkbox=True"

    [Windows.Automation.Automation]::AddAutomationPropertyChangedEventHandler(
        $grid, [Windows.Automation.TreeScope]::Descendants, [GridSelectionEvents]::Handler,
        @([Windows.Automation.SelectionItemPattern]::IsSelectedProperty))
    $registered = $true
    Send 'copy' '' '0'
    Verify-Selection @() 'Copy' -CheckMembership
    Send 'one' 'a' '0'
    Verify-Selection @('First') 'Copy' -CheckMembership
    Send 'two' 'a,c' '0'
    Verify-Selection @('First','Third') 'Copy' -CheckMembership
    Send 'clear' '' '0'
    Verify-Selection @() 'Copy' -CheckMembership
    $null = Wait-For 'selected-property events for both rows' {
        $events = [GridSelectionEvents]::Read().Split('|')
        $events -ccontains 'First:True' -and $events -ccontains 'Third:True' -and
            $events -ccontains 'First:False' -and $events -ccontains 'Third:False'
    }
    "Host selection events with Copy focused $([GridSelectionEvents]::Read())"

    if ($extended) {
        $third = (Find-Node 'Third' $rowType).GetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern)
        $third.AddToSelection()
        $third.AddToSelection()
        Verify-Selection @('Third') 'Copy'
        $third.RemoveFromSelection()
        Verify-Selection @() 'Copy'
        $grid.SetFocus()
        Send 'home' '' '2' 'a'
        Verify-Selection @() 'First'
        $eventCount = 2
    } else {
        Send 'focus' '*' '0' 'a'
        $eventCount = 0
    }
    Send 'one' 'a' $eventCount 'a'
    Verify-Selection @('First') 'First'
    Send 'down' 'a' $eventCount 'b'
    Verify-Selection @('First') 'Second'
    Send 'space' 'a,b' (++$eventCount).ToString() 'b'
    Verify-Selection @('First','Second') 'Second'
    Send 'escape' '' (++$eventCount).ToString() 'b'
    Verify-Selection @() 'Second'
    Send 'home' '' $eventCount 'a'
    Send 'enter' '' $eventCount 'a' 'a'
    $check = Find-Node 'Select First' $types::CheckBox
    $check.GetCurrentPattern([Windows.Automation.TogglePattern]::Pattern).Toggle()
    Verify-Selection @('First') 'First'
    $eventCount++
    Send 'sample' 'a' $eventCount 'a' 'a'

    $identities = @{}
    if ($extended) { foreach ($name in $names) { $identities[$name] = (Identity $name) -join ',' } }
    Send 'reorder' 'a' $eventCount 'a' 'a'
    Verify-Selection @('First') 'First'
    Send 'insert' 'a' $eventCount 'a' 'a'
    $disabled = Wait-For 'disabled Fourth row' { Find-Node 'Fourth' $rowType }
    Require (!$disabled.Current.IsEnabled -and !(Find-Node 'Select Fourth' $types::CheckBox)) 'Disabled row cannot select'
    if ($extended) {
        $null = Wait-For 'logical row count and coordinate after insertion' {
            $gridPattern.Current.RowCount -eq 4 -and $gridPattern.GetItem(2, 0).Current.Name -ceq 'Select First First'
        }
        foreach ($name in $names) {
            Require (((Identity $name) -join ',') -ceq $identities[$name]) "$name retains row, cell and checkbox runtime IDs"
        }
    }
    Send 'remove-disabled' 'a' $eventCount 'a' 'a'
    $null = Wait-For 'removed row unavailable' { !(Find-Node 'Fourth' $rowType) }
    if ($extended) {
        try {
            $oldName = $disabled.Current.Name
            Require (!$oldName -or $oldName -ceq 'Fourth') 'Retired ID cannot refer to a different item'
        } catch [Windows.Automation.ElementNotAvailableException] {}
        $retiredCheck = (Find-Node 'Select First' $types::CheckBox).GetCurrentPattern([Windows.Automation.TogglePattern]::Pattern)
    }
    "Keyboard and child actions verified. Reorder, insert, remove and selection verified. Stable runtime IDs $extended."
    Send 'million' ''
    $null = Wait-For 'large list first viewport' { Find-Node 'Alpha' $rowType }
    Send 'end' '' '*' 'row-999999'
    $null = Wait-For 'large list last viewport retires first rows' {
        (Find-Node 'Row 999999' $rowType) -and !(Find-Node 'Alpha' $rowType)
    }
    if ($extended) {
        Require ($gridPattern.Current.RowCount -eq 1000000 -and (Focused 'Row 999999')) 'Logical million-row counts and focus'
        try { $retiredCheck.Toggle() }
        catch [Windows.Automation.ElementNotAvailableException] {}
    }
    [int]$realized, [int]$reads = (Send 'sample' '' $eventCount 'row-999999' 'a' -Stats).Split(',')
    Require ($realized -gt 0 -and $realized -le 7 -and $reads -lt 100) "Bounded projection $realized delegates and $reads model reads"
    "Million-row End observed $realized delegates and $reads model reads."
    $menuRole = if ($extended) { $types::Menu } else { $types::List }
    $menuItemRole = if ($extended) { $types::MenuItem } else { $types::ListItem }
    $menu = Find-Node 'Commands' $menuRole
    $menuItem = Find-Node 'Show details' $menuItemRole
    if (!$menu -or !$menuItem) {
        foreach ($node in $window.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition)) {
            if ($node.Current.Name -match 'Commands|details') {
                Write-Output "Observed '$($node.Current.Name)' $($node.Current.ControlType.ProgrammaticName)"
            }
        }
    }
    Require ($menu -and $menuItem) 'Ordinary menu and menu item retain their provider roles'
    "Ordinary list $($types::List.ProgrammaticName), menu $($menuRole.ProgrammaticName), menu item $($menuItemRole.ProgrammaticName), Copy $($types::Button.ProgrammaticName)."
} finally {
    if ($registered) {
        [Windows.Automation.Automation]::RemoveAutomationPropertyChangedEventHandler($grid, [GridSelectionEvents]::Handler)
    }
    $restoreFocus = $testHandle -ne [IntPtr]::Zero -and [Chrovelleaf.FixtureWindow]::GetForegroundWindow() -eq $testHandle
    if (!$fixture.HasExited) {
        [void]$fixture.CloseMainWindow()
        if (!$fixture.WaitForExit(3000)) { $fixture.Kill() }
    }
    $fixture.Dispose()
    if ($restoreFocus -and $previousWindow -ne [IntPtr]::Zero) {
        [void][Chrovelleaf.FixtureWindow]::SetForegroundWindow($previousWindow)
    }
    foreach ($name in @('receipt', 'command')) {
        Remove-Item -LiteralPath (Join-Path $directory $name) -Force -ErrorAction SilentlyContinue
    }
    Remove-Item -LiteralPath $directory -ErrorAction SilentlyContinue
}
