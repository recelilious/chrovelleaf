# SPDX-License-Identifier: Apache-2.0
param(
    [Parameter(Mandatory)][string]$Fixture,
    [Parameter(Mandatory)][string]$OutputDirectory
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$automation = [Windows.Automation.AutomationElement]
$descendants = [Windows.Automation.TreeScope]::Descendants
$slowdown = 24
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

function Wait-Element([string]$Name, [switch]$Absent) {
    $condition = [Windows.Automation.PropertyCondition]::new($automation::NameProperty, $Name)
    $timer = [Diagnostics.Stopwatch]::StartNew()
    do {
        $client.Refresh()
        if ($client.HasExited) { throw "The actions fixture exited while waiting for $Name." }
        if ($client.MainWindowHandle -ne [IntPtr]::Zero) {
            $window = $automation::FromHandle($client.MainWindowHandle)
            $node = $window.FindFirst($descendants, $condition)
            if ([bool]$node -ne $Absent.IsPresent) { return $node }
        }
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

try {
    $null = Wait-Element 'Collection bar closed'
    $null = Wait-Element 'Copy' -Absent
    $null = Wait-Element 'Copy callbacks: 0'
    (Get-Invoke (Wait-Element 'Select one')).Invoke()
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
    $null = Wait-Element 'Collection bar exiting'
    $null = Wait-Element 'Collection bar closed'
    foreach ($name in @('Copy', 'Clear selection', '1 selected', 'Actions')) {
        $null = Wait-Element $name -Absent
    }
    $stale = 'returned without a provider error'
    try {
        $invoke.Invoke()
    } catch {
        $stale = $_.Exception.GetBaseException().GetType().FullName
    }
    Start-Sleep -Milliseconds 180
    $null = Wait-Element 'Copy callbacks: 1'
    $null = Wait-Element 'Exiting Copy callbacks: 1'
    $report = @{
        provider = 'UI Automation'
        animationSlowdown = $slowdown
        exiting = $exiting
        callbackDeliveredDuringExit = $true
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
