# SPDX-License-Identifier: Apache-2.0
param(
    [Parameter(Mandatory)][string]$Fixture,
    [Parameter(Mandatory)][string]$OutputDirectory,
    [switch]$Segment,
    [switch]$Standalone
)

$ErrorActionPreference = 'Stop'
if ($Segment -and $Standalone) { throw 'Select one fixture profile.' }
$selectionProbe = $Segment -or $Standalone
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$env:SLINT_BACKEND = 'winit-software'
$output = (New-Item -ItemType Directory -Path $OutputDirectory).FullName
$plan = if ($Standalone) { 'standalone-segment-selection-cases.json' }
    elseif ($Segment) { 'segment-parent-selection-cases.json' }
    else { 'toggle-group-selection-cases.json' }
$cases = Get-Content (Join-Path $PSScriptRoot $plan) -Raw | ConvertFrom-Json -NoEnumerate
$names = @('Switchable toggles', 'Multiple comparison', 'Segment comparison')
if ($Standalone) { $names += 'Host segments' }
$subject = if ($Standalone) { 'Host segments' } elseif ($Segment) { $names[2] } else { $names[0] }
$launch = [Diagnostics.ProcessStartInfo]::new((Resolve-Path -LiteralPath $Fixture).Path)
$launch.UseShellExecute = $false
$launch.CreateNoWindow = $true
$launch.RedirectStandardOutput = $true
$launch.RedirectStandardError = $true
$launch.ArgumentList.Add($output)
if ($Standalone) { $launch.ArgumentList.Add('--standalone') }
elseif ($Segment) { $launch.ArgumentList.Add('--segment') }
$process = [Diagnostics.Process]::Start($launch)
$stdout = $process.StandardOutput.ReadToEndAsync()
$stderr = $process.StandardError.ReadToEndAsync()
$automation = [System.Windows.Automation.AutomationElement]
$scope = [System.Windows.Automation.TreeScope]::Descendants
$groupPattern = [System.Windows.Automation.SelectionPattern]::Pattern
$itemPattern = [System.Windows.Automation.SelectionItemPattern]::Pattern
$togglePattern = [System.Windows.Automation.TogglePattern]::Pattern
$walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker

function Find-Named($tree, [string]$name) {
    $condition = [System.Windows.Automation.PropertyCondition]::new($automation::NameProperty, $name)
    @($tree.FindAll($scope, $condition) | Where-Object { $_.Current.ProcessId -eq $process.Id })
}

function Resolve-One($tree, [string]$name) {
    $nodes = @(Find-Named $tree $name)
    if ($nodes.Count -ne 1) { throw "Expected one fixture node named $name. Found $($nodes.Count)." }
    $nodes[0]
}

function Get-Identity($node) {
    if ($node) { $node.GetRuntimeId() -join '.' }
}

function Read-Group($window, [string]$name) {
    $group = Resolve-One $window $name
    $pattern = $null
    $hasSelection = $group.TryGetCurrentPattern($groupPattern, [ref]$pattern)
    $selection = if ($hasSelection) { $pattern.Current }
    $members = if ($hasSelection) { @($selection.GetSelection()) }
    $groupIdentity = Get-Identity $group
    $labels = if ($selectionProbe -and $name -eq $subject) { 'A', 'B', 'B revised', 'C' } else { 'A', 'B', 'C' }
    $children = foreach ($key in $labels) {
        $matching = @(Find-Named $group $key)
        if ($matching.Count -gt 1) { throw "Duplicate member $key." }
        if ($matching.Count -eq 0) { continue }
        $child = $matching[0]
        $item = $null
        $toggle = $null
        $isRadio = $child.TryGetCurrentPattern($itemPattern, [ref]$item)
        $isToggle = $child.TryGetCurrentPattern($togglePattern, [ref]$toggle)
        [ordered]@{
            name = $key
            role = $child.Current.ControlType.ProgrammaticName
            id = Get-Identity $child
            ownParent = (Get-Identity ($walker.GetParent($child))) -eq $groupIdentity
            selectionItem = $isRadio
            toggle = $isToggle
            selected = if ($isRadio) { $item.Current.IsSelected } elseif ($isToggle) { $toggle.Current.ToggleState -eq 'On' }
            selectionContainer = if ($isRadio) { Get-Identity $item.Current.SelectionContainer }
            enabled = $child.Current.IsEnabled
            focused = $child.Current.HasKeyboardFocus
        }
    }
    [ordered]@{
        name = $name
        id = $groupIdentity
        role = $group.Current.ControlType.ProgrammaticName
        orientation = [string]$group.GetCurrentPropertyValue($automation::OrientationProperty)
        enabled = $group.Current.IsEnabled
        selection = $hasSelection
        selectionRequired = if ($hasSelection) { $selection.IsSelectionRequired }
        canSelectMultiple = if ($hasSelection) { $selection.CanSelectMultiple }
        selectedMembers = @(if ($hasSelection) { $members | ForEach-Object { $_.Current.Name } })
        memberIds = @(if ($hasSelection) { $members | ForEach-Object { Get-Identity $_ } })
        children = @($children)
    }
}

