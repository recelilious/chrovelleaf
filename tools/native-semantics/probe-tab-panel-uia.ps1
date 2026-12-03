# SPDX-License-Identifier: Apache-2.0
[CmdletBinding()]
param([Parameter(Mandatory)][ValidateSet('stock', 'extended')][string] $Mode,
      [Parameter(Mandatory)][string] $FixturePath)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$env:SLINT_BACKEND = 'winit-software'
$automation = [System.Windows.Automation.AutomationElement]
$control = [System.Windows.Automation.ControlType]
$descendants = [System.Windows.Automation.TreeScope]::Descendants

function Find-Node($root, [string] $name, $type) {
    $byName = [System.Windows.Automation.PropertyCondition]::new($automation::NameProperty, $name)
    $byType = [System.Windows.Automation.PropertyCondition]::new($automation::ControlTypeProperty, $type)
    $root.FindFirst($descendants, [System.Windows.Automation.AndCondition]::new($byName, $byType))
}

function Wait-For([string] $label, [scriptblock] $condition) {
    for ($attempt = 0; $attempt -lt 80; $attempt++) {
        if ($app.HasExited) { throw "Fixture exited while checking $label with $($app.ExitCode)." }
        try {
            $result = & $condition
            if ($result) { return $result }
        } catch [System.Windows.Automation.ElementNotAvailableException] {}
        Start-Sleep -Milliseconds 80
    }
    if ($window) {
        $window.FindAll($descendants, [System.Windows.Automation.Condition]::TrueCondition) |
            ForEach-Object { Write-Host "$($_.Current.ControlType.ProgrammaticName) $($_.Current.Name) focus=$($_.Current.HasKeyboardFocus)" }
    }
    throw "Timed out waiting for $label."
}

function Read-Panel([string] $name, $type) {
    Wait-For "the $name panel and its edited draft" {
        $panel = Find-Node $window $name $type
        if (!$panel) { return }
        $draft = Find-Node $panel 'Draft field' $control::Edit
        if (!$draft -or !$draft.Current.HasKeyboardFocus) { return }
        if ($draft.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).Current.Value -ne 'abc') { return }
        [pscustomobject]@{ Panel = $panel.GetRuntimeId() -join ','; Draft = $draft.GetRuntimeId() -join ',' }
    }
}

function Send-Resize([string] $command) {
    $command | Set-Content -Encoding ascii -LiteralPath $pending
    Move-Item -LiteralPath $pending -Destination $commands
}

$directory = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString()))
$commands = Join-Path $directory.FullName 'input'
$pending = "$commands.new"
$app = Start-Process -FilePath (Resolve-Path -LiteralPath $FixturePath).Path `
    -ArgumentList @('--tab-panel', 'live', ('"{0}"' -f $commands)) -WindowStyle Hidden -PassThru
try {
    $handle = Wait-For 'the winit window' { $app.Refresh(); if ($app.MainWindowHandle -ne 0) { $app.MainWindowHandle } }
    $window = $automation::FromHandle($handle)
    $wide = Read-Panel 'Overview' $control::Pane
    Send-Resize narrow
    $narrowType = if ($Mode -eq 'extended') { $control::Group } else { $control::Pane }
    $narrow = Read-Panel 'Sections Overview' $narrowType
    Send-Resize wide
    $restored = Read-Panel 'Overview' $control::Pane
    foreach ($state in @($narrow, $restored)) {
        if ($state.Panel -ne $wide.Panel -or $state.Draft -ne $wide.Draft) { throw 'Resizing replaced a native accessibility node.' }
    }
    Send-Resize quit
    if (!$app.WaitForExit(5000) -or $app.ExitCode -ne 0) { throw 'Fixture did not exit successfully.' }
    "$Mode UI Automation reported $($narrowType.ProgrammaticName) in the narrow layout and preserved the panel and editor runtime IDs, draft value and editor focus."
} finally {
    if (!$app.HasExited) {
        $null = $app.CloseMainWindow()
        if (!$app.WaitForExit(3000)) { Stop-Process -Id $app.Id }
    }
    $app.Dispose()
    foreach ($path in @($commands, $pending)) {
        if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path }
    }
    Remove-Item -LiteralPath $directory.FullName
}
