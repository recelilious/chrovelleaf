# SPDX-License-Identifier: Apache-2.0
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Executable,
    [string]$ReferenceDependencies,
    [Parameter(Mandatory)][string]$Output,
    [ValidateSet('stock','extended')][string]$Profile = 'stock',
    [string]$NvdaExe,
    [switch]$RestoreOnly,
    [switch]$TabBlurOnly,
    [switch]$BlankPointerOnly,
    [switch]$WindowInput,
    [switch]$RetainedOutline,
    [switch]$TabOrigin,
    [switch]$TabScopeOnly,
    [switch]$TabGuardsOnly,
    [switch]$ModifierReleaseOnly,
    [string]$ReuseChromium
)
$ErrorActionPreference = 'Stop'
if ($TabScopeOnly -and (!$TabOrigin -or !$ReuseChromium -or $TabGuardsOnly)) {
    throw '-TabScopeOnly needs the stock Tab-origin fixture and an archived Chromium run.'
}
if ($RetainedOutline -and ($Profile -ne 'stock' -or !$BlankPointerOnly -or !$WindowInput)) {
    throw '-RetainedOutline requires -Profile stock, -BlankPointerOnly and -WindowInput.'
}
if ($TabGuardsOnly -and (!$TabOrigin -or $ReuseChromium)) {
    throw 'The native guard checks require -TabOrigin without a browser capture.'
}
if ($TabOrigin -and ($Profile -ne 'stock' -or !$TabBlurOnly -or !$WindowInput -or (!$ReuseChromium -and !$TabGuardsOnly) -or $BlankPointerOnly -or $RestoreOnly)) {
    throw '-TabOrigin requires -Profile stock, -TabBlurOnly, -WindowInput and -ReuseChromium.'
}
if ($ReuseChromium -and !$BlankPointerOnly -and !$TabBlurOnly) { throw '-ReuseChromium requires -BlankPointerOnly or -TabBlurOnly.' }
if ($ModifierReleaseOnly -and (!$RetainedOutline -or $ReuseChromium -or $TabBlurOnly -or $RestoreOnly)) {
    throw 'Modifier release needs a fresh browser comparison and the integrated stock blank-pointer profile.'
}
if (!$TabGuardsOnly -and !$ReuseChromium -and !$ReferenceDependencies) { throw 'Pass -ReferenceDependencies or reuse an archived Chromium capture.' }
$checkout = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot 'fixture-window.ps1')
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -Path (Join-Path $PSScriptRoot 'windows-unicode-packets/input.cs')
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;

public static class NumericDesktopInput {
    [StructLayout(LayoutKind.Explicit, Size = 40)]
    private struct Input {
        [FieldOffset(20)] public uint Flags;
    }
    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint SendInput(uint count, Input[] inputs, int size);
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] private static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
    // Only balance a down edge that this probe already injected. If ownership
    // changed, abort the sample without leaving Tab or Shift held globally.
    public static void BalanceNavigationKey(byte key) {
        if (GetAsyncKeyState(key) < 0) keybd_event(key, 0, 2, UIntPtr.Zero);
    }
    [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr window, int command);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr window);
    [DllImport("user32.dll")] private static extern bool ClientToScreen(IntPtr window, ref Point point);
    [StructLayout(LayoutKind.Sequential)] private struct Point { public int X; public int Y; }
    public static int[] ClientPoint(IntPtr window, int x, int y) {
        Point point = new Point { X = x, Y = y };
        if (!ClientToScreen(window, ref point)) throw new InvalidOperationException("Map native client point.");
        return new[] { point.X, point.Y };
    }

    private static void SendButtons(IntPtr window, Input[] inputs) {
        if (IntPtr.Size != 8 || window == IntPtr.Zero || GetForegroundWindow() != window)
            throw new InvalidOperationException("The owned x64 fixture is no longer foreground.");
        if (SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(Input))) != inputs.Length)
            throw new Win32Exception(Marshal.GetLastWin32Error(), "Send mouse buttons");
    }

    public static void Click(IntPtr window) {
        SendButtons(window, new[] { new Input { Flags = 2 }, new Input { Flags = 4 } });
    }

    public static void MouseEdge(IntPtr window, bool down) {
        if (down) SendButtons(window, new[] { new Input { Flags = 2 } });
        else if (SendInput(1, new[] { new Input { Flags = 4 } }, Marshal.SizeOf(typeof(Input))) != 1)
            throw new Win32Exception(Marshal.GetLastWin32Error(), "Release mouse button");
    }
}
'@
$fw = [Chrovelleaf.FixtureWindow]
$uia = [Windows.Automation.AutomationElement]
$shell = New-Object -ComObject WScript.Shell

