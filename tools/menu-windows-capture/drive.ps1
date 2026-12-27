# SPDX-License-Identifier: Apache-2.0
#requires -Version 7
param(
    [Parameter(Mandatory)][string]$OutputDirectory,
    [Parameter(Mandatory)][string]$Fixture,
    [ValidateRange(1, 5)][int]$Repeats = 2,
    [switch]$BridgeCaptureLoss,
    [switch]$CrossProcess
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '../fixture-window.ps1')
Add-Type -Path @((Join-Path $PSScriptRoot '../link-windows-pointer/input.cs'), (Join-Path $PSScriptRoot 'window.cs'))
$env:SLINT_BACKEND = 'winit-software'
$env:SLINT_SCALE_FACTOR = '1'
$plan = Get-Content (Join-Path $PSScriptRoot '../../examples/menus-consumer/src/menu-windows-capture-cases.json') -Raw | ConvertFrom-Json
$trace = Join-Path $OutputDirectory 'winit.jsonl'
$records = Join-Path $OutputDirectory 'cases.jsonl'
$restoration = Join-Path $OutputDirectory 'restoration.json'
$left = [Chrovelleaf.LinkPointerInput]::LeftDown
$release = [Chrovelleaf.LinkPointerInput]::LeftUp
$tracked = @(1, 2, 4, 5, 6, 16, 17, 18, 37, 38, 39, 40, 91, 92)
$next = 0
$heldButton = $false
$heldKey = 0
$menu = $peer = $priorForeground = [IntPtr]::Zero
$priorCursor = [Chrovelleaf.FixtureWindow+Point]::new()
$cleanup = [Collections.Generic.List[string]]::new()
$app = $failure = $null

$peerApp = $null
$menuThread = $peerThread = 0
$peerDirectory = Join-Path $OutputDirectory 'peer'
$peerTrace = Join-Path $peerDirectory 'winit.jsonl'
if ($CrossProcess) { . (Join-Path $PSScriptRoot 'cross-process.ps1') }
function Read-Events {
    if (Test-Path -LiteralPath $trace) {
        foreach ($line in Get-Content -LiteralPath $trace) {
            try { $line | ConvertFrom-Json -Depth 12 } catch {
                # The observer may be completing the last line.
            }
        }
    }
}

function Wait-For([string]$Label, [scriptblock]$Observe, [int]$Seconds = 4) {
    $until = [DateTime]::UtcNow.AddSeconds($Seconds)
    do {
        if ($app.HasExited) { throw "The fixture exited during $Label with code $($app.ExitCode)." }
        if ($peerApp -and $peerApp.HasExited) { throw "The peer exited during $Label with code $($peerApp.ExitCode)." }
        $value = & $Observe
        if ($null -ne $value -and $value -ne $false) { return $value }
        Start-Sleep -Milliseconds 12
    } while ([DateTime]::UtcNow -lt $until)
    throw "Timed out waiting for $Label."
}

function Request([string]$Operation, [long]$Window = 0, [string]$Directory = $OutputDirectory) {
    $script:next++
    $pending = Join-Path $Directory 'request.pending'
    $request = Join-Path $Directory 'request.json'
    $reply = Join-Path $Directory 'reply.json'
    ConvertTo-Json -InputObject @{id=$next; operation=$Operation; window=$Window} -Compress | Set-Content -LiteralPath $pending -Encoding utf8NoBOM
    Move-Item -LiteralPath $pending -Destination $request
    $null = Wait-For "reply to $Operation" { Test-Path -LiteralPath $reply }
    $answer = Get-Content -LiteralPath $reply -Raw | ConvertFrom-Json -Depth 12
    Remove-Item -LiteralPath $reply
    if ($answer.id -ne $next) { throw 'The fixture returned a stale reply.' }
    $answer
}

function Assert-Foreground {
    if ([Chrovelleaf.FixtureWindow]::GetForegroundWindow() -ne $menu) {
        throw 'The main fixture window lost foreground ownership before input.'
    }
}

function Use-Key([uint16]$Key) {
    Assert-Foreground
    $script:heldKey = $Key
    [Chrovelleaf.LinkPointerInput]::QueueKey($Key, $false)
    [Chrovelleaf.LinkPointerInput]::QueueKey($Key, $true)
    $script:heldKey = 0
}

function Screen-Point([IntPtr]$Window, [object[]]$Point) {
    [Chrovelleaf.LinkPointerInput]::CheckedScreenPoint(
        $Window, [int][Math]::Round($Point[0]), [int][Math]::Round($Point[1]))
}

