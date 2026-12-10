param(
    [Parameter(Mandatory)][string]$Fixture,
    [Parameter(Mandatory)][string]$OutputDirectory,
    [ValidateSet('light', 'dark')][string]$SystemPalette
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$env:SLINT_BACKEND = 'winit-software'
$null = New-Item -ItemType Directory -Path $OutputDirectory -Force
$stdout = Join-Path $OutputDirectory 'uia-stdout.log'
$stderr = Join-Path $OutputDirectory 'uia-stderr.log'
$launch = @{
    FilePath = (Resolve-Path -LiteralPath $Fixture).Path
    WindowStyle = 'Hidden'
    RedirectStandardOutput = $stdout
    RedirectStandardError = $stderr
    PassThru = $true
}
if ($SystemPalette) {
    $launch.ArgumentList = @('--palette-accessibility', $SystemPalette)
}
$process = Start-Process @launch
$automation = [System.Windows.Automation.AutomationElement]
$scope = [System.Windows.Automation.TreeScope]::Descendants

function Find-ByName($window, [string]$name) {
    $condition = [System.Windows.Automation.PropertyCondition]::new($automation::NameProperty, $name)
    $window.FindAll($scope, $condition)
}

try {
    $window = $null
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        $process.Refresh()
        if ($process.HasExited) { throw "The fixture exited with code $($process.ExitCode)." }
        if ($process.MainWindowHandle -ne 0) {
            $window = $automation::FromHandle($process.MainWindowHandle)
            if (@(Find-ByName $window 'View').Count -gt 0) { break }
        }
        Start-Sleep -Milliseconds 100
    }
    if (!$window) { throw 'The actions window did not reach UI Automation.' }

    $rows = foreach ($name in @('Tools', 'View', 'Few', 'Off', 'Route', 'Dismiss', 'Pin')) {
        foreach ($element in @(Find-ByName $window $name)) {
            $invoke = $null
            $toggle = $null
            [PSCustomObject]@{
                Name = $name
                Role = $element.Current.ControlType.ProgrammaticName
                Enabled = $element.Current.IsEnabled
                Invoke = $element.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$invoke)
                Toggle = $element.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$toggle)
            }
        }
    }
    $rows | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $OutputDirectory 'uia.json') -Encoding utf8
    $names = @($rows.Name)
    if (@($names | Where-Object { $_ -eq 'Tools' }).Count -ne 1 -or
        @($names | Where-Object { $_ -eq 'View' }).Count -ne 1 -or
        @($names | Where-Object { $_ -eq 'Dismiss' }).Count -ne 4 -or
        @($names | Where-Object { $_ -eq 'Route' }).Count -ne 3) {
        throw 'Unexpected duplicate or missing action accessibility nodes.'
    }
    if (@($rows | Where-Object { $_.Name -eq 'Pin' -and $_.Toggle }).Count -ne 2 -or
        @($rows | Where-Object { $_.Name -eq 'Few' -and $_.Role -eq 'ControlType.RadioButton' }).Count -ne 1 -or
        @($rows | Where-Object { $_.Name -eq 'Off' -and $_.Role -eq 'ControlType.RadioButton' -and !$_.Enabled }).Count -ne 1 -or
        @($rows | Where-Object { $_.Name -eq 'Route' -and !$_.Enabled }).Count -ne 1) {
        throw 'Unexpected toggle, radio, or disabled link state.'
    }
    $route = @(Find-ByName $window 'Route') | Where-Object { $_.Current.IsEnabled } |
        Sort-Object { $_.Current.BoundingRectangle.X } | Select-Object -First 1
    if ($route.Current.ControlType -ne [System.Windows.Automation.ControlType]::Button) {
        throw 'Unexpected native role for the link fallback.'
    }
    $pattern = $route.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
    $pattern.Invoke()
    for ($attempt = 0; $attempt -lt 40; $attempt++) {
        if (Select-String -LiteralPath $stdout -SimpleMatch 'route:/route:_self:' -Quiet) {
            Write-Output 'Windows UI Automation routed the named link via InvokePattern.'
            exit 0
        }
        Start-Sleep -Milliseconds 100
    }
    throw 'The accessibility invoke did not reach the route callback.'
} finally {
    if (!$process.HasExited) {
        $null = $process.CloseMainWindow()
        if (!$process.WaitForExit(3000)) { Stop-Process -Id $process.Id }
    }
    $process.Dispose()
}