function Wait-For([string]$Label, [scriptblock]$Read, [int]$Milliseconds = 8000) {
    $timer = [Diagnostics.Stopwatch]::StartNew()
    do {
        if ($value = & $Read) { return $value }
        if ($client.HasExited) { throw "Fixture exited while waiting for $Label with exit $($client.ExitCode)." }
        Start-Sleep -Milliseconds 25
    } while ($timer.ElapsedMilliseconds -lt $Milliseconds)
    throw "Timed out waiting for $Label."
}

function Command([string]$Action) {
    $id = $script:request++
    $tmp = Join-Path $session "$id.tmp"
    [IO.File]::WriteAllText($tmp, $Action)
    [IO.File]::Move($tmp, (Join-Path $session "$id.req"))
    $answer = Join-Path $session "$id.json"
    Wait-For "$id $Action" {
        if (Test-Path -LiteralPath $answer) { Get-Content -Raw -LiteralPath $answer | ConvertFrom-Json }
    }
}

function Focused-Provider {
    if ($fw::GetForegroundWindow() -ne $hwnd) { return $null }
    $item = $uia::FocusedElement
    if (!$item) { return $null }
    $walker = [Windows.Automation.TreeWalker]::RawViewWalker
    for ($parent = $item; $parent; $parent = $walker.GetParent($parent)) {
        if ($parent.Current.NativeWindowHandle -eq $hwnd.ToInt64()) {
            return [ordered]@{ name=$item.Current.Name; role=$item.Current.ControlType.ProgrammaticName
                focused=$item.Current.HasKeyboardFocus; enabled=$item.Current.IsEnabled; process=$item.Current.ProcessId }
        }
    }
    return $null
}

function Sample([string]$Phase, [string]$Route = 'host', [bool]$Inactive = $false) {
    Start-Sleep -Milliseconds $(if ($NvdaExe) { 450 } else { 210 })
    $foreground = $fw::GetForegroundWindow() -eq $hwnd
    if ($foreground -eq $Inactive) { throw "Unexpected foreground state at $Phase." }
    $state = Command $(if ($Inactive) { 'inactive' } else { 'sample' })
    if ($state.PSObject.Properties['documentFocused'] -and $state.documentFocused -ne $foreground) {
        throw "Chromium DOM and Win32 disagree on foreground at $Phase."
    }
    $row = [ordered]@{phase=$Phase; input=$Route; foreground=$foreground; state=$state; provider=Focused-Provider
        cursorOverFixture=$fw::RootWindowAtCursor() -eq $hwnd
        sampledAtMs=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()}
    if ($Endpoint -eq 'native' -and $TabOrigin) {
        $trace = [IO.File]::Open((Join-Path $session 'winit.log'), 'Open', 'Read', 'ReadWrite')
        try {
            $traceReader = [IO.StreamReader]::new($trace)
            try { $row.winit_lines = [regex]::Matches($traceReader.ReadToEnd(), '\n').Count }
            finally { $traceReader.Dispose() }
        } finally { $trace.Dispose() }
    }
    $rows.Add($row)
}

function Point-For([string]$Target) {
    if ($Endpoint -eq "native") {
        return [NumericDesktopInput]::ClientPoint($hwnd, [int]$ready.$Target[0], [int]$ready.$Target[1])
    }
    $name = [Windows.Automation.PropertyCondition]::new($uia::NameProperty, 'Amount')
    $edit = [Windows.Automation.PropertyCondition]::new($uia::ControlTypeProperty, [Windows.Automation.ControlType]::Edit)
    $filter = [Windows.Automation.AndCondition]::new($name, $edit)
    $item = Wait-For 'public Amount editor bounds' {
        $candidate = $window.FindFirst([Windows.Automation.TreeScope]::Descendants, $filter)
        if ($candidate -and $candidate.Current.BoundingRectangle.Width -ge 10) { $candidate }
    }
    $bounds = $item.Current.BoundingRectangle
    $delta = $ready.$Target
    [int[]]@(
        [Math]::Round($bounds.Left + $bounds.Width / 2 + ($delta[0] - $ready.editor[0])),
        [Math]::Round($bounds.Top + $bounds.Height / 2 + ($delta[1] - $ready.editor[1]))
    )
}

