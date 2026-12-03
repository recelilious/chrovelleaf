# SPDX-License-Identifier: Apache-2.0
param(
    [Parameter(Mandatory)][string] $Client,
    [Parameter(Mandatory)][ValidateSet('stock','extended')][string] $Mode,
    [Parameter(Mandatory)][string] $Output
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
. (Join-Path $PSScriptRoot '../fixture-window.ps1')
$uia = [System.Windows.Automation.AutomationElement]
$types = [System.Windows.Automation.ControlType]
$scope = [System.Windows.Automation.TreeScope]::Descendants
$editorType = if ($Mode -eq 'extended') { $types::ComboBox } else { $types::Edit }
$cases = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'virtual-cases.json') | ConvertFrom-Json -AsHashtable
$out = (New-Item -ItemType Directory -Path $Output).FullName
$receipt = Join-Path $out 'uia.jsonl'
$fixtureFile = Join-Path $out 'fixture.json'
$inputFile = Join-Path $out 'input'
$start = [Diagnostics.ProcessStartInfo]::new((Resolve-Path -LiteralPath $Client).Path)
$start.UseShellExecute = $false
$start.ArgumentList.Add($out)
$start.ArgumentList.Add('--virtual-provider')
$previous = [Chrovelleaf.FixtureWindow]::GetForegroundWindow()
$app = [Diagnostics.Process]::Start($start)

function Nodes($root, $property, $value) {
    $condition = [System.Windows.Automation.PropertyCondition]::new($property, $value)
    $root.FindAll($scope, $condition) | ForEach-Object { $_ }
}

function Observe($root) {
    $editor = @(Nodes $root $uia::NameProperty 'Async results' | Where-Object { $_.Current.ControlType -eq $editorType })
    if ($editor.Count -ne 1) { return $null }
    $editor = $editor[0]
    $focus = $uia::FocusedElement
    $ownedFocus = $focus.Current.ProcessId -eq $app.Id
    $options = @(Nodes $root $uia::ControlTypeProperty $types::ListItem | ForEach-Object {
        $pattern = $null
        $hasState = $_.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$pattern)
        @{ name = $_.Current.Name; focus = $_.Current.HasKeyboardFocus; enabled = $_.Current.IsEnabled;
            selected = $hasState -and $pattern.Current.IsSelected; offscreen = $_.Current.IsOffscreen }
    })
    @{
        name = if ($ownedFocus) { $focus.Current.Name } else { '' };
        role = if ($ownedFocus) { $focus.Current.ControlType.ProgrammaticName } else { '' };
        ownedFocus = $ownedFocus; editorFocus = $editor.Current.HasKeyboardFocus;
        value = $editor.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).Current.Value;
        options = $options
    }
}

function Matches-Focus($observed, [string] $name, [string] $role) {
    $observed.ownedFocus -and $observed.name -ceq $name -and $observed.role -eq $role
}

