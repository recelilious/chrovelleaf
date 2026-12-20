# SPDX-License-Identifier: Apache-2.0
# Run the entire probe through tools/with-desktop.ps1.
param(
    [Parameter(Mandatory)][string]$Client,
    [Parameter(Mandatory)][string]$Output,
    [ValidateSet('live','early','late')][string[]]$Lifetime = @('live','early','late'),
    [ValidateSet('Tab','Shift+Tab','ArrowDown')][string[]]$Key = @('Tab','Shift+Tab','ArrowDown')
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'sequence.ps1')
$clientPath = (Resolve-Path -LiteralPath $Client).Path
$hash = (Get-FileHash -LiteralPath $clientPath -Algorithm SHA256).Hash.ToLowerInvariant()
New-Item -ItemType Directory -Path $Output | Out-Null
$shell = New-Object -ComObject WScript.Shell

Add-Type @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;

public static class ActionBarNativeKeys {
    [StructLayout(LayoutKind.Sequential)] struct MouseInput {
        public int X, Y;
        public uint Data, Flags, Time;
        public IntPtr Extra;
    }
    [StructLayout(LayoutKind.Sequential)] struct KeyboardInput {
        public ushort Key, Scan;
        public uint Flags, Time;
        public IntPtr Extra;
    }
    [StructLayout(LayoutKind.Explicit)] struct InputData {
        [FieldOffset(0)] public MouseInput Mouse;
        [FieldOffset(0)] public KeyboardInput Keyboard;
    }
    [StructLayout(LayoutKind.Sequential)] struct Input { public uint Type; public InputData Data; }

    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string cls, string title);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int command);
    [DllImport("user32.dll")] static extern bool AttachThreadInput(uint current, uint other, bool attach);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint count, Input[] input, int size);

    static void RequireOwner(IntPtr window, uint pid) {
        if (GetWindowThreadProcessId(window, out uint owner) == 0 || owner != pid)
            throw new InvalidOperationException("Native test window no longer belongs to the fixture.");
    }

    public static IntPtr FindFixture(uint pid) {
        var window = FindWindow(null, "Chrovelleaf collection ActionBar");
        if (window != IntPtr.Zero) RequireOwner(window, pid);
        return window;
    }

    public static bool Activate(IntPtr window, uint pid) {
        RequireOwner(window, pid);
        if (GetForegroundWindow() == window) return true;
        ShowWindow(window, 5);
        uint other = GetWindowThreadProcessId(GetForegroundWindow(), out _);
        uint current = GetCurrentThreadId();
        bool attached = other != 0 && other != current && AttachThreadInput(current, other, true);
        try { SetForegroundWindow(window); }
        finally { if (attached) AttachThreadInput(current, other, false); }
        return GetForegroundWindow() == window;
    }

    public static void RequireForeground(IntPtr window, uint pid) {
        RequireOwner(window, pid);
        if (GetForegroundWindow() != window)
            throw new InvalidOperationException("The native test window lost foreground.");
    }

    static Input Key(ushort key, uint flags) {
        return new Input { Type = 1, Data = new InputData {
            Keyboard = new KeyboardInput { Key = key, Flags = flags }
        }};
    }

    public static void Press(IntPtr window, uint pid, bool shift, bool arrow) {
        RequireForeground(window, pid);
        foreach (int key in new [] { 0x10, 0x11, 0x12, 0x5b, 0x5c })
            if ((GetAsyncKeyState(key) & 0x8000) != 0)
                throw new InvalidOperationException("A system modifier is already down.");
        ushort code = arrow ? (ushort)0x28 : (ushort)0x09;
        uint flags = arrow ? 1u : 0u;
        var batch = shift ? new [] { Key(0xa0, 0), Key(code, flags), Key(code, flags | 2), Key(0xa0, 2) }
                          : new [] { Key(code, flags), Key(code, flags | 2) };
        int size = Marshal.SizeOf<Input>();
        uint sent = SendInput((uint)batch.Length, batch, size);
        if (sent != batch.Length) {
            int error = Marshal.GetLastWin32Error();
            if (sent == 1 && !shift || sent == 2 && shift)
                SendInput(1, new [] { Key(code, flags | 2) }, size);
            if (sent > 0 && shift) SendInput(1, new [] { Key(0xa0, 2) }, size);
            throw new Win32Exception(error, "Could not enqueue the complete native key chord.");
        }
    }
}
'@

