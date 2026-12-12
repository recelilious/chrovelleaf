# SPDX-License-Identifier: Apache-2.0
#requires -Version 7
param(
    [Parameter(Mandatory)][string]$OutputDirectory,
    [Parameter(Mandatory)][string]$Fixture,
    [Parameter(Mandatory)][int]$Repeats,
    [switch]$ObserveCursorReposition
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '../fixture-window.ps1')
Add-Type -Path (Join-Path $PSScriptRoot 'input.cs')
$env:SLINT_BACKEND = 'winit-software'
$env:SLINT_SCALE_FACTOR = '1'
$trace = Join-Path $OutputDirectory 'winit.log'
$cases = Join-Path $OutputDirectory 'cases.jsonl'
$blank = @(332, 20)
$buttons = @{
    Left = @([Chrovelleaf.LinkPointerInput]::LeftDown, [Chrovelleaf.LinkPointerInput]::LeftUp)
    Middle = @([Chrovelleaf.LinkPointerInput]::MiddleDown, [Chrovelleaf.LinkPointerInput]::MiddleUp)
    Right = @([Chrovelleaf.LinkPointerInput]::RightDown, [Chrovelleaf.LinkPointerInput]::RightUp)
}
$samples = @(
    @{ id = 'inline-route'; point = @(82, 34); target = ''; enabled = $true }
    @{ id = 'standalone-route'; point = @(82, 74); target = ''; enabled = $true }
    @{ id = 'inline-action'; point = @(82, 114); target = $null; enabled = $true }
    @{ id = 'standalone-action'; point = @(82, 154); target = $null; enabled = $true }
    @{ id = 'disabled-link'; point = @(82, 194); target = ''; enabled = $false }
    @{ id = 'button'; point = @(82, 235); target = '_blank'; enabled = $true }
    @{ id = 'disabled-button'; point = @(258, 235); target = ''; enabled = $false }
    @{ id = 'current-button'; point = @(82, 275); target = '_self'; enabled = $true }
)

function Read-Trace {
    if (Test-Path -LiteralPath $trace) { Get-Content -LiteralPath $trace }
}

function Assert-Foreground {
    if ([Chrovelleaf.FixtureWindow]::GetForegroundWindow() -ne $window) {
        throw 'The fixture lost foreground ownership.'
    }
}

function Wait-Trace([string]$Expected, [int]$Offset = 0, [switch]$LatestCursor) {
    $deadline = [DateTime]::UtcNow.AddSeconds(3)
    do {
        Assert-Foreground
        $lines = @(Read-Trace | Select-Object -Skip $Offset)
        if ($lines -ccontains 'focus|false') { throw 'Winit reported a focus loss during input.' }
        if ($LatestCursor) {
            if (($lines | Where-Object { $_.StartsWith('move|') } | Select-Object -Last 1) -ceq $Expected) { return }
        } elseif ($lines -ccontains $Expected) {
            return
        }
        Start-Sleep -Milliseconds 10
    } while ([DateTime]::UtcNow -lt $deadline)
    throw "Timed out waiting for $Expected after line $Offset."
}

function Wait-Cursor([Chrovelleaf.LinkPointerInput+Point]$ScreenPoint) {
    $observed = [Chrovelleaf.FixtureWindow+Point]::new()
    $deadline = [DateTime]::UtcNow.AddSeconds(2)
    do {
        Assert-Foreground
        if ([Chrovelleaf.FixtureWindow]::GetCursorPos([ref]$observed) -and
            $observed.X -eq $ScreenPoint.X -and $observed.Y -eq $ScreenPoint.Y -and
            [Chrovelleaf.FixtureWindow]::RootWindowAtCursor() -eq $window) { return }
        Start-Sleep -Milliseconds 10
    } while ([DateTime]::UtcNow -lt $deadline)
    throw 'The Windows cursor missed the requested position inside the fixture.'
}

function Move-Queued([int[]]$Point) {
    Assert-Foreground
    $screen = [Chrovelleaf.LinkPointerInput]::CheckedScreenPoint($window, $Point[0], $Point[1])
    [Chrovelleaf.LinkPointerInput]::QueueMove($screen)
    Wait-Cursor $screen
    Wait-Trace "move|$($Point -join '|')" -Offset $firstInputLine -LatestCursor
}

function Set-TestModifier([uint16]$Key, [string]$Flag, [bool]$Release) {
    Assert-Foreground
    $offset = @(Read-Trace).Count
    if (!$Release) { $script:heldKey = $Key }
    [Chrovelleaf.LinkPointerInput]::QueueKey($Key, $Release)
    if ($Release) { $script:heldKey = 0 }
    Wait-Trace "mods|$Flag" -Offset $offset
}