function Move-To-Target([string]$Target) {
    $x, $y = Point-For $Target
    if ($fw::GetForegroundWindow() -ne $hwnd -or !$fw::SetCursorPos($x, $y)) {
        throw "Cannot move pointer to the foreground $Target."
    }
    Start-Sleep -Milliseconds 80
    if ($fw::RootWindowAtCursor() -ne $hwnd) { throw "$Target is covered by another window." }
    $point = [Windows.Point]::new($x, $y)
    $hit = $uia::FromPoint($point)
    $boundsName = if ($hit) { $hit.Current.Name } else { $null }
    [ordered]@{ target=$Target; x=$x; y=$y; uiAutomationHit=$boundsName } |
        ConvertTo-Json -Compress | Add-Content -Encoding utf8 (Join-Path $session "pointer-hits.jsonl")
}

function Click-Target([string]$Target) {
    Move-To-Target $Target
    [NumericDesktopInput]::Click($hwnd)
}

function Tab([bool]$Reverse) {
    if ($Reverse) { [PacketInput]::ShiftKey($hwnd, [uint32]$ready.pid, 9) }
    else { [PacketInput]::Key($hwnd, [uint32]$ready.pid, 9) }
}

function Check-BlankPointer {
    foreach ($route in 'retained','direct') {
        $null = Command 'reset'
        Move-To-Target 'before'
        Tab $false
        Sample "$route/entry" 'SendInput Tab'
        if ($route -eq 'retained') {
            $null = Command 'setup-stepper'
            $null = Command 'setup-editor'
        }
        $null = Command 'disable'
        $null = Command 'enable'
        Sample "$route/blur"
        Move-To-Target 'blank'
        Sample "$route/hover" 'Win32 motion'
        [NumericDesktopInput]::MouseEdge($hwnd, $true)
        try {
            Sample "$route/press" 'SendInput mouse down'
            Sample "$route/hold"
        } finally {
            [NumericDesktopInput]::MouseEdge($hwnd, $false)
        }
        Sample "$route/release" 'SendInput mouse up'
        [PacketInput]::KeyEdge($hwnd, [uint32]$ready.pid, 17, $true)
        try { [PacketInput]::Key($hwnd, [uint32]$ready.pid, 37) }
        finally { [PacketInput]::KeyEdge($hwnd, [uint32]$ready.pid, 17, $false) }
        Sample "$route/modified" 'SendInput Ctrl+Left'
        [PacketInput]::Key($hwnd, [uint32]$ready.pid, 37)
        Sample "$route/keyboard" 'SendInput Left'
        Click-Target 'blank'
        Sample "$route/second-click" 'SendInput mouse'
        [PacketInput]::Key($hwnd, [uint32]$ready.pid, 27)
        Sample "$route/escape" 'SendInput Escape'
        $null = Command 'host-before'
        Sample "$route/before"
        Tab $false
        Sample "$route/reentry" 'SendInput Tab'
        Click-Target 'editor'
        Sample "$route/editor-click" 'SendInput mouse'
    }
}

function Check-ModifierRelease {
    foreach ($route in 'arrow-first','control-first') {
        $null = Command 'reset'
        Move-To-Target 'before'
        Tab $false
        $null = Command 'setup-stepper'
        $null = Command 'setup-editor'
        $null = Command 'disable'
        $null = Command 'enable'
        Sample "$route/blur"
        Click-Target 'blank'
        Sample "$route/click" 'SendInput mouse'
        $processId = [uint32]$ready.pid
        $first, $second = if ($route -eq 'arrow-first') { 37,17 } else { 17,37 }
        $held = [Collections.Generic.List[int]]::new()
        try {
            foreach ($key in 17,37) {
                [PacketInput]::KeyEdge($hwnd, $processId, $key, $true)
                $held.Add($key)
            }
            Sample "$route/down" 'SendInput Ctrl+Left down'
            [PacketInput]::KeyEdge($hwnd, $processId, $first, $false)
            [void]$held.Remove($first)
            Sample "$route/first-up" "SendInput release $first"
            [PacketInput]::KeyEdge($hwnd, $processId, $second, $false)
            [void]$held.Remove($second)
        } finally {
            foreach ($key in $held) { [PacketInput]::KeyEdge($hwnd, $processId, $key, $false) }
        }
        Sample "$route/last-up" "SendInput release $second"
    }
}

