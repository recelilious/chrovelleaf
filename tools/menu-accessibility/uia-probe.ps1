# SPDX-License-Identifier: Apache-2.0
param(
    [Parameter(Mandatory)][string] $Client,
    [Parameter(Mandatory)][ValidateSet('stock', 'extended')][string] $Mode
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$uia = [System.Windows.Automation.AutomationElement]
$scope = [System.Windows.Automation.TreeScope]::Descendants
$types = @{
    Button = [System.Windows.Automation.ControlType]::Button
    List = [System.Windows.Automation.ControlType]::List
    ListItem = [System.Windows.Automation.ControlType]::ListItem
    Menu = [System.Windows.Automation.ControlType]::Menu
    MenuItem = [System.Windows.Automation.ControlType]::MenuItem
    Edit = [System.Windows.Automation.ControlType]::Edit
    ComboBox = [System.Windows.Automation.ControlType]::ComboBox
}
$patterns = @{
    Expand = [System.Windows.Automation.ExpandCollapsePattern]::Pattern
    Invoke = [System.Windows.Automation.InvokePattern]::Pattern
    Select = [System.Windows.Automation.SelectionItemPattern]::Pattern
    Value = [System.Windows.Automation.ValuePattern]::Pattern
}
$extended = $Mode -eq 'extended'
$commandRole = if ($extended) { 'MenuItem' } else { 'ListItem' }
$menuRole = if ($extended) { 'Menu' } else { 'List' }
$editorRole = if ($extended) { 'ComboBox' } else { 'Edit' }

function Find-Node([string] $Name, [string] $Role) {
    $condition = [System.Windows.Automation.PropertyCondition]::new($uia::NameProperty, $Name)
    foreach ($node in $root.FindAll($scope, $condition)) {
        if (!$Role -or $node.Current.ControlType -eq $types[$Role]) { $node }
    }
}

function Node([string] $Name, [string] $Role) {
    $nodes = @(Find-Node $Name $Role)
    if ($nodes.Count -ne 1) { throw "Expected one $Role '$Name', found $($nodes.Count)" }
    $nodes[0]
}

function Pattern($Target, [string] $Kind) {
    $pattern = $null
    if ($Target.TryGetCurrentPattern($patterns[$Kind], [ref] $pattern)) { return $pattern }
    throw "Missing $Kind pattern on $($Target.Current.Name)"
}

function Expansion([string] $Name, [string] $Role, [string] $State) {
    (Pattern (Node $Name $Role) 'Expand').Current.ExpandCollapseState.ToString() -eq $State
}

function Selection([string] $Name) {
    (Pattern (Node $Name 'ListItem') 'Select').Current.IsSelected
}

function Focus([string] $Name) {
    $uia::FocusedElement.Current.Name -eq $Name
}

function Value([string] $Name, [string] $Role) {
    (Pattern (Node $Name $Role) 'Value').Current.Value
}

function Wait-For([string] $Name, [scriptblock] $Test) {
    $end = [DateTime]::UtcNow.AddSeconds(8)
    $last = $null
    do {
        try {
            if (& $Test) { Write-Output $Name; return }
        } catch { $last = $_ }
        Start-Sleep -Milliseconds 80
    } while ([DateTime]::UtcNow -lt $end)
    throw "${Name} failed. Last UIA error $last"
}

function Denied($Target, [string] $Kind) {
    if ($Target.Current.IsEnabled) { throw "Expected disabled $($Target.Current.Name)" }
    $pattern = $null
    if (!$Target.TryGetCurrentPattern($patterns[$Kind], [ref] $pattern)) { return }
    try {
        switch ($Kind) {
            'Expand' { $pattern.Expand() }
            'Invoke' { $pattern.Invoke() }
            'Select' { $pattern.Select() }
        }
    } catch {
        if ($_.Exception.GetBaseException() -is [System.Windows.Automation.ElementNotEnabledException]) { return }
        throw
    }
    throw "Disabled $Kind action was accepted on $($Target.Current.Name)"
}

function Send-FixtureInput([string] $Command) {
    [IO.File]::WriteAllText("$inputFile.new", $Command)
    [IO.File]::Move("$inputFile.new", $inputFile)
    $end = [DateTime]::UtcNow.AddSeconds(5)
    while ([IO.File]::Exists($inputFile)) {
        if ($app.HasExited -or [DateTime]::UtcNow -ge $end) { throw "Fixture did not dispatch $Command" }
        Start-Sleep -Milliseconds 20
    }
}

$inputFile = Join-Path ([IO.Path]::GetTempPath()) ("chrovelleaf-menu-" + [Guid]::NewGuid() + '.txt')
$inputArgs = @('--accessibility', ('"' + $inputFile + '"'))
$app = Start-Process -FilePath (Resolve-Path -LiteralPath $Client).Path -ArgumentList $inputArgs -PassThru
try {
    Write-Output "UIA mode $Mode"
    $root = $null
    $deadline = [DateTime]::UtcNow.AddSeconds(15)
    do {
        $app.Refresh()
        if ($app.HasExited) { throw "Fixture exited $($app.ExitCode)" }
        if ($app.MainWindowHandle -ne 0) {
            $root = $uia::FromHandle($app.MainWindowHandle)
            if (@(Find-Node 'Accessibility anchor' 'Button').Count -eq 1) { break }
        }
        Start-Sleep -Milliseconds 100
    } while ([DateTime]::UtcNow -lt $deadline)
    if (!$root -or @(Find-Node 'Accessibility anchor' 'Button').Count -ne 1) {
        throw 'Fixture UIA tree is missing its positive control'
    }

    Wait-For 'named controls are available and start collapsed' {
        $editor = Node 'Search materials' $editorRole
        $editor.Current.IsEnabled -and @(Find-Node 'Search materials').Count -eq 1 -and
        (Expansion 'Document actions' 'Button' 'Collapsed') -and
        (Expansion 'Material' 'Button' 'Collapsed') -and (Value 'Material' 'Button') -eq 'Granite'
    }
    Denied (Node 'Disabled actions' 'Button') 'Expand'
    Wait-For 'disabled trigger stays closed' { @(Find-Node 'Disabled-only row').Count -eq 0 }

    (Pattern (Node 'Document actions' 'Button') 'Expand').Expand()
    Wait-For 'native expansion opens menu and focuses first enabled command' {
        (Expansion 'Document actions' 'Button' 'Expanded') -and
        @(Find-Node 'Document actions' $menuRole).Count -eq 1 -and (Focus 'Edit document')
    }
    Denied (Node 'Archive document' $commandRole) 'Invoke'
    Wait-For 'disabled command leaves action counter unchanged' { @(Find-Node 'Command 0: None').Count -eq 1 }
    (Pattern (Node 'Move document' $commandRole) 'Expand').Expand()
    Wait-For 'native expansion enters submenu' {
        (Expansion 'Move document' $commandRole 'Expanded') -and (Focus 'Move to folder')
    }
    if ($extended) { (Pattern (Node 'Move document' $commandRole) 'Expand').Collapse() }
    else { Send-FixtureInput 'escape' }
    Wait-For 'submenu closes and restores branch' {
        (Expansion 'Move document' $commandRole 'Collapsed') -and (Focus 'Move document') -and
        @(Find-Node 'Move to folder' $commandRole).Count -eq 0
    }
    (Pattern (Node 'Edit document' $commandRole) 'Invoke').Invoke()
    Wait-For 'native command commits and restores trigger focus' {
        (Expansion 'Document actions' 'Button' 'Collapsed') -and (Focus 'Document actions') -and
        @(Find-Node 'Command 1: edit').Count -eq 1 -and @(Find-Node 'Edit document' $commandRole).Count -eq 0
    }
    $menuTrigger = Node 'Document actions' 'Button'
    (Pattern $menuTrigger 'Expand').Expand()
    Wait-For 'native menu trigger reopens' { Expansion 'Document actions' 'Button' 'Expanded' }
    if ($extended) { (Pattern $menuTrigger 'Expand').Collapse() }
    else { Send-FixtureInput 'escape' }
    Wait-For 'menu closes without committing' {
        (Expansion 'Document actions' 'Button' 'Collapsed') -and (Focus 'Document actions') -and
        @(Find-Node 'Command 1: edit').Count -eq 1 -and @(Find-Node 'Edit document' $commandRole).Count -eq 0
    }

    (Pattern (Node 'Material' 'Button') 'Expand').Expand()
    Wait-For 'native Picker opens with its committed option focused' {
        (Expansion 'Material' 'Button' 'Expanded') -and (Selection 'Granite') -and (Focus 'Granite')
    }
    Denied (Node 'Marble' 'ListItem') 'Select'
    Send-FixtureInput 'down'
    Wait-For 'keyboard navigation skips disabled option and keeps selection' {
        (Focus 'Maple') -and (Selection 'Granite') -and !(Selection 'Maple')
    }
    (Pattern (Node 'Maple' 'ListItem') 'Select').Select()
    Wait-For 'native Picker selection updates value and restores focus' {
        (Expansion 'Material' 'Button' 'Collapsed') -and (Value 'Material' 'Button') -eq 'Maple' -and
        (Focus 'Material') -and @(Find-Node 'Maple' 'ListItem').Count -eq 0
    }
    Send-FixtureInput 'picker-down'
    Wait-For 'pointer opens Picker with native selection in sync' {
        (Expansion 'Material' 'Button' 'Expanded') -and (Selection 'Maple')
    }
    Send-FixtureInput 'picker-oak'
    Wait-For 'pointer selects Oak and updates native value' {
        (Expansion 'Material' 'Button' 'Collapsed') -and (Value 'Material' 'Button') -eq 'Oak'
    }
    $pickerTrigger = Node 'Material' 'Button'
    (Pattern $pickerTrigger 'Expand').Expand()
    Wait-For 'native Picker reopens at the pointer selection' { (Selection 'Oak') -and (Focus 'Oak') }
    if ($extended) { (Pattern $pickerTrigger 'Expand').Collapse() }
    else { Send-FixtureInput 'escape' }
    Wait-For 'Picker closes and keeps the committed value' {
        (Expansion 'Material' 'Button' 'Collapsed') -and (Value 'Material' 'Button') -eq 'Oak' -and
        (Focus 'Material') -and @(Find-Node 'Oak' 'ListItem').Count -eq 0
    }

    (Pattern (Node 'Search materials' $editorRole) 'Expand').Expand()
    Wait-For 'native ComboBox opens with an active option or stock editor focus' {
        $focused = if ($extended) { 'Granite' } else { 'Search materials' }
        (Expansion 'Search materials' $editorRole 'Expanded') -and (Focus $focused) -and !(Selection 'Granite')
    }
    if ($extended) { (Pattern (Node 'Search materials' $editorRole) 'Expand').Collapse() }
    else { Send-FixtureInput 'escape' }
    Wait-For 'ComboBox closes and restores editor focus' {
        (Expansion 'Search materials' $editorRole 'Collapsed') -and (Focus 'Search materials')
    }
    (Pattern (Node 'Show suggestions' 'Button') 'Expand').Expand()
    Wait-For 'ComboBox opens through disclosure button' { Expansion 'Search materials' $editorRole 'Expanded' }
    Send-FixtureInput 'type-m'
    Wait-For 'typed text updates editor and clears virtual option focus' {
        (Value 'Search materials' $editorRole) -eq 'm' -and
        (Focus 'Search materials') -and @(Find-Node 'Granite' 'ListItem').Count -eq 0
    }
    Denied (Node 'Marble' 'ListItem') 'Select'
    Send-FixtureInput 'down'
    Wait-For 'native ComboBox active row is separate from selection' {
        $focused = if ($extended) { 'Maple' } else { 'Search materials' }
        (Focus $focused) -and !(Selection 'Maple')
    }
    (Pattern (Node 'Maple' 'ListItem') 'Select').Select()
    try {
        Wait-For 'native ComboBox commit updates real editor and restores focus' {
            (Expansion 'Search materials' $editorRole 'Collapsed') -and
            (Value 'Search materials' $editorRole) -eq 'Maple' -and
            (Focus 'Search materials') -and @(Find-Node 'Maple' 'ListItem').Count -eq 0
        }
    } catch {
        Write-Output "ComboBox state $((Pattern (Node 'Search materials' $editorRole) 'Expand').Current.ExpandCollapseState)"
        Write-Output "ComboBox value $(Value 'Search materials' $editorRole)"
        Write-Output "Focused element $($uia::FocusedElement.Current.Name)"
        Write-Output "Remaining Maple options $(@(Find-Node 'Maple' 'ListItem').Count)"
        throw
    }
} finally {
    if (!$app.HasExited) {
        $null = $app.CloseMainWindow()
        if (!$app.WaitForExit(3000)) { Stop-Process -Id $app.Id }
    }
    $app.Dispose()
    [IO.File]::Delete($inputFile)
    [IO.File]::Delete("$inputFile.new")
}
