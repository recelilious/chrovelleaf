param([Parameter(Mandatory)][string] $FixturePath)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$env:SLINT_BACKEND = 'winit-software'
$fixture = Resolve-Path -LiteralPath $FixturePath
$automation = [System.Windows.Automation.AutomationElement]
$descendants = [System.Windows.Automation.TreeScope]::Descendants
$nameref = $automation::NameProperty

function Find-ByName($root, [string] $name) {
    $condition = [System.Windows.Automation.PropertyCondition]::new($nameref, $name)
    $root.FindFirst($descendants, $condition)
}

function Wait-For($getItem) {
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        $item = & $getItem
        if ($item) { return $item }
        Start-Sleep -Milliseconds 100
    }
    throw 'Timed out waiting for the Windows UI Automation element'
}

foreach ($state in @('enabled', 'pending', 'disabled')) {
    $app = Start-Process -FilePath $fixture.Path -ArgumentList @('--interactive', "--$state") -WindowStyle Hidden -PassThru
    try {
        $handle = Wait-For {
            $app.Refresh()
            if ($app.HasExited) { throw "The Slint fixture exited with code $($app.ExitCode)" }
            if ($app.MainWindowHandle -ne 0) { $app.MainWindowHandle }
        }
        $window = $automation::FromHandle($handle)
        $button = Wait-For { Find-ByName $window 'Reference button' }
        if ($button.Current.ControlType -ne [System.Windows.Automation.ControlType]::Button) {
            throw "Expected the UI Automation Button control type in $state"
        }
        $shouldEnable = $state -eq 'enabled'
        if ($button.Current.IsEnabled -ne $shouldEnable) {
            throw "Unexpected IsEnabled in $state"
        }
        $pattern = $null
        $providesInvoke = $button.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$pattern)
        if ($shouldEnable) {
            if (!$providesInvoke) { throw 'The enabled button has no InvokePattern' }
            $pattern.Invoke()
            $null = Wait-For { Find-ByName $window 'Activations: 1' }
        } else {
            if ($providesInvoke) {
                try {
                    $pattern.Invoke()
                } catch [System.Windows.Automation.ElementNotEnabledException] {
                    # UI Automation can reject the request before Slint receives it.
                }
            }
            $null = Wait-For { Find-ByName $window 'Activations: 0' }
        }
        Write-Output "$state button: IsEnabled=$shouldEnable InvokePattern=$providesInvoke"
    } finally {
        if (!$app.HasExited) {
            $null = $app.CloseMainWindow()
            if (!$app.WaitForExit(3000)) { Stop-Process -Id $app.Id }
        }
        $app.Dispose()
    }
}