function Check-TabGuards {
    $targets = [ordered]@{insert='Inserted'; remove='After amount'; hide='First'; 'popup-cycle'='First'; shortcut='After amount'}
    foreach ($route in $targets.Keys) {
        $null = Command 'reset'
        Tab $false
        Sample "$route/entry" 'SendInput Tab'
        if ($rows[-1].state.focus -ne 'editor') { throw "No starting editor in $route." }
        $null = Command 'disable'
        Sample "$route/blur"
        if ($rows[-1].state.focus -ne 'body') { throw "No implicit blur in $route." }
        $null = Command 'enable'
        $null = Command $route
        Sample "$route/setup"
        if ($rows[-1].state.focus -ne 'body') { throw "Unexpected setup focus in $route." }
        if ($route -eq 'shortcut') {
            Tab $false
            Sample "$route/intercepted" 'SendInput Tab'
            if ($rows[-1].state.focus -ne 'body') { throw 'Host-owned Tab escaped.' }
        }
        Tab $false
        Sample "$route/destination" 'SendInput Tab'
        $row = $rows[-1]
        $expected = switch ($targets[$route]) { 'Inserted' {'other'} 'After amount' {'after'} 'First' {'first'} }
        if ($row.state.focus -ne $expected -or $row.provider.name -ne $targets[$route] -or
            $row.provider.process -ne $ready.pid -or !$row.provider.focused -or !$row.provider.enabled -or
            $row.state.draft -ne '3' -or $row.state.value -ne 3 -or $row.state.changes.Count) {
            throw "Tab guard failed at $route. Destination $($row.state.focus), provider $($row.provider.name)."
        }
    }
}

function Release-NavigationKey([byte]$Key) {
    try { [PacketInput]::KeyEdge($hwnd, [uint32]$ready.pid, $Key, $false) }
    catch { [NumericDesktopInput]::BalanceNavigationKey($Key); throw }
}

function Check-TabBlur {
    foreach ($route in @('normal', 'direct-disabled', 'direct-reenabled', 'retained-disabled',
                         'retained-reenabled', 'draft-reenabled', 'host-focus', 'host-clear')) {
        if ($TabScopeOnly -and $route -notin 'direct-reenabled','host-focus','host-clear') { continue }
        foreach ($direction in @('forward','reverse')) {
            $reverse = $direction -eq 'reverse'
            $prefix = "$route/$direction"
            $null = Command 'reset'
            Tab $false
            Sample "$prefix/entry" 'SendInput Tab'
            if ($route.StartsWith('retained')) {
                $null = Command 'setup-stepper'
                $null = Command 'setup-editor'
            }
            if ($route.StartsWith('draft')) {
                [PacketInput]::KeyEdge($hwnd, [uint32]$ready.pid, 17, $true)
                try { [PacketInput]::Key($hwnd, [uint32]$ready.pid, 65) }
                finally { [PacketInput]::KeyEdge($hwnd, [uint32]$ready.pid, 17, $false) }
                [PacketInput]::Text($hwnd, [uint32]$ready.pid, '6')
                Sample "$prefix/draft" 'SendInput edit'
            }
            if ($route -ne 'normal') {
                $null = Command 'disable'
                Sample "$prefix/blur"
                if (!$route.EndsWith('-disabled')) {
                    $null = Command 'enable'
                    Sample "$prefix/enable"
                }
            }
            if ($route -eq 'host-focus') {
                $null = Command $(if ($reverse) { 'outside' } else { 'host-before' })
                Sample "$prefix/host"
            } elseif ($route -eq 'host-clear') {
                $null = Command 'outside-clear'
                Sample "$prefix/host"
            }
            $keyRoute = if ($reverse) { 'SendInput Shift+Tab' } else { 'SendInput Tab' }
            if ($reverse) { [PacketInput]::KeyEdge($hwnd, [uint32]$ready.pid, 16, $true) }
            try {
                [PacketInput]::KeyEdge($hwnd, [uint32]$ready.pid, 9, $true)
                try { Sample "$prefix/press" $keyRoute }
                finally { Release-NavigationKey 9 }
            } finally {
                if ($reverse) { Release-NavigationKey 16 }
            }
            Sample "$prefix/release" $keyRoute
            if ($route.EndsWith('-reenabled')) {
                Tab (!$reverse)
                Sample "$prefix/return" $(if ($reverse) { 'SendInput Tab' } else { 'SendInput Shift+Tab' })
            }
        }
    }
}

