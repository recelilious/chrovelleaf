# SPDX-License-Identifier: Apache-2.0
param(
    [Parameter(Mandatory)][string]$Fixture,
    [Parameter(Mandatory)][string]$Output
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$env:SLINT_BACKEND = 'winit-software'
$process = Start-Process (Resolve-Path -LiteralPath $Fixture).Path '--accessibility' -PassThru -WindowStyle Hidden
$automation = [Windows.Automation.AutomationElement]
$scope = [Windows.Automation.TreeScope]::Descendants

function Wait-Name([string]$Name) {
    $condition = [Windows.Automation.PropertyCondition]::new($automation::NameProperty, $Name)
    $limit = [Diagnostics.Stopwatch]::StartNew()
    do {
        $process.Refresh()
        if ($process.HasExited) { throw "Link palette fixture exited while waiting for $Name." }
        if ($process.MainWindowHandle -ne [IntPtr]::Zero) {
            $window = $automation::FromHandle($process.MainWindowHandle)
            $found = $window.FindAll($scope, $condition)
            if ($found.Count -eq 1) { return $found[0] }
        }
        Start-Sleep -Milliseconds 40
    } while ($limit.ElapsedMilliseconds -lt 5000)
    throw "Expected a unique UI Automation element named $Name."
}

function Get-InvokePattern($Node) {
    if ($Node.Current.ControlType -ne [Windows.Automation.ControlType]::Button -or !$Node.Current.IsEnabled) {
        throw "Expected an enabled Button fallback for $($Node.Current.Name)."
    }
    $Node.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern)
}

try {
    $name = 'Inline primary link'
    $target = Wait-Name $name
    $originalId = $target.GetRuntimeId() -join '.'
    $route = Get-InvokePattern $target
    $action = Get-InvokePattern (Wait-Name 'Inline secondary action')
    $toggle = Get-InvokePattern (Wait-Name 'Change test palette')
    $disabled = Wait-Name 'Disabled inline link'
    if ($disabled.Current.IsEnabled) { throw 'Disabled Link is enabled in UI Automation.' }
    $null = Get-InvokePattern (Wait-Name 'LinkButton control')

    $null = Wait-Name 'Full injected palette'
    $toggle.Invoke()
    $null = Wait-Name 'Unavailable injected palette'
    $null = Wait-Name 'Route count: 0'
    $null = Wait-Name 'Action count: 0'
    if (((Wait-Name $name).GetRuntimeId() -join '.') -ne $originalId) { throw 'Palette change replaced the Link node.' }
    $route.Invoke()
    $null = Wait-Name 'Route count: 1'
    $action.Invoke()
    $null = Wait-Name 'Action count: 1'
    $null = Wait-Name 'Route count: 1'
    $toggle.Invoke()
    $null = Wait-Name 'Full injected palette'
    $null = Wait-Name 'Route count: 1'
    $null = Wait-Name 'Action count: 1'
    if (((Wait-Name $name).GetRuntimeId() -join '.') -ne $originalId) { throw 'Palette restoration replaced the Link node.' }
    $route.Invoke()
    $null = Wait-Name 'Route count: 2'
    @{provider = 'Windows UI Automation'; palette = 'host-injected'; role = 'ControlType.Button'
      linkName = $name; stableRuntimeId = $true; disabled = $true; linkButtonInvokable = $true
      routes = 2; actionOnlyInvokes = 1; paletteChangeInvokes = 0} |
        ConvertTo-Json | Tee-Object -FilePath $Output
} finally {
    if (!$process.HasExited) {
        $null = $process.CloseMainWindow()
        if (!$process.WaitForExit(3000)) { $process.Kill() }
    }
    $process.Dispose()
}
