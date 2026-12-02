param(
    [Parameter(Mandatory = $true)] [string] $Executable
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes

function Find-Named($Root, [string] $Name) {
    $condition = [Windows.Automation.PropertyCondition]::new(
        [Windows.Automation.AutomationElement]::NameProperty, $Name)
    $matches = $Root.FindAll([Windows.Automation.TreeScope]::Descendants, $condition)
    if ($matches.Count -ne 1) {
        throw "Expected exactly one UI Automation element named '$Name', got $($matches.Count)"
    }
    $matches.Item(0)
}

function Read-Node($Element) {
    [ordered]@{
        type = $Element.Current.ControlType.ProgrammaticName
        enabled = $Element.Current.IsEnabled
        help = $Element.Current.HelpText
        patterns = @($Element.GetSupportedPatterns() | ForEach-Object { $_.ProgrammaticName })
    }
}

$start = [Diagnostics.ProcessStartInfo]::new((Resolve-Path -LiteralPath $Executable).Path)
$start.UseShellExecute = $false
$start.CreateNoWindow = $true
$process = [Diagnostics.Process]::Start($start)
try {
    $deadline = [DateTime]::UtcNow.AddSeconds(10)
    do {
        if ($process.HasExited) { throw "The selection example exited before UI Automation attached" }
        $process.Refresh()
        if ($process.MainWindowHandle -ne [IntPtr]::Zero -and $process.MainWindowTitle -eq 'Chrovelleaf selection') { break }
        Start-Sleep -Milliseconds 50
    } while ([DateTime]::UtcNow -lt $deadline)
    if ($process.MainWindowHandle -eq [IntPtr]::Zero -or $process.MainWindowTitle -ne 'Chrovelleaf selection') {
        throw "Selection window was not published. Found '$($process.MainWindowTitle)'"
    }

    $root = [Windows.Automation.AutomationElement]::FromHandle($process.MainWindowHandle)
    $target = [Windows.Automation.PropertyCondition]::new(
        [Windows.Automation.AutomationElement]::NameProperty, 'Use preferences on every device')
    $deadline = [DateTime]::UtcNow.AddSeconds(8)
    do {
        $item = $root.FindFirst([Windows.Automation.TreeScope]::Descendants, $target)
        if ($item) { break }
        Start-Sleep -Milliseconds 100
    } while ([DateTime]::UtcNow -lt $deadline)
    if (!$item) {
        $visibleNodes = $root.FindAll([Windows.Automation.TreeScope]::Descendants,
            [Windows.Automation.Condition]::TrueCondition)
        $names = @($visibleNodes | ForEach-Object {
            "$($_.Current.ControlType.ProgrammaticName) '$($_.Current.Name)'"
        })
        throw "UI Automation did not expose the named checkbox in '$($root.Current.Name)'. Descendants: $($names -join ', ')"
    }
    $checkbox = Find-Named $root 'Use preferences on every device'
    $switch = Find-Named $root 'Do not disturb'
    $channels = Find-Named $root 'Channels'
    $frequency = Find-Named $root 'Frequency'
    $disabledCheckbox = Find-Named $channels 'SMS'
    $radio = Find-Named $frequency 'Daily digest'
    $disabledRadio = Find-Named $frequency 'Weekly'
    $report = [ordered]@{
        checkbox = Read-Node $checkbox
        switch = Read-Node $switch
        checkboxGroup = Read-Node $channels
        radio = Read-Node $radio
        radioGroup = Read-Node $frequency
        disabledCheckbox = Read-Node $disabledCheckbox
        disabledRadio = Read-Node $disabledRadio
    }
    if ($report.disabledCheckbox.enabled -or $report.disabledRadio.enabled) { throw 'Disabled state was not exposed' }

    $toggleId = [Windows.Automation.TogglePattern]::Pattern
    $checkboxToggle = $checkbox.GetCurrentPattern($toggleId)
    $switchToggle = $switch.GetCurrentPattern($toggleId)
    $report.checkboxInitial = "$($checkboxToggle.Current.ToggleState)"
    $report.switchInitial = "$($switchToggle.Current.ToggleState)"
    if ($report.checkboxInitial -ne 'Off' -or $report.switchInitial -ne 'Off') { throw 'Wrong initial Boolean state' }
    $checkboxToggle.Toggle()
    $switchToggle.Toggle()
    $deadline = [DateTime]::UtcNow.AddSeconds(5)
    do {
        $report.checkboxToggled = "$($checkboxToggle.Current.ToggleState)"
        $report.switchToggled = "$($switchToggle.Current.ToggleState)"
        if ($report.checkboxToggled -eq 'On' -and $report.switchToggled -eq 'On') { break }
        Start-Sleep -Milliseconds 20
    } while ([DateTime]::UtcNow -lt $deadline)
    if ($report.checkboxToggled -ne 'On' -or $report.switchToggled -ne 'On') { throw 'Toggle action did not commit' }
    $report | ConvertTo-Json -Depth 4
} finally {
    if (!$process.HasExited) {
        $null = $process.CloseMainWindow()
        if (!$process.WaitForExit(2000)) { $process.Kill() }
    }
    $process.Dispose()
}