function Restore-Window([string]$Phase) {
    [void][NumericDesktopInput]::ShowWindowAsync($hwnd, 6)
    $null = Wait-For 'window deactivation' {
        [NumericDesktopInput]::IsIconic($hwnd) -and $fw::GetForegroundWindow() -ne $hwnd
    }
    Sample "$Phase-blur" 'Win32 minimize' $true
    [void][NumericDesktopInput]::ShowWindowAsync($hwnd, 9)
    # ShowWindowAsync can still be restoring the client. Racing it with
    # AppActivate can create a second blur/focus pair before the next key.
    $restore = [Diagnostics.Stopwatch]::StartNew()
    $null = Wait-For 'window restoration' {
        if ($restore.ElapsedMilliseconds -gt 500 -and $fw::GetForegroundWindow() -ne $hwnd) {
            [void]$shell.AppActivate([int]$ready.pid)
            [void]$fw::SetForegroundWindow($hwnd)
        }
        $fw::GetForegroundWindow() -eq $hwnd -and ![NumericDesktopInput]::IsIconic($hwnd)
    }
    Sample "$Phase-restore" 'Win32 restore'
}

function Position-Outside {
    Add-Type -AssemblyName System.Windows.Forms
    $area = [Windows.Forms.Screen]::FromHandle($hwnd).WorkingArea
    foreach ($x in @($area.Right - 6; $area.Left + 6)) {
        foreach ($y in @($area.Bottom - 6; $area.Top + 6)) {
            if ($fw::SetCursorPos($x, $y) -and $fw::RootWindowAtCursor() -ne $hwnd) {
                Start-Sleep -Milliseconds 100
                return
            }
        }
    }
    throw 'No usable desktop point outside the owned fixture window.'
}

function Check-Restore {
    foreach ($route in @('keyboard-inside', 'keyboard-outside', 'pointer', 'pointer-then-keyboard-outside')) {
        $null = Command 'reset'
        if ($route.StartsWith('pointer')) {
            Click-Target 'editor'
            Sample "$route-entry" 'SendInput mouse'
            if ($route -eq 'pointer-then-keyboard-outside') {
                Position-Outside
                [PacketInput]::Key($hwnd, [uint32]$ready.pid, 37)
                Sample "$route-keyboard" 'SendInput Left'
            }
        } else {
            if ($route -eq 'keyboard-outside') { Position-Outside }
            else { Click-Target 'before'; $null = Command 'reset' }
            Tab $false
            Sample "$route-entry" 'SendInput Tab'
        }
        Restore-Window $route
        [PacketInput]::Key($hwnd, [uint32]$ready.pid, 37)
        Sample "$route-left" 'SendInput Left'
        if ($route -eq 'keyboard-outside') {
            Tab $true
            Sample "$route-tab-out" 'SendInput Shift+Tab'
            Tab $false
            Sample "$route-tab-back" 'SendInput Tab'
        } else {
            Tab $false
            Sample "$route-tab-out" 'SendInput Tab'
            Tab $true
            Sample "$route-tab-back" 'SendInput Shift+Tab'
        }
        Click-Target 'editor'
        Sample "$route-click" 'SendInput mouse'
        [PacketInput]::Key($hwnd, [uint32]$ready.pid, 27)
        Sample "$route-escape" 'SendInput Escape'
        [PacketInput]::Key($hwnd, [uint32]$ready.pid, 38)
        Sample "$route-step" 'SendInput Up'
    }
}

