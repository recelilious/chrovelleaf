# SPDX-License-Identifier: Apache-2.0
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Client,
    [Parameter(Mandatory)][ValidateSet('stock','extended')][string]$Mode,
    [Parameter(Mandatory)][string]$Probe,
    [switch]$TabEntry,
    [switch]$CheckboxEntry,
    [switch]$RowFocus,
    [switch]$RowFocusCompatibility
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
    private static string focused = "";
    private static string focusTrail = "";
    public static readonly AutomationPropertyChangedEventHandler Handler = OnChanged;
    public static readonly AutomationFocusChangedEventHandler FocusHandler = OnFocus;

    public static void ClearFocusEvent() { lock (Gate) { focused = ""; focusTrail = ""; } }
    public static string FocusTrail() { lock (Gate) { return focusTrail; } }
    public static bool SawFocus(AutomationElement element)
    {
        lock (Gate) { return focused == string.Join(".", element.GetRuntimeId()); }
    }

    private static void OnFocus(object sender, AutomationFocusChangedEventArgs change)
    {
        if (!(sender is AutomationElement element)) return;
        try {
            string id = string.Join(".", element.GetRuntimeId());
            lock (Gate) { focused = id; focusTrail += id + " "; }
        }
        catch (ElementNotAvailableException) { }
    }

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
    $focus = 'outside fixture'
    try {
        $actual = $ae::FocusedElement
        if ($actual -and $actual.Current.ProcessId -eq $fixture.Id) { $focus = $actual.Current.Name }
    } catch [Windows.Automation.ElementNotAvailableException] { $focus = 'unavailable' }
    throw "UI Automation did not reach $Label. Actual focus was $focus."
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

function Focus-Row($Row) {
    Send 'copy'
    $null = Wait-For 'Copy focus' { Focused 'Copy' }
    Require $Row.Current.IsKeyboardFocusable "Enabled row $($Row.Current.Name) advertises focus"
    [GridSelectionEvents]::ClearFocusEvent()
    $Row.SetFocus()
    $null = Wait-For "exact native focus and event for $($Row.Current.Name)" {
        $Row.Equals($ae::FocusedElement) -and [GridSelectionEvents]::SawFocus($Row)
    }
}

function Grid-Row($Grid, [int]$Index) {
    $pattern = $Grid.GetCurrentPattern([Windows.Automation.GridPattern]::Pattern)
    return $walker.GetParent($pattern.GetItem($Index, 0))
}

function Check-RowFocusCompatibility($Grid) {
    Send 'focus-managed-highlight' '' '0' '' ''
    $charlie = Grid-Row $Grid 2
    Focus-Row $charlie
    Send 'sample' '' '0' 'c' ''
    Require (!(Is-Selected 'Alpha') -and !(Is-Selected 'Charlie')) 'Direct focus preserves empty Highlight selection'
    Send 'up' 'a' '1' 'a' ''
    $alpha = Grid-Row $Grid 0
    $null = Wait-For 'Highlight navigation from Charlie to Alpha' { $alpha.Equals($ae::FocusedElement) }

    Send 'focus-legacy-highlight' '' '0' '' ''
    $charlie = Grid-Row $Grid 2
    Focus-Row $charlie
    Send 'up' '' '0' '' ''
    Send 'enter' '' '0' '' ''
    Require ($charlie.Equals($ae::FocusedElement)) 'Legacy keyboard handling cannot act on a different row'
    Send 'tab' '' '0' '' ''
    $null = Wait-For 'Tab leaves the legacy ListView' {
        $focused = $ae::FocusedElement
        while ($focused) {
            if ($Grid.Equals($focused)) { return $false }
            $focused = $walker.GetParent($focused)
        }
        return $true
    }
    Send 'copy' '' '0' '' ''
    $Grid.SetFocus()
    $alpha = Grid-Row $Grid 0
    $null = Wait-For 'ordinary legacy Highlight entry' { $alpha.Equals($ae::FocusedElement) }
    Send 'sample' 'a' '1' 'a' ''

    foreach ($policy in 'reject','unpublished') {
        Send "focus-$policy-highlight" '' '0' '' ''
        Send 'copy' '' '0' '' ''
        $null = Wait-For 'Copy focus' { Focused 'Copy' }
        (Grid-Row $Grid 2).SetFocus()
        Send 'up' '' '0' '' ''
        Send 'enter' '' '0' '' ''
        Require (Focused 'Copy') "$policy native focus request preserves the actual focus"
    }

    Send 'focus-unmanaged' '' '0' '' ''
    $unmanaged = Wait-For 'unmanaged ListView' { Find-Node 'Unmanaged items' $types::DataGrid }
    $charlie = Grid-Row $unmanaged 2
    Focus-Row $charlie
    $alpha = Grid-Row $unmanaged 0
    $alpha.SetFocus()
    $null = Wait-For 'direct change between unmanaged rows' { $alpha.Equals($ae::FocusedElement) }
    $charlie.SetFocus()
    $null = Wait-For 'return to the unmanaged third row' { $charlie.Equals($ae::FocusedElement) }
    Send 'up' '' '0' '' ''
    Send 'enter' '' '0' '' ''
    Require ($charlie.Equals($ae::FocusedElement)) 'Unmanaged row holds focus without a host keyboard action'
    $null = Wait-For 'one row outline without the grid outline' {
        (Send 'sample-outline' '' '0' '' '' -Stats) -ceq 'false,true'
    }
    Send 'remove-focus' '' '0' '' ''
    $null = Wait-For 'the focused unmanaged row to retire' { !(Find-Node 'Charlie' $rowType) }
    Send 'focus-unmanaged' '' '0' '' ''
    $newCharlie = Wait-For 'the unmanaged row to return' {
        try {
            $row = Grid-Row $unmanaged 2
            if ($row -and $row.Current.Name -ceq 'Charlie') { return $row }
        } catch [ArgumentException] {}
    }
    Send 'up' '' '0' '' ''
    Require (!$newCharlie.Equals($ae::FocusedElement)) 'Reinsertion cannot restore retired unmanaged focus'
    $outline = Send 'sample-outline' '' '0' '' '' -Stats
    $expectedOutline = if ($unmanaged.Equals($ae::FocusedElement)) { 'true,false' } else { 'false,false' }
    Require ($outline -ceq $expectedOutline) 'Reinserted row has no phantom outline'
    Send 'focus-none' '' '0'
    Write-Output 'Managed Highlight, legacy and rejected requests, unmanaged retirement and native focus outlines verified.'
}

