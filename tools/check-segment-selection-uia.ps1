# SPDX-License-Identifier: Apache-2.0
param(
    [Parameter(Mandatory)][string]$Fixture,
    [Parameter(Mandatory)][string]$OutputDirectory
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$env:SLINT_BACKEND = 'winit-software'
$directory = (New-Item -ItemType Directory -Path $OutputDirectory).FullName
$trace = Join-Path $directory 'commits.tsv'
$launch = [Diagnostics.ProcessStartInfo]::new((Resolve-Path -LiteralPath $Fixture).Path)
$launch.UseShellExecute = $false
$launch.CreateNoWindow = $true
$launch.RedirectStandardOutput = $true
$launch.RedirectStandardError = $true
$launch.ArgumentList.Add('--accessibility')
$launch.ArgumentList.Add($trace)
$process = [Diagnostics.Process]::Start($launch)
$automation = [System.Windows.Automation.AutomationElement]
$scope = [System.Windows.Automation.TreeScope]::Descendants
$selection = [System.Windows.Automation.SelectionItemPattern]::Pattern
$invoke = [System.Windows.Automation.InvokePattern]::Pattern

function Find-Radio($window, [string]$key) {
    $condition = [System.Windows.Automation.PropertyCondition]::new($automation::NameProperty, $key)
    $radios = @($window.FindAll($scope, $condition) | Where-Object {
        $_.Current.ControlType -eq [System.Windows.Automation.ControlType]::RadioButton -and
        $_.Current.ProcessId -eq $process.Id
    })
    if ($radios.Count -gt 1) { throw "The fixture exposed duplicate radio buttons named $key." }
    if ($radios.Count -eq 1) { $radios[0] }
}

function Wait-CommitCount([int]$Expected) {
    $deadline = [datetime]::UtcNow.AddSeconds(3)
    do {
        $actual = @(Get-Content -LiteralPath $trace).Count
        if ($actual -eq $Expected) { return }
        if ($actual -gt $Expected) { throw "Expected $Expected accessible commits and observed $actual." }
        Start-Sleep -Milliseconds 30
    } while ([datetime]::UtcNow -lt $deadline)
    throw "Expected $Expected accessible commits and observed $actual."
}

try {
    $ready = $false
    $deadline = [datetime]::UtcNow.AddSeconds(12)
    do {
        $process.Refresh()
        if ($process.HasExited) { throw "The provider fixture exited $($process.ExitCode)." }
        $handle = $process.MainWindowHandle
        if ($handle -ne [IntPtr]::Zero -and (Test-Path -LiteralPath $trace)) {
            try {
                $window = $automation::FromHandle($handle)
                if (Find-Radio $window 'a') { $ready = $true; break }
            } catch [System.Windows.Automation.ElementNotAvailableException], [ArgumentException] {
                # The platform adapter can replace the initial window before its tree is visible.
            }
        }
        Start-Sleep -Milliseconds 50
    } while ([datetime]::UtcNow -lt $deadline)
    if (!$ready) { throw 'The fixture window was unavailable to UIA.' }

    $events = @()
    $selected = 'a'
    $rows = foreach ($key in 'a','a','b','b','a','a') {
        $node = Find-Radio $window $key
        if (!$node -or !$node.Current.IsEnabled) { throw "The enabled radio $key was unavailable." }
        $invokeAction = $null
        if ($node.TryGetCurrentPattern($invoke, [ref]$invokeAction)) { throw "Radio $key unexpectedly exposed Invoke." }
        $action = $node.GetCurrentPattern($selection)
        if ($action.Current.IsSelected -ne ($selected -eq $key)) { throw "Unexpected selection before selecting $key." }
        $action.Select()
        if ($key -ne $selected) { $events += ($key + [char]9 + $key) }
        else { Start-Sleep -Milliseconds 150 }
        Wait-CommitCount $events.Count
        $selected = $key
        $deadline = [datetime]::UtcNow.AddSeconds(3)
        while (!$action.Current.IsSelected -and [datetime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 30 }
        if (!$action.Current.IsSelected) { throw "The provider did not expose $key as selected." }
        [ordered]@{ key = $key; selected = $true; commits = $events.Count }
    }
    $disabled = Find-Radio $window 'x'
    if (!$disabled -or $disabled.Current.IsEnabled) { throw 'The disabled radio was unavailable.' }
    $attempt = 'unavailable'
    $pattern = $null
    if ($disabled.TryGetCurrentPattern($selection, [ref]$pattern)) {
        try { $pattern.Select(); $attempt = 'returned' }
        catch { $attempt = $_.Exception.GetBaseException().GetType().Name }
    }
    Start-Sleep -Milliseconds 150
    if ((@(Get-Content -LiteralPath $trace) -join '|') -cne ($events -join '|') -or $events.Count -ne 2) {
        throw 'Unexpected callback sequence through SelectionItem.Select.'
    }
    [ordered]@{
        pid = $process.Id
        api = 'UIA SelectionItem.Select'
        rows = $rows
        disabledAttempt = $attempt
        callbacks = @(Get-Content -LiteralPath $trace)
    } | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $directory 'uia.json') -Encoding utf8NoBOM
} finally {
    if (!$process.HasExited) {
        [void]$process.CloseMainWindow()
        if (!$process.WaitForExit(3000)) { $process.Kill(); throw 'The UIA fixture did not close cleanly.' }
    }
    $process.StandardOutput.ReadToEnd() | Set-Content -LiteralPath (Join-Path $directory 'client.log')
    $process.StandardError.ReadToEnd() | Set-Content -LiteralPath (Join-Path $directory 'client-errors.log')
    $process.Dispose()
}