function Move-To([Chrovelleaf.LinkPointerInput+Point]$Point, [IntPtr]$ExpectedWindow, [object[]]$Local = @()) {
    if ($CrossProcess) {
        if ([Chrovelleaf.FixtureWindow]::GetForegroundWindow() -notin @($menu, $peer)) {
            throw 'An unowned window gained foreground during the crossing.'
        }
    } else { Assert-Foreground }
    [Chrovelleaf.LinkPointerInput]::QueueMove($Point)
    $null = Wait-For 'cursor and window hit' {
        $cursor = [Chrovelleaf.FixtureWindow+Point]::new()
        [Chrovelleaf.FixtureWindow]::GetCursorPos([ref]$cursor) -and $cursor.X -eq $Point.X -and
            $cursor.Y -eq $Point.Y -and
            [Chrovelleaf.FixtureWindow]::RootWindowAtCursor() -eq $ExpectedWindow
    }
    if ($Local.Count -eq 2) {
        $client = @([Math]::Round($Local[0]), [Math]::Round($Local[1]))
        $null = Wait-For "winit move to $client" {
            $last = Read-Events | Where-Object { $_.type -eq 'move' -and $_.window -eq 'menu' } | Select-Object -Last 1
            $last -and ($last.point -join ',') -eq ($client -join ',')
        }
    }
}

function Wait-Settled([string]$Name) {
    $deadline = [DateTime]::UtcNow.AddSeconds(4)
    $previous = $null
    do {
        $sample = Request 'sample'
        if ($sample.open -or !$sample.painted) {
            $state = @($sample.open, $sample.focus, ($sample.levels -join ',')) -join ':'
            if ($state -eq $previous) { return $sample }
            $previous = $state
        }
        Start-Sleep -Milliseconds 25
    } while ([DateTime]::UtcNow -lt $deadline)
    throw "The state did not settle after $Name."
}

function Move-Menu([object[]]$Point) {
    Move-To (Screen-Point $menu $Point) $menu $Point
}

function Wait-MenuFocus([string]$Focus) {
    Wait-For "menu focus on $Focus" { $state = Request 'sample'; if ($state.focus -eq $Focus) { $state } }
}

function Prepare-Stack {
    $null = Request 'reset'
    $null = Wait-For 'prior menu paint disappears' { !(Request 'sample').painted }
    Move-Menu @(317, 25)
    $null = Request 'focus-trigger'
    Use-Key 40
    $null = Wait-MenuFocus 'Alpha'
    Use-Key 40
    $null = Wait-MenuFocus 'Branch'
    Use-Key 39
    $null = Wait-MenuFocus 'Child first'
    Use-Key 40
    $null = Wait-MenuFocus 'Inner'
    Use-Key 39
    $null = Wait-MenuFocus 'Grand first'
    Wait-For 'three fully painted menus' {
        $state = Request 'sample'
        if (($state.levels -join ',') -eq 'True,True,True' -and ($state.paint -join ',') -eq '1,1,1') { $state }
    }
}

