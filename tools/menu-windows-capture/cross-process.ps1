# SPDX-License-Identifier: Apache-2.0
# Loaded by drive.ps1 inside its guarded desktop session.

function Read-PeerEvents {
    if (Test-Path -LiteralPath $peerTrace) {
        foreach ($line in Get-Content -LiteralPath $peerTrace) {
            try { $line | ConvertFrom-Json -Depth 12 } catch {
                # Ignore a line still being written.
            }
        }
    }
}

function Owner([IntPtr]$Handle) {
    if ($Handle -eq $menu) { return 'menu' }
    if ($Handle -eq $peer) { return 'peer' }
    if ($Handle -eq 0) { return 'none' }
    'other'
}

function Thread-State([uint32]$Thread) {
    $state = [Chrovelleaf.MenuCaptureWindow]::ReadThread($Thread)
    @{ capture=(Owner $state.Capture); focus=(Owner $state.Focus); active=(Owner $state.Active) }
}

function Desktop-State {
    @{
        geometric=(Owner ([Chrovelleaf.FixtureWindow]::RootWindowAtCursor()))
        foreground=(Owner ([Chrovelleaf.FixtureWindow]::GetForegroundWindow()))
        leftDown=([Chrovelleaf.LinkPointerInput]::GetAsyncKeyState(1) -lt 0)
        menu=(Thread-State $menuThread)
        peer=(Thread-State $peerThread)
    }
}

function Return-Foreground {
    $owner = [Chrovelleaf.FixtureWindow]::GetForegroundWindow()
    if ($owner -eq $peer) { $null = Request 'restore-foreground' ($menu.ToInt64()) $peerDirectory }
    $null = Wait-For 'menu regains foreground' { [Chrovelleaf.FixtureWindow]::GetForegroundWindow() -eq $menu }
}

function Press-Left {
    $script:heldButton = $true
    [Chrovelleaf.LinkPointerInput]::QueueButton($left)
}

function Release-Left {
    [Chrovelleaf.LinkPointerInput]::QueueButton($release)
    $script:heldButton = $false
}

function Press-MenuPoint([object[]]$Point) {
    Move-Menu $Point
    if ((Desktop-State).geometric -ne 'menu') { throw 'Recovery target lost its owned window.' }
    $offset = @(Read-Events).Count
    Press-Left
    Release-Left
    $after = Wait-For 'independent click reaches the menu' {
        Read-Events | Select-Object -Skip $offset | Where-Object type -eq 'after-up' | Select-Object -First 1
    }
    @{
        after=$after
        input=@(Read-Events | Select-Object -Skip $offset | Where-Object { $_.type -in @('down','up','native-down','native-up','capture-changed') })
    }
}

function Read-CrossRelease([int]$MenuOffset, [int]$PeerOffset) {
    $main = @(Read-Events | Select-Object -Skip $MenuOffset)
    $other = @(Read-PeerEvents | Select-Object -Skip $PeerOffset)
    $mainNative = $main | Where-Object type -eq 'native-up' | Select-Object -First 1
    $peerNative = $other | Where-Object type -eq 'native-up' | Select-Object -First 1
    $mainUp = $main | Where-Object type -eq 'after-up' | Select-Object -First 1
    $peerUp = $other | Where-Object type -eq 'up' | Select-Object -First 1
    if ($mainNative -and $peerNative) { throw 'The same queued release reached both native windows.' }
    @{
        recipient=$(if($mainNative){'menu'}elseif($peerNative){'peer'}else{'none'})
        native=$(if($mainNative){$mainNative}else{$peerNative})
        event=$(if($mainUp){$mainUp}else{$peerUp})
    }
}