function Wait-For([string]$Reason, [scriptblock]$Condition, [int]$Milliseconds = 10000) {
    $watch = [Diagnostics.Stopwatch]::StartNew()
    do {
        $result = & $Condition
        if ($result) { return $result }
        Start-Sleep -Milliseconds 22
    } while ($watch.ElapsedMilliseconds -lt $Milliseconds)
    throw "Timed out waiting for $Reason"
}

function Send-Command([string]$Command) {
    $index = $commands.Count
    $commands.Add($Command)
    $request = Join-Path $session "actionbar-command-$index"
    [IO.File]::WriteAllText("$request.next", $Command)
    [IO.File]::Move("$request.next", $request)
    if ($Command -ne 'quit') {
        $reply = Join-Path $session "actionbar-reply-$index"
        Wait-For "fixture receipt $Command" {
            if (Test-Path -LiteralPath $reply) { Get-Content -LiteralPath $reply -Raw | ConvertFrom-Json }
        }
    }
}

function Read-Focus($App) {
    [ActionBarNativeKeys]::RequireForeground([IntPtr]$hwnd, $fixture.Id)
    $focus = [Windows.Automation.AutomationElement]::FocusedElement
    $copy = Get-BarElement $root 'Copy' $fixture.Id
    [ordered]@{
        app = $App
        focus = if ($focus -and $focus.Current.ProcessId -eq $fixture.Id) { Read-BarElement $focus }
        copy = if ($copy) { Read-BarElement $copy }
    }
}

function Press-Key([string]$InputKey) {
    [ActionBarNativeKeys]::Press([IntPtr]$hwnd, $fixture.Id, ($InputKey -eq 'Shift+Tab'), ($InputKey -eq 'ArrowDown'))
    @{ key = $InputKey; hwnd = $hwnd; pid = $fixture.Id; ms = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() } |
        ConvertTo-Json -Compress | Add-Content -LiteralPath (Join-Path $session 'input.jsonl')
    Start-Sleep -Milliseconds 230
}