function Start-Reader {
    if (!$NvdaExe) { return $null }

    $config = Join-Path $Output 'nvda-config'
    $plugin = Join-Path $config 'scratchpad/globalPlugins'
    $null = New-Item -ItemType Directory -Path $plugin -Force
    Copy-Item (Join-Path $PSScriptRoot 'button-pending-reader/nvda_probe.py') (Join-Path $plugin 'focusProbe.py')
    @'
[general]
    language = en
    saveConfigurationOnExit = False
    playStartAndExitSounds = False
    showWelcomeDialogAtStartup = False
    preventDisplayTurningOff = False
[speech]
    synth = espeak
    autoLanguageSwitching = False
    [[espeak]]
        voice = en-us
        volume = 0
[braille]
    display = noBraille
[audio]
    audioDuckingMode = 0
    audioAwakeTime = 0
[update]
    autoCheck = False
[development]
    enableScratchpadDir = True
[UIA]
    eventRegistration = global
[mouse]
    enableMouseTracking = False
'@ | Set-Content -Encoding ascii (Join-Path $config 'nvda.ini')
    $env:CHROVELLEAF_READER_SESSION = $Output
    $log = Join-Path $Output 'nvda.log'
    $arguments = @('--minimal','--no-sr-flag','--lang=en',"--config-path=""$config""","--log-file=""$log""")
    $client = Start-Process -FilePath $NvdaExe -ArgumentList $arguments -WindowStyle Hidden -PassThru
    try {
        $speech = Join-Path $Output 'nvda-speech.jsonl'
        $ready = Wait-For 'NVDA and UI Automation initialization' {
            if (Test-Path -LiteralPath $speech) {
                $entries = @(Get-Content -LiteralPath $speech | ForEach-Object {
                    try { ConvertFrom-Json $_ } catch { }
                })
                if ('uia-ready' -in $entries.event) { $entries | Where-Object event -eq 'ready' | Select-Object -First 1 }
            }
        } 15000
        if ($ready.synth -ne 'espeak' -or $ready.volume -ne 0) { throw 'Expected muted eSpeak submission capture.' }
        return $client
    } catch {
        Stop-Reader $client
        throw
    }
}

function Stop-Reader($Reader) {
    if (!$Reader) { return }
    if (!$Reader.HasExited) {
        $config = Join-Path $Output 'nvda-config'
        $quit = Start-Process -FilePath $NvdaExe -ArgumentList @('--quit','--minimal','--no-sr-flag',
            "--config-path=""$config""") -WindowStyle Hidden -PassThru
        [void]$quit.WaitForExit(3500)
        if (!$Reader.WaitForExit(3500)) { $Reader.Kill(); $Reader.WaitForExit() }
    }
    $Reader.Dispose()
}