function Invoke-CrossProcessCase($Case, [int]$Trial) {
    Return-Foreground
    if ($Case.origin -eq 'trigger') {
        $null = Request 'reset'
        $null = Wait-For 'prior menu paint disappears' { !(Request 'sample').painted }
        $ready = Request 'sample'
        $start = @(84,64)
    } else {
        $ready = Prepare-Stack
        $start = $ready.targets.leaf
    }
    Move-Menu $start
    $startDesktop = Desktop-State
    $menuOffset = @(Read-Events).Count
    $peerOffset = @(Read-PeerEvents).Count
    Press-Left
    $null = Wait-For 'menu starts with native capture' {
        $desktop = Desktop-State
        $desktop.leftDown -and $desktop.menu.capture -eq 'menu'
    }
    if ($Case.origin -eq 'trigger') {
        $null = Wait-For 'trigger opens the root while held' {
            $sample = Request 'sample'
            $sample.open -and ($sample.paint | Select-Object -First 1) -eq 1
        }
    }

    $peerPoint = Screen-Point $peer @(75, 60)
    Move-To $peerPoint $peer
    $crossed = Desktop-State
    if (!$crossed.leftDown -or $crossed.menu.capture -ne 'menu') {
        throw 'The held crossing did not retain initial menu capture.'
    }
    switch ($Case.interruption) {
        'release-capture' {
            $null = Request 'release-capture'
            $null = Wait-For 'the owning GUI thread releases capture' { (Desktop-State).menu.capture -eq 'none' }
        }
        'foreground-peer' {
            $null = Request 'foreground-peer'
            $null = Wait-For 'the separate process gains foreground' { (Desktop-State).foreground -eq 'peer' }
        }
    }
    $interrupted = Desktop-State
    if ($Case.destination -eq 'menu') {
        $current = Request 'sample'
        $target = if ($Case.origin -eq 'trigger') { $current.targets.ancestor } else { $ready.targets.leaf }
        if (!$target) { throw 'The return target was never visible.' }
        if ($interrupted.foreground -eq 'menu') { Move-Menu $target }
        else { Move-To (Screen-Point $menu $target) $menu }
    }
    $before = Desktop-State
    if (!$before.leftDown -or $before.geometric -ne $Case.destination) { throw 'Invalid release location or input state.' }
    Release-Left
    $null = Wait-For 'the system left-button state clears' { [Chrovelleaf.LinkPointerInput]::GetAsyncKeyState(1) -ge 0 }
    # Sample both running queues after the release and through a bounded observation window.
    # Windows can drop a button-up over a background peer after capture was released.
    $null = Request 'sample'
    $null = Request 'sample' 0 $peerDirectory
    Start-Sleep -Milliseconds 220
    $up = Read-CrossRelease $menuOffset $peerOffset
    $settled = Wait-Settled $Case.id
    $released = Desktop-State
    $menuInput = @(Read-Events | Select-Object -Skip $menuOffset |
        Where-Object { $_.type -in @('down','up','native-down','native-up','after-down','after-up','focus','leave','move','capture-changed','cancel-mode') })
    $peerInput = @(Read-PeerEvents | Select-Object -Skip $peerOffset)
    Return-Foreground
    $recoveryStart = Request 'sample'
    $triggerClick = $null
    if (!$recoveryStart.open) {
        $triggerClick = Press-MenuPoint @(84,64)
        $null = Wait-For 'independent trigger click opens the menu' { (Request 'sample').open }
    }
    $choice = Wait-Settled 'recovery target'
    $target = if ($choice.levels[2]) { $choice.targets.leaf } else { $choice.targets.ancestor }
    if (!$target) { throw 'No enabled row for the recovery click.' }
    $choiceClick = Press-MenuPoint $target
    $recovered = Wait-Settled 'recovery action'
    @{
        name=$Case.id; trial=$Trial; start=$start; ready=$ready; startDesktop=$startDesktop; crossed=$crossed
        interrupted=$interrupted; before=$before; released=$released; up=$up; settled=$settled
        menuInput=$menuInput; peerInput=$peerInput
        recovery=@{ start=$recoveryStart; trigger=$triggerClick; choice=$choiceClick; end=$recovered; desktop=(Desktop-State) }
    } | ConvertTo-Json -Compress -Depth 18 | Add-Content -LiteralPath $records -Encoding utf8NoBOM
}