function Confirm-EntryFocus($Target, [string]$Step) {
    $null = Wait-For $Step {
        $Target.Equals($ae::FocusedElement) -and [GridSelectionEvents]::SawFocus($Target)
    }
    $trail = [GridSelectionEvents]::FocusTrail().Trim().Split(' ')
    Require ($trail.Count -eq 1 -and $trail[0] -ceq ($Target.GetRuntimeId() -join '.')) "$Step needs one exact focus event"
    "$Step -> $($Target.Current.Name), one focus event"
}

function Check-TabEntry($Grid) {
    Add-Type -AssemblyName System.Windows.Forms
    foreach ($kind in 'none','single','multiple') {
        Send 'copy'
        # Start with a new controller. The ordinary mode switch retains remembered focus.
        Send 'focus-managed-highlight'
        Send "focus-$kind"
        $null = Wait-For 'Copy before reverse traversal' { (Find-Node 'Copy' $types::Button).Equals($ae::FocusedElement) }
        $null = Wait-For "$kind rows" { Find-Node 'Charlie' $rowType }
        $first = Grid-Row $Grid 0
        $last = Grid-Row $Grid 2
        $target = if ($kind -eq 'single') { $first } else { $last }
        if ($CheckboxEntry -and $kind -ne 'none') {
            $check = Wait-For 'Charlie selection checkbox' { Find-Node 'Select Charlie' $types::CheckBox }
            if ($kind -eq 'multiple') { $target = $check }
        }
        $keys = switch ($kind) { 'none' { '' } 'single' { 'a' } 'multiple' { 'a,c' } }
        [GridSelectionEvents]::ClearFocusEvent()
        Require ([Chrovelleaf.FixtureWindow]::GetForegroundWindow() -eq $testHandle) 'Fixture must own the keyboard'
        # Copy is the first control. Reverse traversal wraps to the last control, Items.
        [System.Windows.Forms.SendKeys]::SendWait('+{TAB}')
        $key = if ($kind -eq 'single') { 'a' } else { 'c' }
        Confirm-EntryFocus $target "Shift+Tab $kind"
        Send 'sample' $keys '0' $key ''
        if ($CheckboxEntry) {
            [GridSelectionEvents]::ClearFocusEvent()
            if ($kind -eq 'single') {
                Send 'down' $keys '0' 'c' ''
                $key = 'c'
                $target = $last
            } else {
                Send 'up' $keys '0' 'a' ''
                $key = 'a'
                $target = $first
            }
            Confirm-EntryFocus $target "Arrow $kind"
            [GridSelectionEvents]::ClearFocusEvent()
        }
        Send 'tab' $keys '0' $key ''
        $null = Wait-For 'Tab returns to Copy' { (Find-Node 'Copy' $types::Button).Equals($ae::FocusedElement) }
        if ($CheckboxEntry) {
            Confirm-EntryFocus (Find-Node 'Copy' $types::Button) "Tab $kind"
            [GridSelectionEvents]::ClearFocusEvent()
            Require ([Chrovelleaf.FixtureWindow]::GetForegroundWindow() -eq $testHandle) 'Fixture must own the keyboard'
            [System.Windows.Forms.SendKeys]::SendWait('+{TAB}')
            if ($kind -eq 'single') { $target = $check }
            Confirm-EntryFocus $target "Shift+Tab reentry $kind"
            Send 'sample' $keys '0' $key ''
            if ($kind -eq 'single') {
                [GridSelectionEvents]::ClearFocusEvent()
                $last.SetFocus()
                Confirm-EntryFocus $last 'Direct row request while its checkbox has focus'
                Send 'sample' $keys '0' 'c' ''
            }
        }
    }
}