function Test-Window([string]$Endpoint, [string]$Theme) {
    $session = Join-Path $Output "$Endpoint-$Theme"
    $null = New-Item -ItemType Directory -Path $session
    $program = if ($Endpoint -eq 'chromium') { (Get-Command node.exe).Source } else { $Executable }
    $arguments = if ($Endpoint -eq 'chromium') { @((Join-Path $checkout 'reference/numbers.mjs'), '--windows-system-focus') }
        else { @('--windows-system-focus', $session) }
    if ($Endpoint -eq 'native' -and $WindowInput) { $arguments += '--window-input' }
    if ($Endpoint -eq 'native' -and $RetainedOutline) { $arguments += '--retained-outline' }
    if ($Endpoint -eq 'native' -and $TabOrigin) { $arguments += '--tab-origin' }
    if ($Endpoint -eq 'native' -and $TabScopeOnly) { $arguments += '--tab-scope' }
    if ($Theme -eq 'dark') { $arguments += '--dark' }
    if ($TabBlurOnly -or $BlankPointerOnly) { $arguments += '--tab-blur' }
    if ($Endpoint -eq 'chromium') { $env:NUMBERS_REFERENCE_OUTPUT = $session }
    $launch = @{
        FilePath = $program
        ArgumentList = @($arguments | ForEach-Object { '"' + $_ + '"' })
        WindowStyle = 'Hidden'
        PassThru = $true
        RedirectStandardOutput = (Join-Path $session 'stdout.log')
        RedirectStandardError = (Join-Path $session 'stderr.log')
    }
    $client = Start-Process @launch
    $script:request = 0
    $rows = [Collections.Generic.List[object]]::new()
    try {
        $ready = Wait-For "$Endpoint start" {
            $path = Join-Path $session 'ready.json'
            if (Test-Path -LiteralPath $path) { Get-Content -Raw -LiteralPath $path | ConvertFrom-Json }
        } 20000
        if ($Endpoint -eq 'native' -and ($RetainedOutline -or $TabOrigin)) {
            $mode = if ($TabOrigin) { 'tab-origin' } else { 'retained-outline' }
            $marker = Wait-For "native $mode opt-in" {
                $path = Join-Path $session "$mode.json"
                if (Test-Path -LiteralPath $path) { Get-Content -Raw -LiteralPath $path | ConvertFrom-Json }
            } 5000
            if ($marker.enabled -isnot [bool] -or !$marker.enabled -or
                ($marker.pid -isnot [int] -and $marker.pid -isnot [long]) -or
                $marker.pid -ne $client.Id -or $marker.pid -ne $ready.pid) {
                throw "The $mode marker does not belong to the opted-in native fixture."
            }
        }
        $filter = [Windows.Automation.PropertyCondition]::new($uia::ProcessIdProperty, [int]$ready.pid)
        $title = if ($Endpoint -eq 'chromium') { 'Chrovelleaf pinned NumberField desktop*' }
            else { 'Chrovelleaf numeric behavior fixture' }
        $window = Wait-For "$Endpoint owned window" {
            $uia::RootElement.FindAll([Windows.Automation.TreeScope]::Children, $filter) |
                Where-Object { $_.Current.Name -like $title -and $_.Current.NativeWindowHandle -ne 0 } |
                Select-Object -First 1
        }
        $hwnd = [IntPtr]$window.Current.NativeWindowHandle
        if ([PacketInput]::Owner($hwnd) -ne $ready.pid -or [NumericDesktopInput]::GetDpiForWindow($hwnd) -ne 96) {
            throw 'The fixture requires its own 96-DPI desktop window.'
        }
        if ($fw::GetForegroundWindow() -ne $hwnd) {
            $x, $y = Point-For 'before'
            if (!$fw::ActivateHitPoint($hwnd, $x, $y)) { throw 'Could not activate fixture.' }
        }

        if ($NvdaExe) {
            $target = Join-Path $Output 'target.json'
            [ordered]@{ phase = "$Endpoint-$Theme"; window = $hwnd.ToInt64(); process = $ready.pid } |
                ConvertTo-Json | Set-Content -Encoding utf8NoBOM $target
        }
        if ($RestoreOnly -or $TabBlurOnly -or $BlankPointerOnly) {
            if ($ModifierReleaseOnly) {
                if ($fw::GetForegroundWindow() -ne $hwnd -or !$fw::SetFixtureTopmost($hwnd, $true)) {
                    throw 'Cannot raise the owned modifier fixture.'
                }
                try { Check-ModifierRelease }
                finally {
                    if ([PacketInput]::Owner($hwnd) -eq $ready.pid) {
                        [void]$fw::SetFixtureTopmost($hwnd, $false)
                    }
                }
            }
            elseif ($BlankPointerOnly) { Check-BlankPointer }
            elseif ($TabGuardsOnly) { Check-TabGuards }
            elseif ($TabBlurOnly) { Check-TabBlur } else { Check-Restore }
            $null = Command 'quit'
            if (!$client.WaitForExit(7000) -or $client.ExitCode -ne 0) { throw 'Fixture failed to exit cleanly.' }
            return
        }

        $null = Command 'reset'
        Click-Target 'editor'
        Sample 'editor-click' 'SendInput mouse'
        $null = Command 'reset'
        Click-Target 'label'
        Sample 'label-click' 'SendInput mouse'
        Click-Target 'increase'
        Sample 'increase-click' 'SendInput mouse'
        Click-Target 'decrease'
        Sample 'decrease-click' 'SendInput mouse'
        Tab $false
        Sample 'tab-out' 'SendInput Tab'
        Tab $true
        Sample 'shift-tab-in' 'SendInput Shift+Tab'
        $null = Command 'reset'
        Tab $false
        Sample 'tab-in' 'SendInput Tab'

        Restore-Window 'window'

        foreach ($route in @('outside', 'outside-clear', 'outside-click')) {
            $null = Command 'reset'
            Tab $false
            $null = Command 'reset-keyboard'
            foreach ($action in @('setup-stepper','setup-editor','disable','enable')) { $null = Command $action }
            Sample "$route-retained"
            if ($route -eq 'outside-click') {
                Click-Target 'after'
                Sample $route 'SendInput mouse'
            } else {
                $null = Command $route
                Sample $route
            }
            $null = Command 'notify'
            Sample "$route-notify"
        }
        $null = Command 'quit'
        if (!$client.WaitForExit(7000) -or $client.ExitCode -ne 0) { throw 'Fixture failed to exit cleanly.' }
    } finally {
        if (!$client.HasExited) { $client.Kill(); $client.WaitForExit() }
        $client.Dispose()
        ConvertTo-Json -InputObject $rows.ToArray() -Depth 10 | Set-Content -Encoding utf8 (Join-Path $session 'rows.json')
    }
}