foreach ($life in $Lifetime) {
    foreach ($inputKey in $Key) {
        $session = Join-Path $Output "$life-$($inputKey.Replace('+','-'))"
        New-Item -ItemType Directory -Path $session | Out-Null
        $session = (Resolve-Path -LiteralPath $session).Path
        $commands = [Collections.Generic.List[string]]::new()
        $fixture = $null
        $root = $null
        try {
            $launch = [Diagnostics.ProcessStartInfo]::new($clientPath)
            $launch.ArgumentList.Add('--collection-restoration-keys')
            $launch.ArgumentList.Add($session)
            $launch.Environment['SLINT_BACKEND'] = 'winit-software'
            $launch.Environment['SLINT_SLOW_ANIMATIONS'] = [string]$ActionBarSlowdown
            $fixture = [Diagnostics.Process]::Start($launch)
            $hwnd = Wait-For 'the fixture-owned ActionBar HWND' {
                if ($fixture.HasExited) { throw "The ActionBar fixture exited with $($fixture.ExitCode)" }
                [ActionBarNativeKeys]::FindFixture($fixture.Id).ToInt64()
            }
            $null = Wait-For 'the native fixture in foreground' {
                [void]$shell.AppActivate($fixture.Id)
                [ActionBarNativeKeys]::Activate([IntPtr]$hwnd, $fixture.Id)
            }
            $root = [Windows.Automation.AutomationElement]::FromHandle([IntPtr]$hwnd)
            if ($root.Current.ProcessId -ne $fixture.Id) { throw 'The UIA root belongs to another process' }
            $null = Wait-For 'the initial Slint provider tree' { Get-BarElement $root 'Select one' $fixture.Id }
            $null = Send-Command 'focus-origin'
            $null = Send-Command 'open'
            $copy = Wait-For 'Copy' { Get-BarElement $root 'Copy' $fixture.Id }
            $copy.SetFocus()
            $null = Wait-For 'provider focus on Copy' { $copy.Current.HasKeyboardFocus }
            $before = Read-Focus (Send-Command 'snapshot')
            if ($life -eq 'early') { $null = Send-Command 'remove-origin' }
            $null = Send-Command 'clip'
            $atClip = Wait-For 'first late exit' {
                $sample = Send-Command 'snapshot'
                if ($sample.presented -and !$sample.shown -and $sample.exitMs -ge 150 * $ActionBarSlowdown) { $sample }
            }
            $firstClip = Read-Focus $atClip
            $null = Send-Command 'reverse'
            $null = Wait-For 'Copy returned to its open position' {
                !$copy.Current.IsOffscreen -and
                    [Math]::Abs($copy.Current.BoundingRectangle.Top - $before.copy.top) -le 1
            }
            $reversed = Read-Focus (Send-Command 'snapshot')
            $null = Send-Command 'clip'
            $atClip = Wait-For 'second late exit' {
                $sample = Send-Command 'snapshot'
                if ($sample.presented -and !$sample.shown -and $sample.exitMs -ge 150 * $ActionBarSlowdown) { $sample }
            }
            $finalClip = Read-Focus $atClip
            if ($life -eq 'late' -and !(Send-Command 'remove-origin').presented) { throw 'Origin removal missed the active exit' }
            $removed = Wait-For 'final ActionBar removal' {
                $sample = Send-Command 'snapshot'
                if (!$sample.presented -and !(Get-BarElement $root 'Copy' $fixture.Id)) { $sample }
            }
            $closed = Read-Focus $removed
            Press-Key $inputKey
            $first = Read-Focus (Send-Command 'snapshot')
            Press-Key $inputKey
            $second = Read-Focus (Send-Command 'snapshot')
            $delivery = $null
            if ($inputKey -eq 'ArrowDown') {
                $entryKey = $null
                $entry = $second
                if (!$second.app.collection) {
                    $entryKey = if ($second.app.anchor) { 'Shift+Tab' } else { 'Tab' }
                    Press-Key $entryKey
                    $entry = Read-Focus (Send-Command 'snapshot')
                }
                Press-Key 'ArrowDown'
                $delivery = @{ entryKey = $entryKey; entry = $entry; after = Read-Focus (Send-Command 'snapshot') }
            }
            $result = [ordered]@{
                protocol='windows'; pid=$fixture.Id; hwnd=$hwnd; executableSha256=$hash
                lifetime=$life; key=$inputKey; before=$before; firstClip=$firstClip; reversal=$reversed; finalClip=$finalClip
                closed=$closed; first=$first; second=$second; delivery=$delivery
            }
            $result | ConvertTo-Json -Depth 16 | Set-Content -LiteralPath (Join-Path $session 'restoration.json')
            Send-Command 'quit'
        } catch {
            if ($root) {
                $elements = $root.FindAll([Windows.Automation.TreeScope]::Descendants,
                    [Windows.Automation.Condition]::TrueCondition)
                @($elements | ForEach-Object { [string]$_.Current.Name }) |
                    Set-Content -LiteralPath (Join-Path $session 'uia-tree-on-error.txt')
            }
            throw
        } finally {
            if ($fixture -and !$fixture.WaitForExit(2500)) { $fixture.Kill() }
        }
    }
}
