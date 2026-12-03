# SPDX-License-Identifier: Apache-2.0
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string] $Client,
    [Parameter(Mandatory)][string] $Probe,
    [Parameter(Mandatory)][ValidateSet('stock','extended')][string] $Mode
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
. (Join-Path $PSScriptRoot '../fixture-window.ps1')
$previousWindow = [Chrovelleaf.FixtureWindow]::GetForegroundWindow()
$testWindow = [IntPtr]::Zero
$env:SLINT_BACKEND = 'winit-software'
$env:SLINT_SCALE_FACTOR = '1'
$commandFile = Join-Path ([IO.Path]::GetTempPath()) ('chrovelleaf-table-' + [Guid]::NewGuid() + '.txt')
$start = [Diagnostics.ProcessStartInfo]::new((Resolve-Path -LiteralPath $Client).Path)
$start.UseShellExecute = $false
$start.ArgumentList.Add('--accessibility')
$start.ArgumentList.Add($commandFile)
$fixture = [Diagnostics.Process]::Start($start)
try {
    $deadline = [DateTime]::UtcNow.AddSeconds(15)
    do {
        $fixture.Refresh()
        if ($fixture.HasExited) { throw 'The table fixture exited before its window was available.' }
        if ($fixture.MainWindowTitle -eq 'Chrovelleaf table and tree views') {
            $testWindow = $fixture.MainWindowHandle
        }
        if ($testWindow -ne [IntPtr]::Zero) { break }
        Start-Sleep -Milliseconds 80
    } while ([DateTime]::UtcNow -lt $deadline)
    if ($testWindow -eq [IntPtr]::Zero) { throw 'The table fixture did not expose its window.' }
    [void][Chrovelleaf.FixtureWindow]::SetForegroundWindow($testWindow)
    if ([Chrovelleaf.FixtureWindow]::GetForegroundWindow() -ne $testWindow) {
        $bounds = [Windows.Automation.AutomationElement]::FromHandle($testWindow).Current.BoundingRectangle
        # The frameless fixture has padding above the table. Verify the hit point before activating it.
        if (![Chrovelleaf.FixtureWindow]::ActivateHitPoint($testWindow, [int]($bounds.Left + 4), [int]($bounds.Top + 4))) {
            throw 'The table fixture could not take foreground focus at its own hit point.'
        }
    }
    & (Resolve-Path -LiteralPath $Probe).Path $fixture.Id $Mode $commandFile
    exit $LASTEXITCODE
} finally {
    $restoreFocus = [Chrovelleaf.FixtureWindow]::GetForegroundWindow() -eq $testWindow
    if (!$fixture.HasExited) {
        $null = $fixture.CloseMainWindow()
        if (!$fixture.WaitForExit(3000)) { Stop-Process -Id $fixture.Id }
    }
    $fixture.Dispose()
    if ($restoreFocus -and $previousWindow -ne [IntPtr]::Zero) {
        [void][Chrovelleaf.FixtureWindow]::SetForegroundWindow($previousWindow)
    }
    Remove-Item -LiteralPath $commandFile, "$commandFile.new" -Force -ErrorAction SilentlyContinue
}