function Assert-CaseTrace([string[]]$Lines, [string]$Button, [string]$Press, [string]$Release, [string[]]$Callbacks) {
    if ($Lines -ccontains 'focus|false') { throw 'Winit reported a focus loss during the case.' }
    $actual = @($Lines | Where-Object { $_ -cmatch '^(mouse\||route\||activate\||released$)' })
    $pressedLine = "mouse|$Button|Pressed|$Press"
    $releasedLine = "mouse|$Button|Released|$Release"
    if ($actual.Count -lt 3 -or $actual[0] -cne $pressedLine -or $actual[1] -cne $releasedLine) {
        throw "Unexpected mouse input expected [$pressedLine; $releasedLine] observed [$($actual -join '; ')]"
    }
    $expected = @($pressedLine, $releasedLine) + @($Callbacks) + @('released')
    if (($actual -join ";") -cne ($expected -join ";")) {
        throw "Unexpected callback sequence expected [$($expected -join '; ')] observed [$($actual -join '; ')]"
    }
}

function Invoke-Case(
    [hashtable]$Sample, [string]$Mode, [int]$Trial = 1, [string]$Button = 'Left',
    [uint16]$Key = 0, [string]$Flag = '', [switch]$ReleaseKeyEarly
) {
    $label = "$($Sample.id)/$Mode/$Trial"
    try {
        Move-Queued $Sample.point
        if ($Key) { Set-TestModifier $Key $Flag $false }
        $offset = @(Read-Trace).Count
        $inside = $Mode -notin 'settled-outside', 'settled-outside-repeat', 'batched-outside', 'cursor-reposition'
        $startPoint = $Sample.point -join '|'
        $endPoint = if ($inside) { $Sample.point } else { $blank }
        $end = $endPoint -join '|'
        $startScreen = [Chrovelleaf.LinkPointerInput]::CheckedScreenPoint($window, $Sample.point[0], $Sample.point[1])
        Wait-Cursor $startScreen
        $down, $up = $buttons[$Button]
        $script:heldButton = $up
        [Chrovelleaf.LinkPointerInput]::QueueButton($down)
        Wait-Trace "mouse|$Button|Pressed|$startPoint" -Offset $offset
        if ($ReleaseKeyEarly) { Set-TestModifier $Key '' $true }

        $screen = [Chrovelleaf.LinkPointerInput]::CheckedScreenPoint($window, $endPoint[0], $endPoint[1])
        Assert-Foreground
        switch ($Mode) {
            'batched-outside' { [Chrovelleaf.LinkPointerInput]::QueueMove($screen, $up) }
            'cursor-reposition' { [Chrovelleaf.LinkPointerInput]::RepositionAndRelease($screen) }
            default {
                if (!$inside) { Move-Queued $endPoint }
                [Chrovelleaf.LinkPointerInput]::QueueButton($up)
            }
        }
        $script:heldButton = 0
        Wait-Cursor $screen
        Wait-Trace 'released' -Offset $offset
        $lines = @(Read-Trace | Select-Object -Skip $offset)
        if ($Key -and !$ReleaseKeyEarly) { Set-TestModifier $Key '' $true }

        $modifier = if ($ReleaseKeyEarly) { '' } else { $Flag }
        $positive = @(
            if ($Sample.enabled -and $Button -eq 'Left') {
                if ($null -ne $Sample.target) { "route|#$($Sample.id)|$($Sample.target)|$modifier" }
                "activate|$($Sample.id)"
            }
        )
        $expected = if ($inside) { $positive }
        if ($Mode -eq 'cursor-reposition') {
            # This diagnostic records whichever position Windows delivered before the release.
            $mouseUp = @($lines | Where-Object { $_ -cmatch '^mouse\|Left\|Released\|-?\d+\|-?\d+$' })
            if ($mouseUp.Count -ne 1) { throw 'Expected one observed mouse release.' }
            $end = $mouseUp[0].Substring('mouse|Left|Released|'.Length)
            $actual = @($lines | Where-Object { $_ -cmatch '^(route|activate)\|' })
            if ($actual.Count -gt 0) { $expected = $positive }
        }
        Assert-CaseTrace $lines $Button $startPoint $end @($expected | Where-Object { $null -ne $_ })
        $record = [ordered]@{
            sample = $Sample.id
            gesture = $Mode
            trial = $Trial
            button = $Button
            press = $startPoint
            observedRelease = $end
            intendedRelease = $endPoint -join '|'
            callbacks = @($lines | Where-Object { $_ -cmatch '^(route|activate)\|' })
            traceOffset = $offset
            traceCount = $lines.Count
        }
        $record | ConvertTo-Json -Compress | Add-Content -LiteralPath $cases -Encoding utf8NoBOM
        return @{ record = $record; lines = $lines }
    } catch {
        throw "$label failed. $_"
    }
}

