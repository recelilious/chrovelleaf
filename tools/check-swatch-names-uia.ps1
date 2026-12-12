[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Executable,
    [Parameter(Mandatory)][string]$Plan,
    [Parameter(Mandatory)][string]$OutputDirectory
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
New-Item -ItemType Directory -Force $OutputDirectory | Out-Null
$planData = Get-Content -Raw -LiteralPath $Plan | ConvertFrom-Json
$request = Join-Path (Resolve-Path -LiteralPath $OutputDirectory).Path 'stage.json'
$states = @($planData.locales | ForEach-Object { @{ id = $_; locale = $_ } })
$states += @{ id = 'live-locale'; locale = 'ar-AE' }, @{ id = 'live-label'; locale = 'ar-AE'; renamed = $true }

function Get-Node($Nodes, [string]$Role) {
    $matches = @($Nodes | Where-Object { $_.Current.ControlType.ProgrammaticName -ceq "ControlType.$Role" })
    if ($matches.Count -ne 1) { throw "Expected one $Role node, got $($matches.Count)." }
    return $matches[0]
}

function Read-Node($Node) {
    @{ role = $Node.Current.ControlType.ProgrammaticName; name = $Node.Current.Name }
}

function Wait-ForStage($Child, [string]$Id) {
    $scope = [System.Windows.Automation.TreeScope]::Descendants
    $marker = [System.Windows.Automation.PropertyCondition]::new(
        [System.Windows.Automation.AutomationElement]::NameProperty, "Names stage $Id"
    )
    $limit = [DateTime]::UtcNow.AddSeconds(15)
    do {
        $Child.Refresh()
        if ($Child.HasExited) { throw "The swatch fixture exited with code $($Child.ExitCode)." }
        if ($Child.MainWindowHandle -ne 0) {
            $root = [System.Windows.Automation.AutomationElement]::FromHandle($Child.MainWindowHandle)
            if ($root -and $root.FindFirst($scope, $marker)) { return $root }
        }
        Start-Sleep -Milliseconds 60
    } while ([DateTime]::UtcNow -lt $limit)
    throw "UI Automation did not report the swatch name stage $Id."
}

$child = Start-Process -FilePath $Executable -ArgumentList ('--swatch-names "{0}" "{1}"' -f $Plan, $request) -PassThru -WindowStyle Hidden
try {
    $profiles = [ordered]@{}
    $scope = [System.Windows.Automation.TreeScope]::Descendants
    $condition = [System.Windows.Automation.Condition]::TrueCondition
    foreach ($state in $states) {
        $state | ConvertTo-Json -Compress | Set-Content -LiteralPath $request -Encoding utf8NoBOM
        $root = Wait-ForStage $child $state.id
        $rows = @{}
        foreach ($case in $planData.cases) {
            $name = [System.Windows.Automation.PropertyCondition]::new(
                [System.Windows.Automation.AutomationElement]::NameProperty, "Swatch case $($case.id)"
            )
            $row = $root.FindFirst($scope, $name)
            if (!$row) { throw "Missing UI Automation case $($case.id) at $($state.id)." }
            $children = $row.FindAll($scope, $condition)
            $option = Get-Node $children 'ListItem'
            $selection = [System.Windows.Automation.SelectionItemPatternIdentifiers]::IsSelectedProperty
            $rows[$case.id] = @{
                swatch = Read-Node (Get-Node $children 'Image')
                list = Read-Node (Get-Node $children 'List')
                option = Read-Node $option
                selected = $option.GetCurrentPropertyValue($selection, $true) -eq $true
            }
        }
        $profiles[$state.id] = $rows
    }
    @{ provider = 'UI Automation'; names = $profiles } | ConvertTo-Json -Depth 9 |
        Set-Content -LiteralPath (Join-Path $OutputDirectory 'native.json') -Encoding utf8NoBOM
    "UI Automation captured $($profiles.Count) swatch accessibility states."
} finally {
    if (!$child.HasExited) { $child.Kill(); $child.WaitForExit() }
    $child.Dispose()
}
