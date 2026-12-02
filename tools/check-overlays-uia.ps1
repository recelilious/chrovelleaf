[CmdletBinding()]
param([Parameter(Mandatory)][string]$Executable)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes

$start = [Diagnostics.ProcessStartInfo]::new((Resolve-Path -LiteralPath $Executable).Path, '--probe')
$start.UseShellExecute = $false
$start.CreateNoWindow = $true
$client = [Diagnostics.Process]::Start($start)
try {
    $deadline = [DateTime]::UtcNow.AddSeconds(8)
    $groups = @()
    $actions = @()
    do {
        if ($client.HasExited) { throw 'The overlay probe exited.' }
        $client.Refresh()
        $handle = $client.MainWindowHandle
        if ($handle -ne [IntPtr]::Zero) {
            $window = [Windows.Automation.AutomationElement]::FromHandle($handle)
            $elements = $window.FindAll(
                [Windows.Automation.TreeScope]::Descendants,
                [Windows.Automation.Condition]::TrueCondition
            )
            $groups = @($elements | Where-Object {
                $_.Current.Name -eq 'Overlay' -and
                    $_.Current.ControlType -eq [Windows.Automation.ControlType]::Group
            })
            $actions = @($elements | Where-Object {
                $_.Current.Name -in @('Done', 'Continue') -and
                    $_.Current.ControlType -eq [Windows.Automation.ControlType]::Button
            })
        }
        if ($groups.Count -eq 1 -and $actions.Count -eq 2) { break }
        Start-Sleep -Milliseconds 100
    } while ([DateTime]::UtcNow -lt $deadline)

    if ($groups.Count -ne 1 -or $actions.Count -ne 2) {
        throw 'UI Automation did not expose the named group and both buttons.'
    }
    [pscustomobject]@{
        group = $groups[0].Current.Name
        buttons = @($actions | ForEach-Object { $_.Current.Name })
        backgroundButtonVisible = @($elements | Where-Object { $_.Current.Name -eq 'Before' }).Count -gt 0
    } | ConvertTo-Json -Compress
} finally {
    if (!$client.HasExited) {
        $null = $client.CloseMainWindow()
        if (!$client.WaitForExit(2000)) { $client.Kill() }
    }
    $client.Dispose()
}
