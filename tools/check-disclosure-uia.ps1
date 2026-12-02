[CmdletBinding()]
param([Parameter(Mandatory)][string] $FixturePath)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$env:SLINT_BACKEND = 'winit-software'
$automation = [System.Windows.Automation.AutomationElement]
$controlType = [System.Windows.Automation.ControlType]
$descendants = [System.Windows.Automation.TreeScope]::Descendants

function Find-Node($root, [string] $name, $type) {
    $nameCondition = [System.Windows.Automation.PropertyCondition]::new($automation::NameProperty, $name)
    $typeCondition = [System.Windows.Automation.PropertyCondition]::new($automation::ControlTypeProperty, $type)
    $root.FindFirst($descendants, [System.Windows.Automation.AndCondition]::new($nameCondition, $typeCondition))
}

function Wait-For($predicate) {
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        $result = & $predicate
        if ($result) { return $result }
        Start-Sleep -Milliseconds 100
    }
    throw 'Timed out waiting for the disclosure fixture UI Automation state.'
}

$app = Start-Process -FilePath (Resolve-Path -LiteralPath $FixturePath).Path -WindowStyle Hidden -PassThru
try {
    $handle = Wait-For {
        $app.Refresh()
        if ($app.HasExited) { throw "The disclosure fixture exited with $($app.ExitCode)." }
        if ($app.MainWindowHandle -ne 0) { $app.MainWindowHandle }
    }
    $window = $automation::FromHandle($handle)
    $title = Wait-For { Find-Node $window 'Settings' $controlType::Button }
    $tabList = Wait-For { Find-Node $window 'Sections' $controlType::Tab }
    $selected = Wait-For { Find-Node $tabList 'Overview' $controlType::TabItem }
    $disabled = Wait-For { Find-Node $tabList 'Details' $controlType::TabItem }
    $selection = $selected.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern)
    if (!$selection.Current.IsSelected -or $disabled.Current.IsEnabled) { throw 'Unexpected tab metadata.' }
    if (Find-Node $window 'Settings' $controlType::Group) { throw 'The collapsed panel is exposed.' }
    $pattern = $title.GetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern)
    if ($pattern.Current.ExpandCollapseState -ne 'Collapsed') { throw 'Expected collapsed state.' }
    $pattern.Expand()
    $null = Wait-For { $pattern.Current.ExpandCollapseState -eq 'Expanded' }
    $group = Wait-For { Find-Node $window 'Settings' $controlType::Group }
    $null = Wait-For { Find-Node $group 'Inside' $controlType::Edit }
    'Windows UI Automation: expanded state, Expand action, panel membership, selected and disabled tab states passed.'
    try {
        $pattern.Collapse()
    } catch {
        "Windows UI Automation: native Collapse rejected with $($_.Exception.InnerException.Message)."
    }
    Start-Sleep -Milliseconds 250
    if ($pattern.Current.ExpandCollapseState -eq 'Collapsed') {
        $null = Wait-For { !(Find-Node $window 'Settings' $controlType::Group) }
        'Windows UI Automation: native Collapse hid the panel.'
    } else {
        'Windows UI Automation: the adapter did not dispatch Collapse.'
    }
} finally {
    if (!$app.HasExited) {
        $null = $app.CloseMainWindow()
        if (!$app.WaitForExit(3000)) { Stop-Process -Id $app.Id }
    }
    $app.Dispose()
}
