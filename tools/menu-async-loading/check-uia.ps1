# SPDX-License-Identifier: Apache-2.0
param(
    [Parameter(Mandatory)][string]$Client,
    [Parameter(Mandatory)][string]$Output,
    [switch]$Picker,
    [switch]$CommandMenu
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
. (Join-Path $PSScriptRoot '../fixture-window.ps1')
$uia = [System.Windows.Automation.AutomationElement]
$scope = [System.Windows.Automation.TreeScope]::Descendants
$types = [System.Windows.Automation.ControlType]
# The managed schema omits UIA_FullDescriptionPropertyId.
$handleField = $uia.GetField('_hnode', [Reflection.BindingFlags]'Instance, NonPublic')
$native = $uia.Assembly.GetType('MS.Internal.Automation.UiaCoreApi')
$getProperty = $native.GetMethod('UiaGetPropertyValue', [Reflection.BindingFlags]'Static, Public, NonPublic')
$loading = "Loading$([char]0x2026)"
$loadingMore = "Loading more$([char]0x2026)"
$fixtureStates = if ($CommandMenu) { 'command-menu-ax-states.json' } elseif ($Picker) { 'picker-ax-states.json' } else { 'ax-states.json' }
$expectations = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot $fixtureStates) | ConvertFrom-Json -AsHashtable

function Read-Stage($Path) {
    # Let the fixture unlink the completed stage even while the observer reads it.
    try { $stream = [IO.File]::Open($Path, 'Open', 'Read', [IO.FileShare]'ReadWrite, Delete') }
    catch [IO.FileNotFoundException] { return $null }
    $reader = [IO.StreamReader]::new($stream)
    try { return $reader.ReadToEnd() }
    finally { $reader.Dispose() }
}

function Find-Nodes($Root, $Property, $Value) {
    $condition = [System.Windows.Automation.PropertyCondition]::new($Property, $Value)
    $Root.FindAll($scope, $condition) | ForEach-Object { $_ }
}

function Get-Stage($Root) {
    if ($CommandMenu) {
        $menu = @(Find-Nodes $Root $uia::ControlTypeProperty $types::List |
            Where-Object { $_.Current.Name -in @('Actions', 'Commands') })
        if ($menu.Count -ne 1) { return $null }
        return @{
            role = $menu[0].Current.ControlType.ProgrammaticName
            name = $menu[0].Current.Name
            progress = @(Find-Nodes $menu[0] $uia::ControlTypeProperty $types::ProgressBar |
                ForEach-Object { @{ Name = $_.Current.Name; Focusable = $_.Current.IsKeyboardFocusable } })
            focused = @(Find-Nodes $Root $uia::HasKeyboardFocusProperty $true |
                ForEach-Object { $_.Current.Name } | Where-Object { $_ -ne '' })
        }
    }
    if ($Picker) {
        $buttons = @(Find-Nodes $Root $uia::NameProperty 'Destination' |
            Where-Object { $_.Current.ControlType -eq $types::Button })
        if ($buttons.Count -ne 1) { return $null }
        $button = $buttons[0]
        $propertyArguments = [object[]]@($handleField.GetValue($button), 30159, $null)
        [void]$getProperty.Invoke($null, $propertyArguments)
        $progress = @(Find-Nodes $Root $uia::ControlTypeProperty $types::ProgressBar |
            ForEach-Object { @{ Name = $_.Current.Name; Focusable = $_.Current.IsKeyboardFocusable } })
        $focused = @(Find-Nodes $Root $uia::HasKeyboardFocusProperty $true |
            ForEach-Object { $_.Current.Name } | Where-Object { $_ -ne '' })
        return @{
            role = $button.Current.ControlType.ProgrammaticName
            focused = $focused
            description = if ($propertyArguments[2] -is [string]) { $propertyArguments[2] } else { '' }
            progress = $progress
        }
    }
    $editors = @(Find-Nodes $Root $uia::NameProperty 'Async results' |
        Where-Object { $_.Current.ControlType -eq $types::Edit })
    if ($editors.Count -ne 1) { return $null }
    $editor = $editors[0]
    $propertyArguments = [object[]]@($handleField.GetValue($editor), 30159, $null)
    [void]$getProperty.Invoke($null, $propertyArguments)
    $description = $propertyArguments[2]
    $progress = @(Find-Nodes $Root $uia::ControlTypeProperty $types::ProgressBar |
        ForEach-Object { @{ Name = $_.Current.Name; Focusable = $_.Current.IsKeyboardFocusable } })
    $text = @(Find-Nodes $Root $uia::ControlTypeProperty $types::Text |
        ForEach-Object { $_.Current.Name } | Where-Object { $_ -in @($loading, $loadingMore, 'No results') })
    return @{
        role = $editor.Current.ControlType.ProgrammaticName
        editorFocused = $editor.Current.HasKeyboardFocus
        description = if ($description -is [string]) { $description } else { '' }
        progress = $progress
        text = $text
    }
}

