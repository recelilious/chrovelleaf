# SPDX-License-Identifier: Apache-2.0
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Client)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

$expected = @(
    @{ Name = 'Inventory heading'; Role = 'ControlType.Text' }
    @{ Name = ''; Role = 'ControlType.Separator' }
    @{ Name = 'Category'; Role = 'ControlType.Button' }
    @{ Name = 'Compact details'; Role = 'ControlType.Group' }
    @{ Name = 'Inventory'; Role = 'ControlType.Table' }
    @{ Name = 'Folders'; Role = 'ControlType.Tree' }
    @{ Name = 'Projects'; Role = 'ControlType.TreeItem' }
)
$fixture = Start-Process -FilePath (Resolve-Path -LiteralPath $Client).Path -ArgumentList '--combined' -PassThru
try {
    $byProcess = [Windows.Automation.PropertyCondition]::new(
        [Windows.Automation.AutomationElement]::ProcessIdProperty, $fixture.Id)
    $deadline = [DateTime]::UtcNow.AddSeconds(20)
    do {
        if ($fixture.HasExited) { throw "Fixture exited before the UIA probe completed ($($fixture.ExitCode))." }
        $window = [Windows.Automation.AutomationElement]::RootElement.FindFirst(
            [Windows.Automation.TreeScope]::Children, $byProcess)
        if ($window) {
            $nodes = $window.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition)
            $observed = @($nodes | ForEach-Object {
                [pscustomobject]@{ Name = $_.Current.Name; Role = $_.Current.ControlType.ProgrammaticName }
            })
            $missing = @($expected | Where-Object {
                $want = $_
                !($observed | Where-Object { $_.Name -ceq $want.Name -and $_.Role -eq $want.Role })
            })
            if ($missing.Count -eq 0) { $observed | ConvertTo-Json; return }
        }
        Start-Sleep -Milliseconds 150
    } while ([DateTime]::UtcNow -lt $deadline)
    if (!$window) { throw 'The combined example did not expose a UIA window.' }
    throw ('Missing UIA controls: ' + ($missing | ConvertTo-Json -Compress))
} finally {
    if (!$fixture.HasExited) {
        $null = $fixture.CloseMainWindow()
        if (!$fixture.WaitForExit(3000)) { Stop-Process -Id $fixture.Id }
    }
    $fixture.Dispose()
}
