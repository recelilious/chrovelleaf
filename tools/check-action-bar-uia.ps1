# SPDX-License-Identifier: Apache-2.0
param(
    [Parameter(Mandatory)][string]$Fixture,
    [Parameter(Mandatory)][string]$OutputDirectory,
    [switch]$RequireLateAction,
    [switch]$ExpectStockClip
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$automation = [Windows.Automation.AutomationElement]
$descendants = [Windows.Automation.TreeScope]::Descendants
$slowdown = 24
if ($RequireLateAction -and $ExpectStockClip) { throw 'Select the extended or stock expectation.' }
$null = New-Item -ItemType Directory -Path $OutputDirectory -Force
$start = @{
    FilePath = (Resolve-Path -LiteralPath $Fixture).Path
    ArgumentList = '--collection-accessibility'
    WindowStyle = 'Hidden'
    RedirectStandardOutput = Join-Path $OutputDirectory 'stdout.log'
    RedirectStandardError = Join-Path $OutputDirectory 'stderr.log'
    Environment = @{ SLINT_BACKEND = 'winit-software'; SLINT_SLOW_ANIMATIONS = "$slowdown" }
    PassThru = $true
}
$client = Start-Process @start

function Find-Element([string]$Name) {
    if ($client.MainWindowHandle -eq [IntPtr]::Zero) { return $null }
    $condition = [Windows.Automation.PropertyCondition]::new($automation::NameProperty, $Name)
    $window = $automation::FromHandle($client.MainWindowHandle)
    return $window.FindFirst($descendants, $condition)
}

function Wait-Element([string]$Name, [switch]$Absent) {
    $timer = [Diagnostics.Stopwatch]::StartNew()
    do {
        $client.Refresh()
        if ($client.HasExited) { throw "The actions fixture exited while waiting for $Name." }
        $node = Find-Element $Name
        if ([bool]$node -ne $Absent.IsPresent) { return $node }
        Start-Sleep -Milliseconds 25
    } while ($timer.ElapsedMilliseconds -lt 12000)
    throw "Unexpected UI Automation presence for $Name."
}

function Get-Invoke($Node) {
    if ($Node.Current.ControlType -ne [Windows.Automation.ControlType]::Button -or !$Node.Current.IsEnabled) {
        throw "Expected an enabled UI Automation button for $($Node.Current.Name)."
    }
    return $Node.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern)
}

function Invoke-Held($Pattern) {
    try {
        $Pattern.Invoke()
        return 'returned without a provider error'
    } catch {
        return $_.Exception.GetBaseException().GetType().FullName
    }
}

try {
    $null = Wait-Element 'Collection bar closed'
    $null = Wait-Element 'Copy' -Absent
    $null = Wait-Element 'Copy callbacks: 0'
    $select = Wait-Element 'Select one'
    $rawOffscreen = $select.GetCurrentPropertyValue($automation::IsOffscreenProperty, $true)
    $ordinary = @{
        offscreen = $select.Current.IsOffscreen
        offscreenExplicit = if ($rawOffscreen -ne $automation::NotSupported) { [bool]$rawOffscreen }
    }
    (Get-Invoke $select).Invoke()
    $null = Wait-Element 'Collection bar open'
    $null = Wait-Element 'Copy'
    $null = Wait-Element '1 selected'
    $startExit = Get-Invoke (Wait-Element 'Clear selection')
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $startExit.Invoke()
    $null = Wait-Element 'Collection bar exiting'
    $countLabel = (Wait-Element '1 selected').Current.Name
    $null = Wait-Element 'Clear selection'
    $copy = Wait-Element 'Copy'
    $invoke = Get-Invoke $copy
    $exiting = @{
        role = $copy.Current.ControlType.ProgrammaticName
        enabled = $copy.Current.IsEnabled
        offscreen = $copy.Current.IsOffscreen
        label = $countLabel
        sampledAfterMs = $clock.ElapsedMilliseconds
    }
    $invoke.Invoke()
    $null = Wait-Element 'Exiting Copy callbacks: 1'
    # Sample around 150 ms of animation time while the panel is still exiting.
    $remaining = 150 * $slowdown - $clock.ElapsedMilliseconds
    if ($remaining -gt 0) { Start-Sleep -Milliseconds $remaining }
    $null = Wait-Element 'Collection bar exiting'
    $lateCopy = Find-Element 'Copy'
    $late = @{
        sampledAfterMs = $clock.ElapsedMilliseconds
        copyPresent = [bool]$lateCopy
        clearPresent = [bool](Find-Element 'Clear selection')
        labelPresent = [bool](Find-Element '1 selected')
    }
    $expectedCallbacks = 1
    if ($RequireLateAction) {
        if (!$late.copyPresent -or !$late.clearPresent -or !$late.labelPresent) {
            throw 'The retained exit nodes were not exposed at the late sample.'
        }
        $late.copyOffscreen = $lateCopy.Current.IsOffscreen
        # Exercise the handle obtained at the start of exit again after clipping.
        $invoke.Invoke()
        $null = Wait-Element 'Exiting Copy callbacks: 2'
        $null = Wait-Element 'Collection bar exiting'
        $expectedCallbacks = 2
    }
    if ($ExpectStockClip) {
        if ($late.copyPresent -or $late.clearPresent -or !$late.labelPresent) {
            throw 'Expected the stock provider to omit both fully clipped buttons and retain the count.'
        }
        $late.heldAction = Invoke-Held $invoke
        Start-Sleep -Milliseconds 180
        $null = Wait-Element 'Collection bar exiting'
        if (Find-Element 'Exiting Copy callbacks: 2') { $expectedCallbacks = 2 }
    }
    $null = Wait-Element 'Collection bar closed'
    foreach ($name in @('Copy', 'Clear selection', '1 selected', 'Actions')) {
        $null = Wait-Element $name -Absent
    }
    $stale = Invoke-Held $invoke
    Start-Sleep -Milliseconds 180
    $null = Wait-Element "Copy callbacks: $expectedCallbacks"
    $null = Wait-Element "Exiting Copy callbacks: $expectedCallbacks"
    $report = @{
        provider = 'UI Automation'
        animationSlowdown = $slowdown
        ordinaryButton = $ordinary
        exiting = $exiting
        lateExit = $late
        callbackDeliveredDuringExit = $true
        lateCallbackDelivered = $expectedCallbacks -eq 2
        nodesRemoved = $true
        staleAction = $stale
        staleActionDelivered = $false
    } | ConvertTo-Json
    $report | Set-Content -LiteralPath (Join-Path $OutputDirectory 'uia.json') -Encoding utf8
    Write-Output $report
} finally {
    if (!$client.HasExited) {
        $null = $client.CloseMainWindow()
        if (!$client.WaitForExit(2500)) { $client.Kill() }
    }
    $client.Dispose()
}