function Check-RowFocus($Grid) {
    $ordinaryFocusability = $plain.Current.IsKeyboardFocusable
    foreach ($kind in 'none','single','multiple') {
        Send "focus-$kind"
        $gridPattern = $Grid.GetCurrentPattern([Windows.Automation.GridPattern]::Pattern)
        $null = Wait-For "$kind rows" { Find-Node 'Alpha' $rowType }
        # Grid lookup gives the cell. Its raw parent is the actual row provider.
        $alpha = $walker.GetParent($gridPattern.GetItem(0, 0))
        $bravo = $walker.GetParent($gridPattern.GetItem(1, 0))
        $charlie = $walker.GetParent($gridPattern.GetItem(2, 0))
        Require ($alpha.Current.Name -ceq 'Alpha' -and $bravo.Current.Name -ceq 'Bravo' -and
            $charlie.Current.Name -ceq 'Charlie') "Actual row identities in $kind mode"
        $keys = switch ($kind) { 'none' { '' } 'single' { 'a' } 'multiple' { 'a,c' } }
        Focus-Row $charlie
        Send 'sample' $keys '0' 'c' ''
        Send 'up' $keys '0' 'a' ''
        $null = Wait-For "Up skips Bravo in $kind" { $alpha.Equals($ae::FocusedElement) }
        Focus-Row $alpha
        Send 'sample' $keys '0' 'a' ''
        Send 'down' $keys '0' 'c' ''
        $null = Wait-For "Down skips Bravo in $kind" { $charlie.Equals($ae::FocusedElement) }
        if ($kind -ne 'none') {
            Require ((Is-Selected 'Alpha') -and ((Is-Selected 'Charlie') -eq ($kind -eq 'multiple'))) "Native selection persists in $kind"
        }
        Send 'copy'
        $null = Wait-For 'Copy focus' { Focused 'Copy' }
        Require (!$bravo.Current.IsEnabled -and !$bravo.Current.IsKeyboardFocusable) "Disabled row in $kind"
        $rejected = $false
        try { $bravo.SetFocus() } catch { $rejected = $_.Exception.GetBaseException() -is [InvalidOperationException] -or
            $_.Exception.GetBaseException() -is [Windows.Automation.ElementNotEnabledException] }
        Require ($rejected -and (Focused 'Copy')) "Disabled focus rejection in $kind"
        Write-Output "$kind mode matched two focus identities, two events, keyboard successors and disabled rejection"
    }

    Send 'reorder-focus'
    $null = Wait-For 'held row after reorder' {
        $charlie.Equals($walker.GetParent($gridPattern.GetItem(0, 0)))
    }
    Focus-Row $charlie
    Send 'down' 'c,a' '0' 'a'
    $null = Wait-For 'keyboard follows reordered Charlie' { $alpha.Equals($ae::FocusedElement) }
    Send 'remove-focus'
    $null = Wait-For 'removed Charlie' { !(Find-Node 'Charlie' $rowType) }
    Send 'copy'
    $null = Wait-For 'Copy focus after removing Charlie' { Focused 'Copy' }
    try { $charlie.SetFocus() } catch [Windows.Automation.ElementNotAvailableException] {}
    Send 'sample'
    Require (Focused 'Copy') "Removed row must retain Copy focus. Actual focus was $($ae::FocusedElement.Current.Name)."

    Check-RowFocusCompatibility $Grid
    Send 'million'
    $Grid.SetFocus()
    Send 'home'
    $first = Wait-For 'initial virtualized row' { Find-Node 'Alpha' $rowType }
    Send 'end' '' '0' 'row-999999'
    $last = Wait-For 'last virtualized row' { Find-Node 'Row 999999' $rowType }
    Focus-Row $last
    Send 'up' '' '0' 'row-999998'
    $null = Wait-For 'keyboard follows last row' { Focused 'Row 999998' }
    Send 'copy'
    $null = Wait-For 'Copy focus after retiring the initial viewport' { Focused 'Copy' }
    try { $first.SetFocus() } catch [Windows.Automation.ElementNotAvailableException] {}
    [int]$realized, [int]$reads = (Send 'sample' -Stats).Split(',')
    Require (Focused 'Copy') "Retired viewport row must retain Copy focus. Actual focus was $($ae::FocusedElement.Current.Name)."
    Require ($realized -gt 0 -and $realized -le 7 -and $reads -lt 200) "Direct focus and navigation stay bounded at $realized delegates and $reads reads"

    Send 'table-empty'
    $inventory = Wait-For 'unrelated TableView' { Find-Node 'Inventory' $types::Table }
    $tableGrid = $inventory.GetCurrentPattern([Windows.Automation.GridPattern]::Pattern)
    $cell = $tableGrid.GetItem(1, 0)
    Require (!$walker.GetParent($cell).Current.IsKeyboardFocusable -and $cell.Current.IsKeyboardFocusable) 'TableView retains cell-only focus exposure'
    Require ($plain.Current.IsKeyboardFocusable -eq $ordinaryFocusability) 'Ordinary standalone list item retains focus exposure'
    Write-Output "Held-row reorder/removal, virtualized focus and unrelated providers passed. Observed $realized delegates and $reads reads."
}