function Assert-Rejected([string]$ExpectedFailure, [scriptblock]$Check) {
    try { & $Check } catch {
        if ($_.Exception.Message.StartsWith($ExpectedFailure, [StringComparison]::Ordinal)) { return }
        throw
    }
    throw "The negative control did not fail with: $ExpectedFailure"
}

function Close-Fixture {
    if ($app -and !$app.HasExited) {
        if ($window -ne [IntPtr]::Zero) {
            [void][Chrovelleaf.FixtureWindow]::SetFixtureTopmost($window, $false)
        }
        $closed = $app.CloseMainWindow() -and $app.WaitForExit(2500)
        if (!$closed) {
            $app.Kill()
            [void]$app.WaitForExit(2500)
            throw 'The fixture required forced shutdown.'
        }
        if ($app.ExitCode -ne 0) { throw "The fixture exited with code $($app.ExitCode)." }
    }
}

function Restore-Foreground([IntPtr]$Previous) {
    if ($Previous -eq [IntPtr]::Zero -or ![Chrovelleaf.LinkPointerInput]::IsWindow($Previous)) { return $false }
    if ([Chrovelleaf.FixtureWindow]::GetForegroundWindow() -ne $Previous) {
        [void][Chrovelleaf.FixtureWindow]::SetForegroundWindow($Previous)
    }
    $deadline = [DateTime]::UtcNow.AddSeconds(1)
    do {
        if ([Chrovelleaf.FixtureWindow]::GetForegroundWindow() -eq $Previous) { return $true }
        Start-Sleep -Milliseconds 20
    } while ([DateTime]::UtcNow -lt $deadline)
    return $false
}

$heldButton = 0
$heldKey = 0
$app = $null
$window = [IntPtr]::Zero
$firstInputLine = 0
$priorPoint = [Chrovelleaf.FixtureWindow+Point]::new()
$cleanup = [Collections.Generic.List[string]]::new()
$failure = $null
$trackedInputs = @(1, 2, 4, 5, 6, 16, 17, 18, 91, 92)
$result = [ordered]@{ standardCases = 0; repeatedCases = 0; positiveControls = 0; diagnosticCases = 0; negativeControls = @() }
$previousDpi = [Chrovelleaf.LinkPointerInput]::SetThreadDpiAwarenessContext([IntPtr](-4))
if ($previousDpi -eq [IntPtr]::Zero) { throw 'Could not set per-monitor DPI awareness for the harness.' }
$priorForeground = [Chrovelleaf.FixtureWindow]::GetForegroundWindow()
$haveCursor = [Chrovelleaf.FixtureWindow]::GetCursorPos([ref]$priorPoint)

