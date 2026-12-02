[CmdletBinding()]
param([Parameter(Mandatory)][string]$Executable)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
# Read the newer native property through UIAutomationCore. The managed schema omits LiveSetting.
$automation = [System.Windows.Automation.AutomationElement]
$handleField = $automation.GetField('_hnode', [Reflection.BindingFlags]'Instance, NonPublic')
$native = $automation.Assembly.GetType('MS.Internal.Automation.UiaCoreApi')
$getProperty = $native.GetMethod('UiaGetPropertyValue', [Reflection.BindingFlags]'Static, Public, NonPublic')
$env:SLINT_BACKEND = 'winit-software'

function Read-NotificationTree([string]$Mode) {
    $fixture = Start-Process -FilePath $Executable -WindowStyle Hidden -PassThru -ArgumentList @('--accessibility', $Mode)
    $deadline = [DateTime]::UtcNow.AddSeconds(10)
    try {
        do {
            $fixture.Refresh()
            if ($fixture.HasExited) { throw "Notification fixture exited with code $($fixture.ExitCode)." }
            if ($fixture.MainWindowHandle -ne 0) {
                $root = [System.Windows.Automation.AutomationElement]::FromHandle($fixture.MainWindowHandle)
                $tree = @($root.FindAll(
                    [System.Windows.Automation.TreeScope]::Descendants,
                    [System.Windows.Automation.Condition]::TrueCondition
                ) | ForEach-Object {
                    $params = [object[]]@($handleField.GetValue($_), 30135, $null)
                    [void]$getProperty.Invoke($null, $params)
                    $live = if ($params[2] -is [int]) { $params[2] } else { 0 }
                    [PSCustomObject]@{
                        name = $_.Current.Name
                        role = $_.Current.ControlType.ProgrammaticName
                        live = [int]$live
                    }
                })
                if ($tree.name -ccontains 'Undo') { return $tree }
            }
            Start-Sleep -Milliseconds 100
        } while ([DateTime]::UtcNow -lt $deadline)
        throw 'Notification actions did not appear in the Windows UI Automation tree.'
    } finally {
        if (!$fixture.HasExited) { $fixture.Kill(); $fixture.WaitForExit() }
        $fixture.Dispose()
    }
}

$result = @{}
foreach ($mode in 'assertive', 'polite') {
    $tree = @(Read-NotificationTree $mode)
    $expected = if ($mode -eq 'assertive') { 2 } else { 1 }
    $message = @($tree | Where-Object { $_.name -ceq 'Document archived' })
    $announcement = @($message | Where-Object { $_.role -ceq 'ControlType.Text' })
    if ($announcement.Count -ne 1 -or $announcement[0].live -ne $expected) {
        throw "Unexpected toast liveness in $mode mode: $($announcement | ConvertTo-Json -Compress)."
    }
    if (!($message.role -ccontains 'ControlType.Group')) { throw 'Missing named toast group.' }
    $alert = @($tree | Where-Object { $_.name -ceq 'Changes saved. Your document is ready.' })
    if (!$alert.Count -or @($alert | Where-Object { $_.role -cne 'ControlType.Group' -or $_.live -ne 2 }).Count) {
        throw 'Missing assertive InlineAlert group.'
    }
    foreach ($name in 'Undo', 'Close') {
        $controls = @($tree | Where-Object { $_.name -ceq $name -and $_.role -ceq 'ControlType.Button' })
        if ($controls.Count -ne 1) { throw "Expected one named button for '$name'." }
    }
    $result[$mode] = @($message) + @($alert | Select-Object -First 1) +
        @($tree | Where-Object { $_.name -in '1 notification', 'Undo', 'Close' })
}
$result | ConvertTo-Json -Depth 5
