# SPDX-License-Identifier: Apache-2.0
param(
    [Parameter(Mandatory)][string] $Client,
    [Parameter(Mandatory)][int] $Rows,
    [Parameter(Mandatory)][string] $Output
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
. (Join-Path $PSScriptRoot '../fixture-window.ps1')

$uia = [System.Windows.Automation.AutomationElement]
$scope = [System.Windows.Automation.TreeScope]::Descendants
$out = (New-Item -ItemType Directory -Path $Output).FullName
$start = [Diagnostics.ProcessStartInfo]::new((Resolve-Path -LiteralPath $Client).Path)
$start.UseShellExecute = $false
$start.ArgumentList.Add($out)
$start.ArgumentList.Add([string]$Rows)
$start.Environment['CHROVELLEAF_FOCUS_TRACE'] = Join-Path $out 'focus.csv'
$previous = [Chrovelleaf.FixtureWindow]::GetForegroundWindow()
$app = [Diagnostics.Process]::Start($start)
$handle = [IntPtr]::Zero

function Wait-Until([string] $Description, [scriptblock] $Condition) {
    $deadline = [DateTime]::UtcNow.AddSeconds(30)
    do {
        if ($app.HasExited) { throw "Client exited $($app.ExitCode) during $Description" }
        if (& $Condition) { return }
        Start-Sleep -Milliseconds 50
    } while ([DateTime]::UtcNow -lt $deadline)
    throw "Timed out during $Description"
}

try {
    Wait-Until 'window launch' {
        $app.Refresh()
        $app.MainWindowHandle -ne [IntPtr]::Zero
    }
    $handle = $app.MainWindowHandle
    $root = $uia::FromHandle($handle)
    if ($root.Current.ProcessId -ne $app.Id) { throw 'The HWND belongs to a different process' }
    if (![Chrovelleaf.FixtureWindow]::SetFixtureTopmost($handle, $true)) { throw 'Could not raise the fixture' }
    $bounds = $root.Current.BoundingRectangle
    Wait-Until 'foreground activation' {
        [void][Chrovelleaf.FixtureWindow]::SetForegroundWindow($handle)
        [Chrovelleaf.FixtureWindow]::GetForegroundWindow() -eq $handle -or
            [Chrovelleaf.FixtureWindow]::ActivateHitPoint($handle,
                [int]($bounds.X + $bounds.Width / 2), [int]($bounds.Y + $bounds.Height / 2))
    }
    $name = [System.Windows.Automation.PropertyCondition]::new($uia::NameProperty, 'Last endpoint')
    Wait-Until 'UIA positive control' { $null -ne ($uia::FromHandle($handle)).FindFirst($scope, $name) }
    [IO.File]::WriteAllText((Join-Path $out 'request'), 'start')
    Wait-Until 'focus sequence' {
        $focus = $uia::FocusedElement.Current
        (Test-Path (Join-Path $out 'complete')) -and $focus.ProcessId -eq $app.Id -and $focus.Name -ceq 'Last endpoint'
    }
    $focus = $uia::FocusedElement.Current
    @{ fillerRows=$Rows; directedMoves=120; finalName=$focus.Name; finalRole=$focus.ControlType.ProgrammaticName } |
        ConvertTo-Json | Set-Content (Join-Path $out 'result.json')
} finally {
    if (!$app.HasExited) {
        if ($handle -ne [IntPtr]::Zero) { [void][Chrovelleaf.FixtureWindow]::SetFixtureTopmost($handle, $false) }
        [void]$app.CloseMainWindow()
        if (!$app.WaitForExit(3000)) { Stop-Process -Id $app.Id }
    }
    $app.Dispose()
    if ($previous -ne [IntPtr]::Zero) { [void][Chrovelleaf.FixtureWindow]::SetForegroundWindow($previous) }
}