function Read-Held($node) {
    try {
        $item = $node.GetCurrentPattern($itemPattern)
        [ordered]@{ name = $node.Current.Name; id = Get-Identity $node; selected = $item.Current.IsSelected;
            selectionContainer = Get-Identity $item.Current.SelectionContainer }
    } catch {
        [ordered]@{ unavailable = $_.Exception.GetBaseException().GetType().Name }
    }
}

function Send-Command([int]$sequence, [string]$command) {
    $request = Join-Path $output "command-$sequence"
    $result = Join-Path $output "result-$sequence"
    $temporary = $request + '.tmp'
    Set-Content -LiteralPath $temporary -Value $command -Encoding utf8NoBOM
    Move-Item -LiteralPath $temporary -Destination $request
    $deadline = [datetime]::UtcNow.AddSeconds(5)
    while (!(Test-Path -LiteralPath $result)) {
        if ($process.HasExited -or [datetime]::UtcNow -ge $deadline) { throw "No fixture response for $command." }
        Start-Sleep -Milliseconds 20
    }
    $single, $multiple, $focus, $events = (Get-Content -LiteralPath $result -Raw).Split([char]9)
    [ordered]@{ single = $single; multiple = @($multiple -split ',' | Where-Object { $_ }); focus = $focus;
        events = @($events -split ',' | Where-Object { $_ }) }
}

try {
    $window = $null
    $deadline = [datetime]::UtcNow.AddSeconds(12)
    do {
        $process.Refresh()
        if ($process.HasExited) { throw "The fixture exited $($process.ExitCode)." }
        if ($process.MainWindowHandle -ne [IntPtr]::Zero) {
            try {
                $candidate = $automation::FromHandle($process.MainWindowHandle)
                if (@(Find-Named $candidate $subject).Count -eq 1) { $window = $candidate; break }
            } catch [System.Windows.Automation.ElementNotAvailableException], [ArgumentException] {
                # A renderer window can be replaced during startup.
            }
        }
        Start-Sleep -Milliseconds 50
    } while ([datetime]::UtcNow -lt $deadline)
    if (!$window -or $window.Current.ProcessId -ne $process.Id) { throw 'UIA could not resolve the fixture window.' }
    $beforeName = if ($Standalone) { 'Before host' } elseif ($Segment) { 'Before segment' } else { 'Before' }
    $before = Resolve-One $window $beforeName
    $before.SetFocus()
    $focusDeadline = [datetime]::UtcNow.AddSeconds(4)
    while (!$before.Current.HasKeyboardFocus -and [datetime]::UtcNow -lt $focusDeadline) {
        Start-Sleep -Milliseconds 30
    }
    if (!$before.Current.HasKeyboardFocus) { throw 'UIA could not focus the fixture window.' }
    if ($selectionProbe) {
        $heldParent = Resolve-One $window $subject
        $heldSelection = $heldParent.GetCurrentPattern($groupPattern)
        $heldB = Resolve-One $heldParent 'B'
        $heldC = Resolve-One $heldParent 'C'
    }
    $rows = for ($index = 0; $index -lt $cases.Count; $index++) {
        $phase, $command = $cases[$index]
        $provider = $null
        if ($command -like 'provider-*') {
            $key = $command[-1].ToString().ToUpperInvariant()
            $node = if ($selectionProbe -and $key -eq 'B') { $heldB } else { Resolve-One (Resolve-One $window $subject) $key }
            try { $node.GetCurrentPattern($itemPattern).Select(); $provider = 'returned' }
            catch { $provider = $_.Exception.GetBaseException().GetType().Name }
            Start-Sleep -Milliseconds 140
            $command = 'observe'
        }
        $hostState = Send-Command $index $command
        Start-Sleep -Milliseconds 140
        $groups = @($names | ForEach-Object { Read-Group $window $_ })
        $afterFocused = (Resolve-One $window 'After').Current.HasKeyboardFocus
        $held = if ($selectionProbe) {
            [ordered]@{ parentId = Get-Identity $heldParent; members = @($heldSelection.Current.GetSelection() |
                ForEach-Object { $_.Current.Name }); b = Read-Held $heldB; c = Read-Held $heldC }
        }
        [ordered]@{ phase = $phase; providerAction = $provider; host = $hostState; groups = $groups;
            afterFocused = $afterFocused; held = $held }
    }
    $null = Send-Command $cases.Count 'exit'
    if (!$process.WaitForExit(5000) -or $process.ExitCode -ne 0) { throw 'The fixture did not exit cleanly.' }
    [ordered]@{ provider = 'UIA'; profile = if ($Standalone) { 'standalone' } elseif ($Segment) { 'segment' } else { 'toggle' }; pid = $process.Id;
        executableSha256 = (Get-FileHash $Fixture).Hash.ToLowerInvariant();
        rows = $rows } | ConvertTo-Json -Depth 9 | Set-Content -LiteralPath (Join-Path $output 'uia.json') -Encoding utf8NoBOM
} finally {
    if (!$process.HasExited) {
        [void]$process.CloseMainWindow()
        if (!$process.WaitForExit(3000)) { $process.Kill(); $process.WaitForExit() }
    }
    $stdout.GetAwaiter().GetResult() | Set-Content -LiteralPath (Join-Path $output 'client.log')
    $stderr.GetAwaiter().GetResult() | Set-Content -LiteralPath (Join-Path $output 'client-errors.log')
    $process.Dispose()
}
