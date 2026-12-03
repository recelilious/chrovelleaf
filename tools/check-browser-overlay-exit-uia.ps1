[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Title,
    [Parameter(Mandatory)][string]$Name,
    [switch]$Invoke,
    [switch]$ExpectAbsent,
    [switch]$ButtonOnly
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$automation = [Windows.Automation.AutomationElement]
$scope = [Windows.Automation.TreeScope]::Descendants
$condition = [Windows.Automation.PropertyCondition]::new($automation::NameProperty, $Name)
if ($ButtonOnly) {
    $buttonType = [Windows.Automation.PropertyCondition]::new($automation::ControlTypeProperty,
        [Windows.Automation.ControlType]::Button)
    $condition = [Windows.Automation.AndCondition]::new($condition, $buttonType)
}
$deadline = [DateTime]::UtcNow.AddSeconds(5)
do {
    $process = Get-Process -Name chrome -ErrorAction SilentlyContinue |
        Where-Object { $_.MainWindowTitle.StartsWith($Title) -and $_.MainWindowHandle -ne 0 } |
        Select-Object -First 1
    if ($process) {
        $window = $automation::FromHandle($process.MainWindowHandle)
        $button = $window.FindFirst($scope, $condition)
        if ([bool]$button -ne $ExpectAbsent.IsPresent) { break }
    }
    Start-Sleep -Milliseconds 50
} while ([DateTime]::UtcNow -lt $deadline)
if (!$process -or [bool]$button -eq $ExpectAbsent.IsPresent) { throw "Unexpected UI Automation presence for $Name." }
if (!$button) {
    @{present = $false} | ConvertTo-Json -Compress
    exit
}
$pattern = $null
$canInvoke = $button.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern, [ref]$pattern)
$result = @{
    present = $true
    role = $button.Current.ControlType.ProgrammaticName
    enabled = $button.Current.IsEnabled
    focusable = $button.Current.IsKeyboardFocusable
    offscreen = $button.Current.IsOffscreen
    invokePattern = $canInvoke
}
if ($Invoke) {
    if (!$canInvoke) { throw "UI Automation did not expose InvokePattern for $Name." }
    $pattern.Invoke()
}
$result | ConvertTo-Json -Compress