$env:SLINT_BACKEND = 'winit-software'
$env:SLINT_SCALE_FACTOR = '1'
$extended = $Mode -eq 'extended'
$types = [Windows.Automation.ControlType]
$ae = [Windows.Automation.AutomationElement]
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
$focusRegistered = $false
try {
    $testHandle = Wait-For 'the fixture window' {
        $fixture.Refresh()
        if ($fixture.MainWindowTitle -eq 'Collection Grid Semantics') { $fixture.MainWindowHandle }
    }
    $window = [Windows.Automation.AutomationElement]::FromHandle($testHandle)
    [void][Chrovelleaf.FixtureWindow]::SetForegroundWindow($testHandle)
    $null = Wait-For 'fixture foreground activation' {
        if ([Chrovelleaf.FixtureWindow]::GetForegroundWindow() -eq $testHandle) { return $true }
        $bounds = $window.Current.BoundingRectangle
        if (!$bounds.IsEmpty) {
            [Chrovelleaf.FixtureWindow]::ActivateHitPoint($testHandle,
                [int]($bounds.Left + $bounds.Width / 2), [int]($bounds.Top + 16))
        }
    }
    $grid = Wait-For "ListView type $($gridType.ProgrammaticName)" { Find-Node 'Items' $gridType }
    $nativeProbe = (Resolve-Path -LiteralPath $Probe).Path
    & $nativeProbe $fixture.Id $Mode --listview-grid-roles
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

    if ($RowFocus -or $RowFocusCompatibility -or $TabEntry -or $CheckboxEntry) {
        Require $extended 'The row-focus probe uses the prepared Windows grid'
        [Windows.Automation.Automation]::AddAutomationFocusChangedEventHandler([GridSelectionEvents]::FocusHandler)
        $focusRegistered = $true
        if ($TabEntry -or $CheckboxEntry) { Check-TabEntry $grid }
        elseif ($RowFocusCompatibility) { Check-RowFocusCompatibility $grid }
        else { Check-RowFocus $grid }
        return
    }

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
        & $nativeProbe --listview-grid-selection $fixture.Id 'Third' 'add'
        Require ($LASTEXITCODE -eq 0) 'Native AddToSelection with client automatic focus disabled'
        Verify-Selection @('Third') 'Copy'
        & $nativeProbe --listview-grid-selection $fixture.Id 'Third' 'add'
        Require ($LASTEXITCODE -eq 0) 'Repeated native AddToSelection'
        Verify-Selection @('Third') 'Copy'
        Send 'sample' 'c' '1' 'c' ''
        & $nativeProbe --listview-grid-selection $fixture.Id 'Third' 'remove'
        Require ($LASTEXITCODE -eq 0) 'Native RemoveFromSelection with client automatic focus disabled'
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
    if ($focusRegistered) {
        [Windows.Automation.Automation]::RemoveAutomationFocusChangedEventHandler([GridSelectionEvents]::FocusHandler)
    }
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