$directory = [IO.Directory]::CreateDirectory([IO.Path]::GetFullPath($Output)).FullName
$stagePath = Join-Path $directory 'ax-stage'
if ((Test-Path -LiteralPath $stagePath) -or (Get-ChildItem -LiteralPath $directory -Filter '*.ack')) {
    throw 'Use a fresh output directory for the native probe.'
}
$start = [Diagnostics.ProcessStartInfo]::new($Client)
$start.UseShellExecute = $false
$fixtureArguments = if ($CommandMenu) { '--command-menu-loading', '--command-menu-loading-provider' } elseif ($Picker) { '--picker-async-pagination', '--picker-pagination-provider' } else { '--async-loading', '--async-ax' }
foreach ($argument in @($directory) + $fixtureArguments) { $start.ArgumentList.Add($argument) }
$previousWindow = [Chrovelleaf.FixtureWindow]::GetForegroundWindow()
$testWindow = [IntPtr]::Zero
$fixture = [Diagnostics.Process]::Start($start)
$results = [ordered]@{}
try {
    foreach ($stage in $expectations.Keys) {
        $expected = $expectations[$stage]
        $expectedProgress = $expected['progress']
        $expectedText = $expected['text']
        $deadline = [DateTime]::UtcNow.AddSeconds(7)
        $observed = $null
        do {
            $fixture.Refresh()
            if ($fixture.HasExited) { throw "Fixture exited before $stage with code $($fixture.ExitCode)." }
            if ($fixture.MainWindowHandle -and (Read-Stage $stagePath) -eq $stage) {
                $testWindow = $fixture.MainWindowHandle
                if (($stage -eq 'combo-closed' -or ($Picker -and $stage -eq 'initial') -or ($CommandMenu -and $stage.EndsWith('-initial'))) -and [Chrovelleaf.FixtureWindow]::GetForegroundWindow() -ne $testWindow) {
                    [void][Chrovelleaf.FixtureWindow]::SetForegroundWindow($testWindow)
                }
                $observed = Get-Stage ($uia::FromHandle($testWindow))
                $focusMatches = if ($CommandMenu -or $Picker) { $expected['focus'] -in $observed.focused } else { $observed.editorFocused }
                if ($observed -and $focusMatches -and ($CommandMenu -or $observed.description -eq [string]$expected['description']) -and
                    $observed.progress.Count -eq [int]($null -ne $expectedProgress) -and
                    (!$expectedProgress -or ($observed.progress[0].Name -eq $expectedProgress -and !$observed.progress[0].Focusable)) -and
                    ($CommandMenu -or $Picker -or ($observed.text.Count -eq [int]($null -ne $expectedText) -and
                        (!$expectedText -or $observed.text[0] -eq $expectedText)))) { break }
            }
            Start-Sleep -Milliseconds 55
        } while ([DateTime]::UtcNow -lt $deadline)
        if ([DateTime]::UtcNow -ge $deadline) { throw "$stage`: $($observed | ConvertTo-Json -Compress -Depth 4)" }
        $results[$stage] = $observed
        [IO.File]::WriteAllText((Join-Path $directory "$stage.ack"), '')
    }
    if (!$fixture.WaitForExit(9000) -or $fixture.ExitCode -ne 0) { throw 'Fixture did not exit successfully.' }
    $results | ConvertTo-Json -Depth 5 | Set-Content -Encoding utf8NoBOM (Join-Path $directory 'uia.json')
    Write-Output "UI Automation passed $($results.Count) loading and completed states."
} finally {
    $restoreFocus = $testWindow -ne [IntPtr]::Zero -and [Chrovelleaf.FixtureWindow]::GetForegroundWindow() -eq $testWindow
    if (!$fixture.HasExited) { $fixture.Kill(); $fixture.WaitForExit() }
    $fixture.Dispose()
    if ($restoreFocus -and $previousWindow -ne [IntPtr]::Zero) {
        [void][Chrovelleaf.FixtureWindow]::SetForegroundWindow($previousWindow)
    }
}
