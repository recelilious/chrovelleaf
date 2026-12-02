[CmdletBinding()]
param (
    [Parameter(Mandatory)]
    [string]$Fixture
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes

$start = [System.Diagnostics.ProcessStartInfo]::new((Resolve-Path -LiteralPath $Fixture).Path, '--probe')
$start.UseShellExecute = $false
$start.CreateNoWindow = $true
$start.EnvironmentVariables['SLINT_SCALE_FACTOR'] = '2'
$client = [System.Diagnostics.Process]::Start($start)
try {
    $deadline = [datetime]::UtcNow.AddSeconds(8)
    $buttons = @()
    do {
        if ($client.HasExited) {
            throw 'The native fixture exited before UI Automation found its controls.'
        }
        $client.Refresh()
        $handle = $client.MainWindowHandle
        if ($handle -ne [IntPtr]::Zero) {
            $window = [System.Windows.Automation.AutomationElement]::FromHandle($handle)
            $elements = $window.FindAll(
                [System.Windows.Automation.TreeScope]::Descendants,
                [System.Windows.Automation.Condition]::TrueCondition
            )
            $buttons = @($elements | Where-Object {
                $_.Current.ControlType -eq [System.Windows.Automation.ControlType]::Button -and
                    $_.Current.Name -in @('Before Divider', 'After Divider')
            })
        }
        if ($buttons.Count -eq 2) { break }
        Start-Sleep -Milliseconds 100
    } while ([datetime]::UtcNow -lt $deadline)

    if ($buttons.Count -ne 2) {
        throw 'UI Automation did not expose both control buttons.'
    }
    $separators = @($elements | Where-Object {
        $_.Current.ControlType -eq [System.Windows.Automation.ControlType]::Separator
    })
    if ($separators.Count -ne 0) {
        throw 'The native separator is now visible. Review its orientation and update the gap record.'
    }
    [pscustomobject]@{
        positiveControls = @($buttons | ForEach-Object { $_.Current.Name })
        separators = $separators.Count
    } | ConvertTo-Json -Compress
} finally {
    if (!$client.HasExited) {
        $null = $client.CloseMainWindow()
        if (!$client.WaitForExit(2000)) { $client.Kill() }
    }
    $client.Dispose()
}
