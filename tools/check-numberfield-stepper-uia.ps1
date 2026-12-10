# SPDX-License-Identifier: Apache-2.0
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Executable,
    [Parameter(Mandatory)][string]$Output,
    [Parameter(Mandatory)][ValidateSet('stock','extended')][string]$Profile
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
. (Join-Path $PSScriptRoot 'fixture-window.ps1')
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class StepperProbeWindow {
    [StructLayout(LayoutKind.Sequential)] public struct Point { public int X; public int Y; }
    [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr window, ref Point point);
}
'@

$null = New-Item -ItemType Directory -Path $Output -ErrorAction Stop
$folder = (Resolve-Path -LiteralPath $Output).Path
$image = (Resolve-Path -LiteralPath $Executable).Path
$flags = if ($Profile -eq 'stock') { ' --guard-modal-background' } else { '' }
$start = [Diagnostics.ProcessStartInfo]::new($image, "--stepper-provider `"$folder`" --frameless$flags")
$start.UseShellExecute = $false
$start.CreateNoWindow = $true
$client = [Diagnostics.Process]::Start($start)
$uia = [Windows.Automation.AutomationElement]
$tree = [Windows.Automation.TreeScope]::Descendants
$invokePattern = [Windows.Automation.InvokePattern]::Pattern
$siblingName = 'After provider amount'
$modalButton = 'Close provider modal'
$script:sequence = 0
$report = [ordered]@{ provider = 'UI Automation'; profile = $Profile; pid = $client.Id
    executableSHA256 = (Get-FileHash -LiteralPath $image).Hash.ToLowerInvariant()
    rows = [Collections.Generic.List[object]]::new()
}

function Until([string]$Label, [scriptblock]$Check) {
    $deadline = [DateTime]::UtcNow.AddSeconds(10)
    do {
        try { $item = & $Check; if ($null -ne $item -and $item -ne $false) { return $item } }
        catch [Windows.Automation.ElementNotAvailableException] {}
        if ($client.HasExited -and $Label -ne 'quit') { throw "Fixture exited while observing $Label." }
        Start-Sleep -Milliseconds 30
    } while ([DateTime]::UtcNow -lt $deadline)
    throw "Timed out while observing $Label."
}

function Get-Node([string]$Name) {
    $predicate = [Windows.Automation.PropertyCondition]::new($uia::NameProperty, $Name)
    $matches = $window.FindAll($tree, $predicate)
    if ($matches.Count -gt 1) { throw "Duplicate UI Automation node '$Name'." }
    if ($matches.Count -eq 1) { $matches[0] }
}

function Find-Node([string]$Name) {
    Until $Name { Get-Node $Name }
}

function Send-Request([string]$Command) {
    $script:sequence += 1
    $path = Join-Path $folder $script:sequence
    [IO.File]::WriteAllText("$path.request", $Command)
    [IO.File]::Move("$path.request", "$path.command")
    $reply = Until $Command {
        if (Test-Path -LiteralPath "$path.state") { [IO.File]::ReadAllText("$path.state") }
    }
    $parts = $reply.TrimEnd() -split "`t"
    if ($parts.Count -ne 5) { throw "Unexpected fixture state for '$Command'." }
    [ordered]@{ owner = $parts[0]; value = [int]$parts[1]; changes = [int]$parts[2]
        disabled = [bool]::Parse($parts[3]); editorFocused = [bool]::Parse($parts[4])
    }
}

function Invoke-Observed([scriptblock]$Action) {
    try { & $Action | Out-Null; 'returned' }
    catch {
        $errorValue = $_.Exception.GetBaseException()
        [ordered]@{ exception = $errorValue.GetType().Name; hresult = $errorValue.HResult }
    }
}

function Read-Node($Node) {
    $pattern = $null
    $offersInvoke = $Node.TryGetCurrentPattern($invokePattern, [ref]$pattern)
    $current = $Node.Current
    [ordered]@{ role = $current.ControlType.ProgrammaticName; enabled = $current.IsEnabled
        focusable = $current.IsKeyboardFocusable; focused = $current.HasKeyboardFocus
        offscreen = $current.IsOffscreen; invokeAvailable = $offersInvoke
    }
}

function Focused-Owner {
    $focused = $uia::FocusedElement
    if ($focused -and $focused.Current.ProcessId -eq $client.Id) { $focused.Current.Name }
    elseif ($focused) { '<outside fixture>' }
    else { '<none>' }
}

function Observe-Modal([string]$Name) {
    $internal = Send-Request sample
    $target = Get-Node $Name
    [ordered]@{ internal = $internal; focusedOwners = @((Focused-Owner))
        closeExposed = $null -ne (Get-Node $modalButton)
        backgroundEnabled = if ($target) { $target.Current.IsEnabled } else { $null }
    }
}