try {
    if (!$haveCursor -or $priorForeground -eq [IntPtr]::Zero) { throw 'Cannot identify the current cursor and foreground window.' }
    foreach ($key in $trackedInputs) {
        if ([Chrovelleaf.LinkPointerInput]::GetAsyncKeyState($key) -lt 0) { throw 'Release any held mouse button or modifier before testing.' }
    }
    $start = [Diagnostics.ProcessStartInfo]::new($Fixture)
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.ArgumentList.Add($trace)
    $app = [Diagnostics.Process]::Start($start)
    $deadline = [DateTime]::UtcNow.AddSeconds(15)
    $rect = [Chrovelleaf.LinkPointerInput+Rect]::new()
    do {
        $app.Refresh()
        if ($app.HasExited) { throw "The fixture exited during startup with code $($app.ExitCode)." }
        $handle = $app.MainWindowHandle
        if ($handle -ne 0 -and @(Read-Trace) -ccontains 'ready|1' -and
            [Chrovelleaf.LinkPointerInput]::GetClientRect($handle, [ref]$rect) -and
            $rect.Right -eq 360 -and $rect.Bottom -eq 300) { break }
        Start-Sleep -Milliseconds 40
    } while ([DateTime]::UtcNow -lt $deadline)
    [uint32]$ownerPid = 0
    if ($handle -eq 0 -or @(Read-Trace) -cnotcontains 'ready|1' -or
        ![Chrovelleaf.LinkPointerInput]::GetWindowThreadProcessId($handle, [ref]$ownerPid) -or $ownerPid -ne $app.Id) {
        throw 'Could not verify a scale-1 fixture window owned by the launched process.'
    }
    $window = $handle
    if ($rect.Right -ne 360 -or $rect.Bottom -ne 300) {
        throw "Expected a 360 x 300 physical-pixel test client. Observed $($rect.Right) x $($rect.Bottom)."
    }

    if (![Chrovelleaf.FixtureWindow]::SetFixtureTopmost($window, $true)) { throw 'Could not raise the fixture.' }
    if ([Chrovelleaf.FixtureWindow]::GetForegroundWindow() -ne $window) {
        $screen = [Chrovelleaf.LinkPointerInput]::CheckedScreenPoint($window, $blank[0], $blank[1])
        $offset = @(Read-Trace).Count
        if (![Chrovelleaf.FixtureWindow]::ActivateHitPoint($window, $screen.X, $screen.Y)) {
            throw 'Could not foreground the fixture using the blank client point.'
        }
        Wait-Trace 'released' -Offset $offset
    }
    Assert-Foreground
    $firstInputLine = @(Read-Trace).Count
    $result.window = @{ pid = $ownerPid; handle = $window.ToInt64(); client = @(360, 300); scale = 1 }

    foreach ($sample in $samples) {
        $null = Invoke-Case $sample 'primary'
        $null = Invoke-Case $sample 'control' -Key 0x11 -Flag 'C'
        $null = Invoke-Case $sample 'shift' -Key 0x10 -Flag 'S'
        $null = Invoke-Case $sample 'control-released' -Key 0x11 -Flag 'C' -ReleaseKeyEarly
        $null = Invoke-Case $sample 'middle' -Button 'Middle'
        $null = Invoke-Case $sample 'secondary' -Button 'Right'
        $null = Invoke-Case $sample 'settled-outside'
        $result.standardCases += 7
    }

    foreach ($sample in $samples | Where-Object { $_.id -in 'inline-route', 'button' }) {
        $positive = Invoke-Case $sample 'inside-control'
        for ($trial = 1; $trial -le $Repeats; $trial++) {
            $batched = Invoke-Case $sample 'batched-outside' -Trial $trial
            $null = Invoke-Case $sample 'settled-outside-repeat' -Trial $trial
            $result.repeatedCases += 2
            if ($ObserveCursorReposition) {
                $null = Invoke-Case $sample 'cursor-reposition' -Trial $trial
                $result.diagnosticCases++
            }
        }
        $null = Invoke-Case $sample 'inside-control' -Trial 2
        $result.positiveControls += 2

        $press = $sample.point -join '|'
        $outside = $blank -join '|'
        Assert-Rejected 'Unexpected mouse input' {
            Assert-CaseTrace $positive.lines 'Left' $press $outside @()
        }
        $bad = @($batched.lines | ForEach-Object {
            if ($_ -ceq 'released') { "route|#$($sample.id)|$($sample.target)|" }
            $_
        })
        Assert-Rejected 'Unexpected callback sequence' {
            Assert-CaseTrace $bad 'Left' $press $outside @()
        }
        $result.negativeControls += @("$($sample.id)/wrong-release-point", "$($sample.id)/spurious-route")
    }
    Assert-Foreground
} catch {
    $failure = $_
} finally {
    if ($heldButton) {
        try { [Chrovelleaf.LinkPointerInput]::QueueButton($heldButton) } catch { $cleanup.Add($_.Exception.Message) }
    }
    if ($heldKey) {
        try { [Chrovelleaf.LinkPointerInput]::QueueKey($heldKey, $true) } catch { $cleanup.Add($_.Exception.Message) }
    }
    try { Close-Fixture } catch { $cleanup.Add($_.Exception.Message) }
    if ($app) { $app.Dispose() }
    $cursor = [Chrovelleaf.FixtureWindow+Point]::new()
    $result.cursorRestored = $haveCursor -and [Chrovelleaf.FixtureWindow]::SetCursorPos($priorPoint.X, $priorPoint.Y) -and
        [Chrovelleaf.FixtureWindow]::GetCursorPos([ref]$cursor) -and $cursor.X -eq $priorPoint.X -and $cursor.Y -eq $priorPoint.Y
    $result.foregroundRestored = Restore-Foreground $priorForeground
    $result.inputsReleased = @($trackedInputs | Where-Object { [Chrovelleaf.LinkPointerInput]::GetAsyncKeyState($_) -lt 0 }).Count -eq 0
    $result.dpiContextRestored = [Chrovelleaf.LinkPointerInput]::SetThreadDpiAwarenessContext($previousDpi) -ne [IntPtr]::Zero
    $result.cleanupErrors = @($cleanup.ToArray())
    $result.failure = if ($failure) { $failure.Exception.Message }
    $result | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $OutputDirectory 'results.json') -Encoding utf8NoBOM
}

if ($failure) { throw $failure }
if ($cleanup.Count -or !$result.cursorRestored -or !$result.foregroundRestored -or !$result.inputsReleased -or !$result.dpiContextRestored) {
    throw 'Desktop restoration failed. See results.json.'
}
"Verified $($result.standardCases) standard, $($result.repeatedCases) repeated and $($result.positiveControls) bracketing cases. Rejected $($result.negativeControls.Count) bad traces."