function Invoke-CaptureCase([string]$Name, [int]$Trial) {
    $ready = Prepare-Stack
    $fromRow = $Name -in @('reverse-outside', 'row-peer')
    $start = if ($fromRow) { $ready.targets.leaf } else { $ready.targets.shield }
    Move-Menu $start
    $offset = @(Read-Events).Count
    $script:heldButton = $true
    [Chrovelleaf.LinkPointerInput]::QueueButton($left)
    $null = Wait-For 'winit receives the primary press and captures' {
        $events = @(Read-Events | Select-Object -Skip $offset)
        $events | Where-Object { $_.type -eq 'after-down' -and $_.window -eq 'menu' -and $_.state.capture -eq 'menu' } | Select-Object -First 1
    }

    if ($fromRow) {
        Move-Menu $ready.targets.inner
        Move-Menu $ready.targets.branch
    } else {
        Move-Menu $ready.targets.branch
        Move-Menu $ready.targets.inner
    }
    if ($Name -in @('branch','ancestor','outside','shield-peer','shield-desktop','transfer-peer','lost-return')) {
        Move-Menu $ready.targets.first
    }

    $hit = $menu
    $destination = switch ($Name) {
        leaf { $ready.targets.leaf }
        ancestor { $ready.targets.ancestor }
        disabled { $ready.targets.disabled }
        branch { $ready.targets.inner }
        padding { @($ready.targets.leaf[0], ($ready.bounds[2][1] + 3)) }
        'lost-return' { $ready.targets.leaf }
        default { $ready.targets.shield }
    }
    if ($Name -in @('shield-peer','row-peer','transfer-peer')) {
        $hit = $peer
        $screen = Screen-Point $peer @(75, 60)
    } elseif ($Name -eq 'shield-desktop') {
        $rect = [Chrovelleaf.MenuCaptureWindow+Rect]::new()
        if (![Chrovelleaf.MenuCaptureWindow]::GetWindowRect($menu, [ref]$rect)) { throw 'Could not locate the outside gap.' }
        $screen = [Chrovelleaf.LinkPointerInput+Point]@{X=($rect.Right + 14); Y=($rect.Top + 100)}
        $hit = [Chrovelleaf.MenuCaptureWindow]::RootAt($screen)
        if ($hit -in @($menu, $peer)) { throw 'The proposed desktop release hits a fixture window.' }
    } else {
        $screen = Screen-Point $menu $destination
    }

    $interruption = switch ($Name) {
        'transfer-peer' { Request 'transfer-capture' }
        'lost-return' { Request 'release-capture' }
    }
    if ($Name -eq 'transfer-peer' -and $interruption.capture -ne 'peer') { throw 'The peer did not take capture.' }
    if ($Name -eq 'lost-return' -and $interruption.capture -ne 'none') { throw 'The host did not release capture.' }
    if ($hit -eq $menu) { Move-To $screen $hit $destination } else { Move-To $screen $hit }
    $before = Request 'sample'
    $expectedCapture = switch ($Name) { 'transfer-peer' { 'peer' } 'lost-return' { 'none' } default { 'menu' } }
    if ($before.capture -ne $expectedCapture -or [Chrovelleaf.LinkPointerInput]::GetAsyncKeyState(1) -ge 0) {
        throw "The OS input state changed before the release in $Name."
    }
    [Chrovelleaf.LinkPointerInput]::QueueButton($release)
    $script:heldButton = $false
    $up = Wait-For "$Name release dispatch" {
        Read-Events | Select-Object -Skip $offset | Where-Object type -eq 'after-up' | Select-Object -First 1
    }
    # A painted exit may still own focus after logical closure. Wait for the
    # logical endpoint and the renderer rather than sampling only button-up.
    $settled = Wait-Settled $Name
    $eventTypes = @('down','up','after-down','after-up','focus','leave','move','capture-changed')
    @{ name=$Name; trial=$Trial; ready=$ready; start=$start; screen=@($screen.X,$screen.Y);
        geometricReceiver=$(if($hit -eq $menu){'menu'}elseif($hit -eq $peer){'peer'}else{'outside'});
        before=$before; up=$up; settled=$settled; interruption=$interruption;
        input=@(Read-Events | Select-Object -Skip $offset | Where-Object { $_.type -in $eventTypes }) } |
        ConvertTo-Json -Compress -Depth 14 | Add-Content -LiteralPath $records -Encoding utf8NoBOM
}