try {
    $farFirst = $null
    $handle = [IntPtr]::Zero
    foreach ($case in $cases) {
        $deadline = [DateTime]::UtcNow.AddSeconds(12)
        $app.Refresh()
        if ($case.step -eq 'ready') {
            while ($app.MainWindowHandle -eq [IntPtr]::Zero) {
                if ($app.HasExited -or [DateTime]::UtcNow -gt $deadline) { throw 'Missing native fixture window' }
                Start-Sleep -Milliseconds 80
                $app.Refresh()
            }
            $handle = $app.MainWindowHandle
            $root = $uia::FromHandle($handle)
            if ($root.Current.ProcessId -ne $app.Id) { throw 'The fixture HWND belongs to a different process' }
            if (![Chrovelleaf.FixtureWindow]::SetFixtureTopmost($handle, $true)) { throw 'Could not raise the owned fixture' }
            $bounds = $root.Current.BoundingRectangle
            do {
                [void][Chrovelleaf.FixtureWindow]::SetForegroundWindow($handle)
                if ([Chrovelleaf.FixtureWindow]::GetForegroundWindow() -eq $handle -or
                    [Chrovelleaf.FixtureWindow]::ActivateHitPoint($handle,
                        [int]($bounds.X + $bounds.Width / 2), [int]($bounds.Y + $bounds.Height * 0.75))) { break }
                Start-Sleep -Milliseconds 80
            } while ([DateTime]::UtcNow -lt $deadline)
            if ([Chrovelleaf.FixtureWindow]::GetForegroundWindow() -ne $handle) { throw 'Could not activate the owned fixture' }
            $positiveDeadline = [DateTime]::UtcNow.AddSeconds(12)
            do {
                $positive = @(Nodes ($uia::FromHandle($handle)) $uia::NameProperty 'Async results')
                if (@($positive | Where-Object { $_.Current.ControlType -eq $editorType }).Count -eq 1) { break }
                Start-Sleep -Milliseconds 80
            } while ([DateTime]::UtcNow -lt $positiveDeadline)
            if (@($positive | Where-Object { $_.Current.ControlType -eq $editorType }).Count -ne 1) {
                $roles = $positive | ForEach-Object { $_.Current.ControlType.ProgrammaticName }
                throw "Missing the named editor in the native fixture tree. Observed roles: $roles"
            }
            $deadline = [DateTime]::UtcNow.AddSeconds(12)
        }
        [IO.File]::Delete($fixtureFile)
        [IO.File]::WriteAllText("$inputFile.new", $case.step)
        [IO.File]::Move("$inputFile.new", $inputFile)
        $fixture = $null
        $observed = $null
        $optionFocus = $Mode -eq 'extended' -and $case.option
        $expectedName = if ($optionFocus) { $case.option } else { 'Async results' }
        $expectedRole = if ($optionFocus) { $types::ListItem.ProgrammaticName } else { $editorType.ProgrammaticName }
        do {
            if ($app.HasExited) { throw "Client exited during $($case.step) with $($app.ExitCode)" }
            if ([IO.File]::Exists($fixtureFile)) {
                $fixture = Get-Content -LiteralPath $fixtureFile -Raw | ConvertFrom-Json -AsHashtable
                try { $observed = Observe ($uia::FromHandle($handle)) }
                catch [System.Windows.Automation.ElementNotAvailableException] { $observed = $null }
                if ($observed -and (Matches-Focus $observed $expectedName $expectedRole) -and
                    $observed.value -ceq [string]$case.value) {
                    $names = @($observed.options | ForEach-Object { $_.name })
                    $optionAvailable = !$case.option -or ($case.clipped -and !$optionFocus) -or $names -ccontains $case.option
                    if ($optionAvailable -and $names -cnotcontains $case.absent) { break }
                }
            }
            Start-Sleep -Milliseconds 80
        } while ([DateTime]::UtcNow -lt $deadline)
        @{ step = $case.step; fixture = $fixture; provider = $observed; negativeExpected = $case.wrong } |
            ConvertTo-Json -Depth 10 -Compress | Add-Content -LiteralPath $receipt
        $open = [bool]($case.option -or $case.open)
        if (!$fixture -or ($open -and $fixture.logicalKey -cne $case.key) -or !$fixture.editorInput -or $fixture.open -ne $open -or
            $fixture.selection -cne [string]$case.selection -or $fixture.query -cne [string]$case.value -or
            $fixture.commits.Count -ne [int][bool]$case.selection) { throw "Fixture input mismatch at $($case.step)" }
        if (!$observed -or !(Matches-Focus $observed $expectedName $expectedRole) -or
            $observed.editorFocus -eq [bool]$optionFocus -or $observed.value -cne [string]$case.value) {
            throw "Native focus or editor mismatch at $($case.step). See $receipt."
        }
        $active = @($observed.options | Where-Object { $_.name -ceq $case.option })
        if ($case.option -and (!$case.clipped -or $optionFocus) -and
            ($active.Count -ne 1 -or !$active[0].enabled -or $active[0].selected)) {
            throw "Wrong option identity or selection at $($case.step)"
        }
        if ($case.wrong) {
            if (@($observed.options | Where-Object { $_.name -ceq $case.wrong }).Count -ne 1 -or
                (Matches-Focus $observed $case.wrong $types::ListItem.ProgrammaticName)) {
                throw "Nearby wrong provider negative failed at $($case.step)"
            }
        }
        if ($case.step -eq 'skip-gap') {
            $disabled = @($observed.options | Where-Object { $_.name -ceq 'Result 64' })
            if ($disabled.Count -ne 1 -or $disabled[0].enabled) { throw 'Missing disabled gap option' }
        }
        if ((!$open -and $observed.options.Count) -or ($case.absent -and
            @($observed.options | Where-Object { $_.name -ceq $case.absent }).Count) -or
            @($observed.options | Where-Object selected).Count) { throw "Stale or prematurely selected option at $($case.step)" }
        if ($case.step -eq 'far') { $farFirst = $fixture.layout.firstOption }
        if ($case.clipped -and ($fixture.layout.special -or $fixture.layout.firstOption -ge ($farFirst - 10))) { throw 'Wheel missed the viewport' }
        if ($case.step -eq 'wheel-back' -and !$fixture.layout.special.fullyVisible) { throw 'Wheel did not restore the far option' }
    }
    Write-Output "$Mode UIA passed $($cases.Count) provider observations."
} finally {
    if (!$app.HasExited) {
        if ($handle -ne [IntPtr]::Zero) { [void][Chrovelleaf.FixtureWindow]::SetFixtureTopmost($handle, $false) }
        [void]$app.CloseMainWindow()
        if (!$app.WaitForExit(3000)) { Stop-Process -Id $app.Id }
    }
    $app.Dispose()
    if ($previous -ne [IntPtr]::Zero) { [void][Chrovelleaf.FixtureWindow]::SetForegroundWindow($previous) }
}
