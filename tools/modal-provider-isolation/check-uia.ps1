# SPDX-License-Identifier: Apache-2.0
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Executable, [Parameter(Mandatory)][string]$Output,
    [ValidateSet('stock', 'extended')][string]$Profile = 'extended')

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$uia = [Windows.Automation.AutomationElement]
$root = $uia::RootElement
$dialogFlag = [Windows.Automation.AutomationProperty]::LookupById(30174)
if (!$dialogFlag) { throw 'Windows UI Automation did not register IsDialog.' }
$start = [Diagnostics.ProcessStartInfo]::new((Resolve-Path $Executable).Path, ('"' + (Resolve-Path $Output).Path + '"'))
$start.UseShellExecute = $false
$start.EnvironmentVariables['SLINT_SLOW_ANIMATIONS'] = '12'
$client = [Diagnostics.Process]::Start($start)
$tree = [Windows.Automation.TreeScope]::Descendants
$statePath = Join-Path $Output 'state.json'
$commandPath = Join-Path $Output 'command.txt'
$extended = $Profile -eq 'extended'

function Until($Label, [scriptblock]$Check) {
    $deadline = [DateTime]::UtcNow.AddSeconds(8)
    do {
        if ($client.HasExited) { throw "Client stopped while waiting for $Label." }
        try { $result = & $Check; if ($result) { return $result } }
        catch [Windows.Automation.ElementNotAvailableException] {}
        Start-Sleep -Milliseconds 30
    } while ([DateTime]::UtcNow -lt $deadline)
    throw "Timed out observing $Label."
}

function Find-Name($Root, [string]$Name, $Scope = $tree) {
    $condition = [Windows.Automation.PropertyCondition]::new($uia::NameProperty, $Name)
    $Root.FindFirst($Scope, $condition)
}

function Read-State {
    try { Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json }
    catch { $null }
}

function Button($Root, $Name) { Until $Name { Find-Name $Root $Name } }

function Invoke-Provider($Node) {
    $action = $Node.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern)
    $action.Invoke()
}

function Try-Held($Node) {
    try { Invoke-Provider $Node; 'invoked' }
    catch { $_.Exception.GetBaseException().GetType().Name }
}

function Assert-Role($Window, $Name) {
    $node = Button $Window $Name
    $type = $node.Current.ControlType.ProgrammaticName
    $isDialog = $node.GetCurrentPropertyValue($dialogFlag) -eq $true
    $windowPattern = $null
    $hasWindow = $node.TryGetCurrentPattern([Windows.Automation.WindowPattern]::Pattern, [ref]$windowPattern)
    $modal = $hasWindow -and $windowPattern.Current.IsModal
    $expected = if ($extended) { 'ControlType.Window' } else { 'ControlType.Group' }
    if ($type -ne $expected -or $isDialog -ne $extended -or $modal -ne $extended) {
        throw "Unexpected UIA role for $Name ($type, dialog=$isDialog, modal=$modal)."
    }
    @{name = $Name; type = $type; isDialog = $isDialog; modal = $modal; helpText = $node.Current.HelpText}
}

function Assert-Covered($Window, $Name) {
    $null = Until "coverage of $Name" { [bool](Find-Name $Window $Name) -ne $extended }
}

try {
    $hostWindow = Until 'host window' { Find-Name $root 'Chrovelleaf modal provider host' ([Windows.Automation.TreeScope]::Children) }
    $siblingWindow = Until 'sibling window' { Find-Name $root 'Chrovelleaf modal provider sibling' ([Windows.Automation.TreeScope]::Children) }
    if ($hostWindow.Current.ProcessId -ne $client.Id -or $siblingWindow.Current.ProcessId -ne $client.Id) {
        throw 'Unexpected fixture window owner.'
    }
    $heldBackground = Button $hostWindow 'Provider background'
    Invoke-Provider (Button $hostWindow 'Open provider outer')
    $outer = Assert-Role $hostWindow 'Provider outer'
    Assert-Covered $hostWindow 'Provider background'
    $backgroundAttempt = Try-Held $heldBackground
    Invoke-Provider (Button $siblingWindow 'Provider sibling action')
    $null = Until 'first sibling action' { (Read-State).sibling -eq 1 }
    $heldOuter = Button $hostWindow 'Provider outer action'
    Invoke-Provider (Button $hostWindow 'Open provider inner')
    $inner = Assert-Role $hostWindow 'Provider inner'
    Assert-Covered $hostWindow 'Provider outer action'
    Assert-Covered $hostWindow 'Provider outer'
    Assert-Covered $hostWindow 'Provider background'
    $outerAttempt = Try-Held $heldOuter
    Invoke-Provider (Button $siblingWindow 'Provider sibling action')
    $null = Until 'second sibling action' { (Read-State).sibling -eq 2 }
    Invoke-Provider (Button $hostWindow 'Confirm provider inner')
    $null = Until 'inner closed and returned focus' { $s = Read-State; $s.inner -eq 1 -and !$s.innerOpen -and $s.nestedFocus }
    $restored = Assert-Role $hostWindow 'Provider outer'
    Assert-Covered $hostWindow 'Provider background'
    if ($extended -and ((Read-State).background -ne 0 -or (Read-State).outer -ne 0)) { throw 'A covered action reached the application.' }
    $coveredCounters = Read-State
    Invoke-Provider (Button $hostWindow 'Provider outer action')
    Invoke-Provider (Button $hostWindow 'Close provider outer')
    $null = Until 'outer closed and returned focus' { $s = Read-State; !$s.outerOpen -and $s.originFocus }
    Invoke-Provider (Button $hostWindow 'Provider background')
    $null = Until 'restored background and outer invocation' {
        $s = Read-State; $s.background -eq $coveredCounters.background + 1 -and $s.outer -eq $coveredCounters.outer + 1
    }

    Invoke-Provider (Button $hostWindow 'Open provider outer')
    $null = Assert-Role $hostWindow 'Provider outer'
    Invoke-Provider (Button $hostWindow 'Close provider outer')
    $null = Until 'logical close before reversal' { !(Read-State).outerOpen }
    Set-Content -LiteralPath $commandPath 'reverse-outer' -Encoding ascii
    $null = Until 'reversed open' { (Read-State).outerOpen }
    $null = Assert-Role $hostWindow 'Provider outer'
    Assert-Covered $hostWindow 'Provider background'
    Invoke-Provider (Button $hostWindow 'Close provider outer')
    $null = Until 'return focus after reversal' { (Read-State).originFocus }
    Invoke-Provider (Button $hostWindow 'Open provider popover')
    Invoke-Provider (Button $hostWindow 'Provider popover action')
    $null = Button $hostWindow 'Provider background'
    $null = Until 'nonmodal action' { (Read-State).popover -eq 1 }
    @{profile = $Profile; provider = 'UIA'; outer = $outer; inner = $inner; restored = $restored;
        heldBackground = $backgroundAttempt; heldOuter = $outerAttempt; whileCovered = $coveredCounters;
        final = (Read-State); reversal = $true; backgroundWithPopover = $true} | ConvertTo-Json -Depth 6 -Compress
    Set-Content -LiteralPath $commandPath 'quit' -Encoding ascii
    if (!$client.WaitForExit(2500) -or $client.ExitCode -ne 0) { throw 'Client did not exit normally.' }
} finally {
    if (!$client.HasExited) { $client.Kill(); $client.WaitForExit() }
    $client.Dispose()
}