$Output = [IO.Path]::GetFullPath($Output)
if (Test-Path -LiteralPath $Output) { throw 'Pass a fresh private output directory.' }
if ($ReuseChromium) {
    $ReuseChromium = (Resolve-Path -LiteralPath $ReuseChromium).Path
    $browserReceiptPath = Join-Path $ReuseChromium 'receipt.json'
    $browserReceipt = Get-Content -Raw -LiteralPath $browserReceiptPath | ConvertFrom-Json
    $browserMode = if ($BlankPointerOnly) { 'blankPointerOnly' } else { 'tabBlurOnly' }
    if (!$true.Equals($browserReceipt.completed) -or !$true.Equals($browserReceipt.$browserMode) -or
        !$true.Equals($browserReceipt.foregroundRestored)) {
        throw 'Reuse a completed Chromium capture for the selected probe that restored foreground focus.'
    }
    foreach ($theme in @('light','dark')) {
        $browserRows = Join-Path $ReuseChromium "chromium-$theme/rows.json"
        if (!(Test-Path -LiteralPath $browserRows -PathType Leaf)) { throw "Missing archived Chromium $theme records." }
    }
}
if ($NvdaExe) {
    $common = git -C $checkout rev-parse --path-format=absolute --git-common-dir
    if ($LASTEXITCODE) { throw 'Could not locate the main checkout.' }
    $local = Join-Path (Split-Path -Parent $common) '.project-local'
    if (!$Output.StartsWith($local + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Keep NVDA recordings in the main checkout private evidence directory.'
    }
    if (Get-Process -Name nvda,narrator -ErrorAction SilentlyContinue) { throw 'A personal screen reader is already running.' }
}
$null = New-Item -ItemType Directory -Path $Output
if ($ReuseChromium) {
    Copy-Item -LiteralPath $browserReceiptPath -Destination (Join-Path $Output 'chromium-receipt.json')
    foreach ($theme in @('light','dark')) {
        Copy-Item -LiteralPath (Join-Path $ReuseChromium "chromium-$theme") -Destination $Output -Recurse
    }
} elseif (!$TabGuardsOnly) {
    $env:NUMBERS_REFERENCE_DIR = [IO.Path]::GetFullPath($ReferenceDependencies)
}
$env:SLINT_SCALE_FACTOR = '1'
$original = $fw::GetForegroundWindow()
$cursor = [Chrovelleaf.FixtureWindow+Point]::new()
if (!$fw::GetCursorPos([ref]$cursor)) { throw 'Could not save pointer position.' }
$completed = $false
$reader = $null
try {
    $reader = Start-Reader
    foreach ($theme in @('light','dark')) {
        if (!$TabGuardsOnly -and !$ReuseChromium) { Test-Window 'chromium' $theme }
        Test-Window 'native' $theme
    }
    $completed = $true
} finally {
    Stop-Reader $reader
    [void]$fw::SetCursorPos($cursor.X, $cursor.Y)
    if ($original -ne [IntPtr]::Zero) { [void]$fw::SetForegroundWindow($original) }
    [ordered]@{ completed = $completed; profile = $Profile; restoreOnly = $RestoreOnly.IsPresent; tabBlurOnly = $TabBlurOnly.IsPresent; blankPointerOnly = $BlankPointerOnly.IsPresent; windowInput = $WindowInput.IsPresent
        retainedOutline = $RetainedOutline.IsPresent; tabOrigin = $TabOrigin.IsPresent; reusedChromium = [bool]$ReuseChromium
        tabGuardsOnly = $TabGuardsOnly.IsPresent
        tabScopeOnly = $TabScopeOnly.IsPresent
        modifierReleaseOnly = $ModifierReleaseOnly.IsPresent
        nativeSha256 = (Get-FileHash $Executable).Hash.ToLowerInvariant()
        foregroundRestored = $fw::GetForegroundWindow() -eq $original } |
        ConvertTo-Json | Set-Content -Encoding utf8 (Join-Path $Output 'receipt.json')
}
