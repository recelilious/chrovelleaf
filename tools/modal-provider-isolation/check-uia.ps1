# SPDX-License-Identifier: Apache-2.0
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Executable, [Parameter(Mandatory)][string]$Output,
    [ValidateSet('stock', 'extended')][string]$Profile = 'extended')

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -TypeDefinition @'
using System.Runtime.InteropServices;
public static class ModalUiaProperty {
    [DllImport("UIAutomationCore.dll")]
    private static extern int UiaGetPropertyValue(SafeHandle node, int property,
        [MarshalAs(UnmanagedType.Struct)] out object value);
    public static string Read(SafeHandle node, int id) {
        object value;
        Marshal.ThrowExceptionForHR(UiaGetPropertyValue(node, id, out value));
        return value as string;
    }
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(System.IntPtr window);
    [DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();
}
'@
$uia = [Windows.Automation.AutomationElement]
$root = $uia::RootElement
$dialogFlag = [Windows.Automation.AutomationProperty]::LookupById(30174)
if (!$dialogFlag) { throw 'Windows UI Automation did not register IsDialog.' }
$nativeNode = $uia.GetField('_hnode', [Reflection.BindingFlags]'NonPublic,Instance')
if (!$nativeNode) { throw 'Cannot read the Windows PowerShell UI Automation node handle.' }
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

function Try-Held($Node, $InvokePattern) {
    $result = @{}
    try { $InvokePattern.Invoke(); $result.invoke = 'returned' }
    catch { $result.invoke = $_.Exception.GetBaseException().GetType().Name }
    try { $Node.SetFocus(); $result.focus = 'returned' }
    catch { $result.focus = $_.Exception.GetBaseException().GetType().Name }
    $result
}

function Assert-Role($Window, $Name, $AriaRole = 'dialog') {
    $node = Button $Window $Name
    $type = $node.Current.ControlType.ProgrammaticName
    $isDialog = $node.GetCurrentPropertyValue($dialogFlag) -eq $true
    $windowPattern = $null
    $hasWindow = $node.TryGetCurrentPattern([Windows.Automation.WindowPattern]::Pattern, [ref]$windowPattern)
    $modal = $hasWindow -and $windowPattern.Current.IsModal
    $aria = [ModalUiaProperty]::Read($nativeNode.GetValue($node), 30101)
    $description = [ModalUiaProperty]::Read($nativeNode.GetValue($node), 30159)
    $expected = if ($extended) { 'ControlType.Window' } else { 'ControlType.Group' }
    if ($type -ne $expected -or $isDialog -ne $extended -or $modal -ne $extended -or ($extended -and $aria -ne $AriaRole)) {
        throw "Unexpected UIA role for $Name ($type, dialog=$isDialog, modal=$modal)."
    }
    if ($AriaRole -eq 'alertdialog' -and $description -ne 'Provider alert description') { throw 'The alert description was not exposed.' }
    @{name = $Name; type = $type; ariaRole = $aria; isDialog = $isDialog; modal = $modal; description = $description}
}

function Assert-Covered($Window, $Name) {
    $null = Until "coverage of $Name" { [bool](Find-Name $Window $Name) -ne $extended }
}

function Provider-Focus($Window, $Name, $Phase = 'after close') {
    if ($extended) {
        return Until "UIA focus on $Name ($Phase)" {
            $node = Find-Name $Window $Name
            $node -and $node.Current.HasKeyboardFocus
        }
    }
    (Button $Window $Name).Current.HasKeyboardFocus
}

function Set-HostForeground([IntPtr]$Handle) {
    if ([ModalUiaProperty]::GetForegroundWindow() -ne $Handle) {
        $null = [ModalUiaProperty]::SetForegroundWindow($Handle)
        $null = Until 'native host foreground' { [ModalUiaProperty]::GetForegroundWindow() -eq $Handle }
    }
}

try {
    $hostWindow = Until 'host window' { Find-Name $root 'Chrovelleaf modal provider host' ([Windows.Automation.TreeScope]::Children) }
    $siblingWindow = Until 'sibling window' { Find-Name $root 'Chrovelleaf modal provider sibling' ([Windows.Automation.TreeScope]::Children) }
    if ($hostWindow.Current.ProcessId -ne $client.Id -or $siblingWindow.Current.ProcessId -ne $client.Id) {
        throw 'Unexpected fixture window owner.'
    }
    $handle = [IntPtr]$hostWindow.Current.NativeWindowHandle
    Set-HostForeground $handle
    $heldBackground = Button $hostWindow 'Provider background'
    $heldBackgroundInvoke = $heldBackground.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern)
    Invoke-Provider (Button $hostWindow 'Open provider outer')
    $outer = Assert-Role $hostWindow 'Provider outer'
    Assert-Covered $hostWindow 'Provider background'
    $null = Provider-Focus $hostWindow 'Open provider inner' 'before the retained request'
    $backgroundAttempt = Try-Held $heldBackground $heldBackgroundInvoke
    $backgroundAttempt.focusStayedInModal = Provider-Focus $hostWindow 'Open provider inner' 'after the retained request'
    Invoke-Provider (Button $siblingWindow 'Provider sibling action')
    $null = Until 'first sibling action' { (Read-State).sibling -eq 1 }
    Set-HostForeground $handle
    $heldOuter = Button $hostWindow 'Provider outer action'
    $heldOuterInvoke = $heldOuter.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern)
    Invoke-Provider (Button $hostWindow 'Open provider inner')
    $inner = Assert-Role $hostWindow 'Provider inner' 'alertdialog'
    Assert-Covered $hostWindow 'Provider outer action'
    Assert-Covered $hostWindow 'Provider outer'
    Assert-Covered $hostWindow 'Provider background'
    $null = Provider-Focus $hostWindow 'Confirm provider inner' 'before the retained request'
    $outerAttempt = Try-Held $heldOuter $heldOuterInvoke
    $outerAttempt.focusStayedInModal = Provider-Focus $hostWindow 'Confirm provider inner' 'after the retained request'
    Invoke-Provider (Button $siblingWindow 'Provider sibling action')
    $null = Until 'second sibling action' { (Read-State).sibling -eq 2 }
    Set-HostForeground $handle
    if ($extended) {
        foreach ($attempt in @($backgroundAttempt, $outerAttempt)) {
            if ($attempt.focus -eq 'returned' -or $attempt.invoke -eq 'returned') {
                throw 'A retained UIA handle accepted a covered focus or invoke request.'
            }
        }
    }
    Invoke-Provider (Button $hostWindow 'Confirm provider inner')
    $null = Until 'inner closed and returned focus' { $s = Read-State; $s.inner -eq 1 -and !$s.innerOpen -and $s.nestedFocus }
    $restored = Assert-Role $hostWindow 'Provider outer'
    Assert-Covered $hostWindow 'Provider background'
    $nestedProviderFocus = Provider-Focus $hostWindow 'Open provider inner'
    $coveredCounters = Read-State
    $expectedCoveredCount = if ($extended) { 0 } else { 1 }
    if ($coveredCounters.background -ne $expectedCoveredCount -or $coveredCounters.outer -ne $expectedCoveredCount) {
        throw "Unexpected covered action counts: background=$($coveredCounters.background), outer=$($coveredCounters.outer)."
    }
    Invoke-Provider (Button $hostWindow 'Provider outer action')
    Invoke-Provider (Button $hostWindow 'Close provider outer')
    $null = Until 'outer closed and returned focus' { $s = Read-State; !$s.outerOpen -and $s.originFocus }
    $originProviderFocus = Provider-Focus $hostWindow 'Open provider outer'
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
        nestedProviderFocus = $nestedProviderFocus; originProviderFocus = $originProviderFocus;
        final = (Read-State); reversal = $true; backgroundWithPopover = $true} | ConvertTo-Json -Depth 6 -Compress
    Set-Content -LiteralPath $commandPath 'quit' -Encoding ascii
    if (!$client.WaitForExit(2500) -or $client.ExitCode -ne 0) { throw 'Client did not exit normally.' }
} finally {
    if (!$client.HasExited) { $client.Kill(); $client.WaitForExit() }
    $client.Dispose()
}