function Observe([string]$Phase, $Attempt = $null) {
    # Read the external provider independently after the app's own state is stable.
    $internal = Send-Request sample
    $samples = @(foreach ($offset in 100, 150) {
        Start-Sleep -Milliseconds $offset
        [ordered]@{ stepper = Read-Node (Find-Node $stepperName)
            sibling = Read-Node (Find-Node $siblingName); focusedElement = Focused-Owner
            windowForeground = [Chrovelleaf.FixtureWindow]::GetForegroundWindow() -eq $handle
        }
    })
    $report.rows.Add([ordered]@{ slot = $slot; path = $path; phase = $Phase; internal = $internal
        providerSamples = $samples; attempt = $Attempt
    })
}

try {
    $handle = Until 'fixture HWND' {
        $client.Refresh()
        if ($client.MainWindowHandle -ne 0) { $client.MainWindowHandle }
    }
    $window = $uia::FromHandle($handle)
    if ($window.Current.ProcessId -ne $client.Id) { throw 'UI Automation reported a different window owner.' }
    $null = [Chrovelleaf.FixtureWindow]::SetForegroundWindow($handle)
    $report.foregroundMethod = 'SetForegroundWindow'
    if ([Chrovelleaf.FixtureWindow]::GetForegroundWindow() -ne $handle) {
        $point = [StepperProbeWindow+Point]::new()
        $point.X = 320
        $point.Y = 250
        if (![StepperProbeWindow]::ClientToScreen($handle, [ref]$point)) {
            throw 'Could not locate the blank fixture client area.'
        }
        $null = Until 'foreground fixture' {
            [Chrovelleaf.FixtureWindow]::GetForegroundWindow() -eq $handle -or
                [Chrovelleaf.FixtureWindow]::ActivateHitPoint($handle, $point.X, $point.Y)
        }
        $report.foregroundMethod = 'blank client hit point'
    }

    foreach ($slot in 'increment','decrement') {
        $stepperName = if ($slot -eq 'increment') { 'Increase Provider amount' } else { 'Decrease Provider amount' }
        foreach ($path in 'retain','depart') {
            $null = Send-Request reset
            $sibling = Find-Node $siblingName
            Observe 'enabled' (Invoke-Observed { $sibling.SetFocus() })
            $stepper = Find-Node $stepperName
            Observe 'focus-request' (Invoke-Observed { $stepper.SetFocus() })
            Observe 'focused-by-action' (Invoke-Observed { $stepper.GetCurrentPattern($invokePattern).Invoke() })
            $null = Send-Request reset
            Observe 'focused'
            $held = $null
            $null = $stepper.TryGetCurrentPattern($invokePattern, [ref]$held)
            $null = Send-Request disable
            Observe 'disabled'
            $current = Find-Node $stepperName
            $fresh = $null
            $hasFresh = $current.TryGetCurrentPattern($invokePattern, [ref]$fresh)
            $attempts = [ordered]@{
                held = if ($held) { Invoke-Observed { $held.Invoke() } } else { 'unavailable' }
                fresh = if ($hasFresh) { Invoke-Observed { $fresh.Invoke() } } else { 'unavailable' }
            }
            Observe 'disabled-action' $attempts
            if ($path -eq 'depart') {
                $sibling = Find-Node $siblingName
                Observe 'departed' (Invoke-Observed { $sibling.SetFocus() })
            }
            $null = Send-Request enable
            Observe 'reenabled'
            if ($path -eq 'retain') {
                $current = Find-Node $stepperName
                Observe 'activated' (Invoke-Observed { $current.GetCurrentPattern($invokePattern).Invoke() })
            }
        }
    }
    $null = Send-Request reset
    (Find-Node $siblingName).SetFocus()
    $stepperName = 'Increase Provider amount'
    $stepper = Find-Node $stepperName
    $held = $stepper.GetCurrentPattern($invokePattern)
    $null = Send-Request open-modal
    $close = Find-Node $modalButton
    $report.modal = [ordered]@{ opened = Observe-Modal $stepperName }
    $report.modal.focusAttempt = Invoke-Observed { $stepper.SetFocus() }
    $report.modal.afterFocus = Observe-Modal $stepperName
    $report.modal.actionAttempt = Invoke-Observed { $held.Invoke() }
    $report.modal.afterAction = Observe-Modal $stepperName
    $report.modal.closeAttempt = Invoke-Observed { $close.GetCurrentPattern($invokePattern).Invoke() }
    $null = Until 'closed modal and restored sibling' {
        !(Get-Node $modalButton) -and (Focused-Owner) -eq $siblingName
    }
    $report.modal.closed = Observe-Modal $stepperName
    $null = Send-Request quit
    if (!$client.WaitForExit(5000)) { throw 'Fixture did not exit.' }
    $report.exit = $client.ExitCode
    if ($client.ExitCode) { throw "Fixture exited with $($client.ExitCode)." }
} finally {
    if (!$client.HasExited) { $client.Kill(); $client.WaitForExit() }
    $client.Dispose()
    $report | ConvertTo-Json -Depth 9 | Set-Content -LiteralPath (Join-Path $folder 'provider.json') -Encoding utf8
}