$dpi = [Chrovelleaf.LinkPointerInput]::SetThreadDpiAwarenessContext([IntPtr](-4))
$priorForeground = [Chrovelleaf.FixtureWindow]::GetForegroundWindow()
$haveCursor = [Chrovelleaf.FixtureWindow]::GetCursorPos([ref]$priorCursor)
try {
    if ($dpi -eq 0 -or !$haveCursor -or !$priorForeground) { throw 'Could not snapshot the desktop.' }
    foreach ($key in $tracked) {
        if ([Chrovelleaf.LinkPointerInput]::GetAsyncKeyState($key) -lt 0) { throw 'Release held mouse buttons and keys before this test.' }
    }
    if ($CrossProcess) {
        $null = New-Item -ItemType Directory -Path $peerDirectory
        $peerStart = [Diagnostics.ProcessStartInfo]::new($Fixture)
        $peerStart.UseShellExecute = $false
        $peerStart.CreateNoWindow = $true
        $peerStart.ArgumentList.Add($peerDirectory)
        $peerStart.ArgumentList.Add('--windows-capture-peer')
        $peerApp = [Diagnostics.Process]::Start($peerStart)
    }
    $start = [Diagnostics.ProcessStartInfo]::new($Fixture)
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.ArgumentList.Add($OutputDirectory)
    $start.ArgumentList.Add('--windows-held-capture')
    if ($CrossProcess) { $start.ArgumentList.Add('--cross-process') }
    if ($BridgeCaptureLoss) { $start.ArgumentList.Add('--bridge-capture-loss') }
    $app = [Diagnostics.Process]::Start($start)
    $startup = Join-Path $OutputDirectory 'ready.json'
    $handles = Wait-For 'fixture window handles' {
        if (Test-Path -LiteralPath $startup) {
            try { Get-Content -LiteralPath $startup -Raw | ConvertFrom-Json } catch {}
        }
    } 15
    $menu = [IntPtr]$handles.menu
    $peer = if ($CrossProcess) {
        $other = Wait-For 'the separate peer creates its window' {
            $path = Join-Path $peerDirectory 'ready.json'
            if (Test-Path -LiteralPath $path) { try { Get-Content $path -Raw | ConvertFrom-Json } catch {} }
        }
        if ($other.scale -ne 1 -or $other.pid -ne $peerApp.Id) { throw 'Invalid peer identity or scale.' }
        [IntPtr]$other.peer
    } else { [IntPtr]$handles.peer }
    [uint32]$menuOwner = 0
    [uint32]$peerOwner = 0
    $menuThread = [Chrovelleaf.LinkPointerInput]::GetWindowThreadProcessId($menu, [ref]$menuOwner)
    $peerThread = [Chrovelleaf.LinkPointerInput]::GetWindowThreadProcessId($peer, [ref]$peerOwner)
    $expectedPeerId = if ($CrossProcess) { $peerApp.Id } else { $app.Id }
    if (!$menuThread -or !$peerThread -or $menuOwner -ne $app.Id -or $peerOwner -ne $expectedPeerId) {
        throw 'Window ownership does not match the launched fixture.'
    }
    if ($CrossProcess) {
        if ($menuOwner -eq $peerOwner -or $menuThread -eq $peerThread) { throw 'The peer must have a separate process and GUI thread.' }
        $null = Request 'register-peer' ($peer.ToInt64())
        @{ menuPid=$menuOwner; menuThread=$menuThread; peerPid=$peerOwner; peerThread=$peerThread } |
            ConvertTo-Json | Set-Content -LiteralPath (Join-Path $OutputDirectory 'identity.json') -Encoding utf8NoBOM
    }
    $rect = [Chrovelleaf.LinkPointerInput+Rect]::new()
    if ($menu -eq $peer -or $handles.scale -ne 1 -or $handles.captureLossBridge -ne $BridgeCaptureLoss.IsPresent -or
        ![Chrovelleaf.LinkPointerInput]::GetClientRect($menu, [ref]$rect) -or $rect.Right -ne 640 -or $rect.Bottom -ne 420 -or
        ![Chrovelleaf.MenuCaptureWindow]::PlaceNeighbors($menu, $peer)) { throw 'Could not place the two scale-1 fixture windows.' }
    if ([Chrovelleaf.FixtureWindow]::GetForegroundWindow() -ne $menu) {
        $point = Screen-Point $menu @(317,25)
        if (![Chrovelleaf.FixtureWindow]::ActivateHitPoint($menu, $point.X, $point.Y)) { throw 'Could not foreground the fixture.' }
    }
    $lifecycle = @{}
    if ($BridgeCaptureLoss) {
        $lifecycle.registration = (Request 'test-reinstall').lifecycle
        if (!$lifecycle.registration.duplicateRejected -or (!$CrossProcess -and !$lifecycle.registration.reinstalled)) {
            throw 'Expected duplicate rejection and successful installation after drop.'
        }
    }
    if ($CrossProcess) {
        $crossPlan = Get-Content (Join-Path $PSScriptRoot '../../examples/menus-consumer/src/menu-cross-process-cases.json') -Raw | ConvertFrom-Json
        for ($trial=1; $trial -le $Repeats; $trial++) {
            foreach ($case in $crossPlan) { Invoke-CrossProcessCase $case $trial }
        }
    } else {
        for ($trial=1; $trial -le $Repeats; $trial++) {
            foreach ($case in @($plan.browser) + @($plan.native)) { Invoke-CaptureCase $case $trial }
        }
    }
    if ($BridgeCaptureLoss -and !$CrossProcess) {
        $lifecycle.destruction = (Request 'test-reentrant-destruction').lifecycle
        if (!$lifecycle.destruction.destroyedDuringDispatch) { throw 'The peer was not destroyed from the downstream subclass.' }
        $lifecycle | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $OutputDirectory 'lifecycle.json') -Encoding utf8NoBOM
    }
} catch {
    $failure = $_
} finally {
    if ($heldButton) { try { [Chrovelleaf.LinkPointerInput]::QueueButton($release) } catch { $cleanup.Add($_.Exception.Message) } }
    if ($heldKey) { try { [Chrovelleaf.LinkPointerInput]::QueueKey($heldKey, $true) } catch { $cleanup.Add($_.Exception.Message) } }
    if ($peerApp -and !$peerApp.HasExited -and [Chrovelleaf.FixtureWindow]::GetForegroundWindow() -eq $peer) {
        try { $null = Request 'restore-foreground' ($priorForeground.ToInt64()) $peerDirectory }
        catch { $cleanup.Add($_.Exception.Message) }
    }
    if ($app -and !$app.HasExited) {
        try {
            if ($menu -ne [IntPtr]::Zero -and $priorForeground -ne [IntPtr]::Zero -and
                [Chrovelleaf.FixtureWindow]::GetForegroundWindow() -in @($menu, $peer) -and
                [Chrovelleaf.LinkPointerInput]::IsWindow($priorForeground)) {
                $null = Request 'restore-foreground' $priorForeground.ToInt64()
            }
        } catch { $cleanup.Add($_.Exception.Message) }
        try {
            # Quit has its own acknowledgement race, so only require an orderly process exit.
            $pending = Join-Path $OutputDirectory 'quit.pending'
            '{"id":0,"operation":"quit"}' | Set-Content -LiteralPath $pending -Encoding utf8NoBOM
            Move-Item -LiteralPath $pending -Destination (Join-Path $OutputDirectory 'request.json') -Force
            if (!$app.WaitForExit(2500)) { $app.Kill(); throw 'The observer required forced shutdown.' }
        } catch { $cleanup.Add($_.Exception.Message) }
    }
    if ($peerApp -and !$peerApp.HasExited) {
        try {
            $pending = Join-Path $peerDirectory 'quit.pending'
            '{"id":0,"operation":"quit"}' | Set-Content -LiteralPath $pending -Encoding utf8NoBOM
            Move-Item -LiteralPath $pending -Destination (Join-Path $peerDirectory 'request.json') -Force
            if (!$peerApp.WaitForExit(2500)) { $peerApp.Kill(); throw 'The independent peer required forced shutdown.' }
        } catch { $cleanup.Add($_.Exception.Message) }
    }
    $cursor = [Chrovelleaf.FixtureWindow+Point]::new()
    $cursorRestored = $haveCursor -and [Chrovelleaf.FixtureWindow]::SetCursorPos($priorCursor.X, $priorCursor.Y) -and
        [Chrovelleaf.FixtureWindow]::GetCursorPos([ref]$cursor) -and
        $cursor.X -eq $priorCursor.X -and $cursor.Y -eq $priorCursor.Y
    if ($priorForeground -and [Chrovelleaf.LinkPointerInput]::IsWindow($priorForeground) -and
        [Chrovelleaf.FixtureWindow]::GetForegroundWindow() -ne $priorForeground) {
        [void][Chrovelleaf.FixtureWindow]::SetForegroundWindow($priorForeground)
    }
    $restoreDeadline = [DateTime]::UtcNow.AddSeconds(1)
    while ($priorForeground -and [Chrovelleaf.FixtureWindow]::GetForegroundWindow() -ne $priorForeground -and
        [DateTime]::UtcNow -lt $restoreDeadline) {
        Start-Sleep -Milliseconds 20
    }
    $desktopRestored = $priorForeground -ne 0 -and [Chrovelleaf.FixtureWindow]::GetForegroundWindow() -eq $priorForeground
    $inputsReleased = @($tracked | Where-Object { [Chrovelleaf.LinkPointerInput]::GetAsyncKeyState($_) -lt 0 }).Count -eq 0
    $dpiRestored = $dpi -ne 0 -and [Chrovelleaf.LinkPointerInput]::SetThreadDpiAwarenessContext($dpi) -ne 0
    @{ cursorRestored=$cursorRestored; foregroundRestored=$desktopRestored; inputsReleased=$inputsReleased;
        dpiContextRestored=$dpiRestored; cleanupErrors=@($cleanup.ToArray()); fixtureExit=$(if($app -and $app.HasExited){$app.ExitCode});
        peerExit=$(if($peerApp -and $peerApp.HasExited){$peerApp.ExitCode});
        failure=$(if($failure){$failure.Exception.Message}) } |
        ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $restoration -Encoding utf8NoBOM
}
if ($failure) { throw $failure }
if (!$cursorRestored -or !$desktopRestored -or !$inputsReleased -or !$dpiRestored -or $cleanup.Count -or $app.ExitCode -or ($CrossProcess -and $peerApp.ExitCode)) {
    throw 'Desktop restoration or fixture shutdown failed. See restoration.json.'
}
