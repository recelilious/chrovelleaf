[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Executable,
    [Parameter(Mandatory)][string]$Output,
    [switch]$OleOnly,
    [switch]$SkipOle,
    [switch]$CancelOnly
)
$ErrorActionPreference = 'Stop'
if ($CancelOnly) { $SkipOle = $true }
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms
Add-Type @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class TransferInput {
    [StructLayout(LayoutKind.Sequential)] private struct Keyboard {
        public ushort vk, scan;
        public uint flags, time;
        public UIntPtr extra;
    }
    [StructLayout(LayoutKind.Sequential)] private struct Mouse {
        public int x, y;
        public uint data, flags, time;
        public UIntPtr extra;
    }
    [StructLayout(LayoutKind.Explicit)] private struct InputValue {
        [FieldOffset(0)] public Keyboard keyboard;
        [FieldOffset(0)] public Mouse mouse;
    }
    [StructLayout(LayoutKind.Sequential)] private struct Input {
        public uint kind;
        public InputValue value;
    }
    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint SendInput(uint count, Input[] inputs, int length);
    private delegate bool WindowCallback(IntPtr window, IntPtr argument);
    [DllImport("user32.dll")] private static extern bool EnumWindows(WindowCallback callback, IntPtr argument);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int capacity);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint processId);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern void keybd_event(byte key, byte scan, int flags, UIntPtr extra);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern void mouse_event(int flags, int dx, int dy, int data, UIntPtr extra);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int w, int h, uint flags);
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hwnd, uint message, UIntPtr wParam, IntPtr lParam);

    public static void TypeText(string text) {
        var inputs = new Input[text.Length * 2];
        for (int i = 0; i < text.Length; i++) {
            inputs[i * 2].kind = inputs[i * 2 + 1].kind = 1;
            inputs[i * 2].value.keyboard.scan = inputs[i * 2 + 1].value.keyboard.scan = text[i];
            inputs[i * 2].value.keyboard.flags = 4;
            inputs[i * 2 + 1].value.keyboard.flags = 6;
        }
        if (SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(Input))) != inputs.Length) {
            throw new InvalidOperationException("SendInput could not type the test file path.");
        }
    }

    public static IntPtr Find(string title) {
        IntPtr match = IntPtr.Zero;
        EnumWindows((window, arg) => {
            var name = new StringBuilder(512);
            GetWindowText(window, name, name.Capacity);
            if (!IsWindowVisible(window) || name.ToString() != title) return true;
            match = window;
            return false;
        }, IntPtr.Zero);
        return match;
    }
    public static string Describe(uint pid) {
        var titles = new System.Collections.Generic.List<string>();
        EnumWindows((window, arg) => {
            uint owner;
            GetWindowThreadProcessId(window, out owner);
            if (owner == pid && IsWindowVisible(window)) {
                var name = new StringBuilder(512);
                GetWindowText(window, name, name.Capacity);
                titles.Add(name.ToString());
            }
            return true;
        }, IntPtr.Zero);
        return String.Join(", ", titles);
    }
}
'@

function Wait-For($Label, [scriptblock]$Check) {
    $deadline = [DateTime]::UtcNow.AddSeconds(12)
    do {
        $value = & $Check
        if ($value) { return $value }
        Start-Sleep -Milliseconds 100
    } while ([DateTime]::UtcNow -lt $deadline)
    throw "Timed out waiting for $Label."
}
function Top-Window($Name) {
    if ($Name -in @('Chrovelleaf Transfer Source', 'Chrovelleaf Transfer Destination')) {
        $root = [System.Windows.Automation.AutomationElement]::RootElement
        $condition = New-Object System.Windows.Automation.PropertyCondition(
            [System.Windows.Automation.AutomationElement]::NameProperty, $Name)
        $window = $root.FindFirst([System.Windows.Automation.TreeScope]::Children, $condition)
        if ($window) { return $window }
    }
    $handle = [TransferInput]::Find($Name)
    if ($handle -ne [IntPtr]::Zero) {
        [System.Windows.Automation.AutomationElement]::FromHandle($handle)
    }
}
function By-Property($Root, $Property, $Value) {
    $condition = New-Object System.Windows.Automation.PropertyCondition($Property, $Value)
    $Root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $condition)
}
function Key([byte]$Code) {
    [TransferInput]::keybd_event($Code, 0, 0, [UIntPtr]::Zero)
    [TransferInput]::keybd_event($Code, 0, 2, [UIntPtr]::Zero)
}
function Modified-Key([byte]$Modifier, [byte]$Code) {
    [TransferInput]::keybd_event($Modifier, 0, 0, [UIntPtr]::Zero)
    try { Key $Code }
    finally { [TransferInput]::keybd_event($Modifier, 0, 2, [UIntPtr]::Zero) }
}
function Activate($Window) {
    $handle = [IntPtr]$Window.Current.NativeWindowHandle
    [void][TransferInput]::SetForegroundWindow($handle)
    if ([TransferInput]::GetForegroundWindow() -ne $handle) {
        $rect = $Window.Current.BoundingRectangle
        [void][TransferInput]::SetCursorPos([int]($rect.Left + 40), [int]($rect.Top + 14))
        [TransferInput]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
        [TransferInput]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
    }
    [void](Wait-For 'foreground window' { [TransferInput]::GetForegroundWindow() -eq $handle })
}
function Button($Window, $Name) {
    $candidate = Wait-For $Name {
        By-Property $Window ([System.Windows.Automation.AutomationElement]::NameProperty) $Name
    }
    $candidate.SetFocus()
}
function Set-FileName($Dialog, $Name) {
    Activate $Dialog
    $condition = New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Edit)
    $edits = $Dialog.FindAll([System.Windows.Automation.TreeScope]::Descendants, $condition)
    $edit = $edits | Where-Object {
        if (!$_.Current.IsEnabled -or $_.Current.IsOffscreen) { return $false }
        $pattern = $null
        $_.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$pattern) -and !$pattern.Current.IsReadOnly
    } |
        Sort-Object -Property @{Expression = { $_.Current.BoundingRectangle.Bottom }; Descending = $true} |
        Select-Object -First 1
    if (!$edit) { throw 'No enabled native file name edit was found.' }
    try { $edit.SetFocus() }
    catch {
        $rect = $edit.Current.BoundingRectangle
        [void][TransferInput]::SetCursorPos([int]($rect.Left + 20), [int]($rect.Top + $rect.Height / 2))
        [TransferInput]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
        [TransferInput]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
    }
    Modified-Key 0x12 0x4e
    Start-Sleep -Milliseconds 120
    Modified-Key 0x11 0x41
    [TransferInput]::TypeText($Name)
    Start-Sleep -Milliseconds 180
    $accept = By-Property $Dialog ([System.Windows.Automation.AutomationElement]::AutomationIdProperty) '1'
    $invoke = $null
    if ($accept -and $accept.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$invoke)) {
        $invoke.Invoke()
    } else { Key 0x0d }
}
function Wait-Dialog($Process, $Label) {
    try { Wait-For $Label { Top-Window 'Chrovelleaf Choose Transfer Files' } }
    catch { throw "$_ Visible fixture windows: $([TransferInput]::Describe($Process.Id))." }
}
function Lines($Path) {
    if (Test-Path -LiteralPath $Path) {
        $stream = [IO.File]::Open($Path, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite)
        $reader = New-Object IO.StreamReader($stream, [Text.Encoding]::UTF8)
        try { $reader.ReadToEnd() -split '\r?\n' }
        finally { $reader.Dispose() }
    }
}
function Wait-Log($Path, $Line, $Count = 1) {
    [void](Wait-For $Line { @((Lines $Path) | Where-Object { $_ -ceq $Line }).Count -ge $Count })
}
function Start-App($Tag, $Argument) {
    $stdout = Join-Path $Output "$Tag.log"
    $stderr = Join-Path $Output "$Tag-errors.log"
    $process = Start-Process -FilePath $Executable -ArgumentList @($Argument) -PassThru -WindowStyle Hidden -RedirectStandardOutput $stdout -RedirectStandardError $stderr
    try {
        $window = Wait-For 'transfer source' { Top-Window 'Chrovelleaf Transfer Source' }
        $script:target = $null
        if ($Argument -notcontains '--chooser-probe') {
            $script:target = Wait-For 'transfer destination' { Top-Window 'Chrovelleaf Transfer Destination' }
        }
        return $process, $window, $stdout
    } catch {
        $process.Kill()
        throw
    }
}
function Stop-App($Process, $Source, $Target) {
    if (!$Process.HasExited) {
        foreach ($entry in @($Target, $Source)) {
            if (!$entry) { continue }
            try {
                [void][TransferInput]::PostMessage([IntPtr]$entry.Current.NativeWindowHandle, 0x10, [UIntPtr]::Zero, [IntPtr]::Zero)
            } catch [System.Windows.Automation.ElementNotAvailableException] {
                continue
            }
        }
        if (!$Process.WaitForExit(3000)) { $Process.Kill(); $Process.WaitForExit() }
    }
}
function Drag-Files($Sender, $Destination, $LogPath, [bool]$Cancel, [int]$Count) {
    Activate $Sender
    $senderRect = $Sender.Current.BoundingRectangle
    $targetRect = $Destination.Current.BoundingRectangle
    [void][TransferInput]::SetCursorPos([int]($senderRect.Left + 100), [int]($senderRect.Top + 65))
    [TransferInput]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
    try {
        Start-Sleep -Milliseconds 350
        [void][TransferInput]::SetCursorPos([int]($targetRect.Left + 70), [int]($targetRect.Top + 75))
        Wait-Log $LogPath 'winit-hover-path' $Count
        if ($Cancel) { Key 0x1b }
    } finally {
        [TransferInput]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
    }
}
function Test-Ole($Target, $TargetHandle, $Directory, $Log, $File) {
    $senderScript = Join-Path $PSScriptRoot 'transfer-ole-source.ps1'
    $senderArgs = '-NoProfile -ExecutionPolicy Bypass -Sta -File "{0}" -Directory "{1}"' -f $senderScript, $Directory
    $ole = Start-Process -FilePath powershell.exe -ArgumentList $senderArgs -WindowStyle Hidden -PassThru
    try {
        $sender = Wait-For 'OLE source window' { Top-Window 'Chrovelleaf OLE Source' }
        [void][TransferInput]::SetWindowPos($TargetHandle, [IntPtr]::Zero, 150, 180, 0, 0, 0x15)
        Drag-Files $sender $Target $Log $true 1
        Wait-Log $Log 'winit-cancel-path'
        if (@((Lines $Log) -match '^winit-drop-path$').Count -ne 0) { throw 'Canceled OLE drag committed.' }
        $priorHovers = @((Lines $Log) -match '^winit-hover-path$').Count
        Drag-Files $sender $Target $Log $false ($priorHovers + 1)
        Wait-Log $Log 'winit-drop-path' 2
        [void](Wait-For 'one OLE drop batch with both paths' {
            (Lines $Log) | Where-Object { $_ -ceq "drop:0:Copy:Path=$File,Path=Second.txt" -or $_ -ceq "drop:0:Copy:Path=Second.txt,Path=$File" }
        })
    } finally {
        if (!$ole.HasExited) { $ole.Kill(); $ole.WaitForExit() }
    }
    Write-Output 'Windows transfer fixture passed native keyboard and OLE path checks.'
}

[IO.Directory]::CreateDirectory($Output) | Out-Null
$env:TRANSFER_FIXTURE_DIR = $Output
$file = 'Sample ' + [char]0x6587 + '.txt'
$folder = 'Sample folder ' + [char]0x6587
$chooseButton = 'Choose files' + [char]0x2026
try {
    $initialMode = if ($SkipOle) { '--chooser-probe' } else { '--desktop' }
    $app, $source, $log = Start-App 'windows-chooser' $initialMode
    try {
        $targetHandle = if ($target) { [IntPtr]$target.Current.NativeWindowHandle } else { [IntPtr]::Zero }
        $sourceHandle = [IntPtr]$source.Current.NativeWindowHandle
        if (!$OleOnly -and !$SkipOle) {
            Activate $source
            Button $source 'Start transfer'
            Key 0x0d
            Wait-Log $log 'enter:0'
            [void](Wait-For 'destination after Enter' { [TransferInput]::GetForegroundWindow() -eq $targetHandle })
            Key 0x0d
            Wait-Log $log "drop:0:Copy:text=Transfer text,Path=$file"
            Activate $source
            Button $source 'Start transfer'
            Key 0x0d
            Wait-Log $log 'enter:0' 2
            [void](Wait-For 'destination after second Enter' { [TransferInput]::GetForegroundWindow() -eq $targetHandle })
            Key 0x1b
            Wait-Log $log 'cancel'
            [void](Wait-For 'source after Escape' { [TransferInput]::GetForegroundWindow() -eq $sourceHandle })
        }

        $fixtureLine = Wait-For 'fixture directory' { (Lines $log) -match '^fixtures:' | Select-Object -First 1 }
        $directory = $fixtureLine.Substring('fixtures:'.Length)
        if (!$SkipOle) { Test-Ole $target $targetHandle $directory $log $file }
        if ($OleOnly) { return }
        if ($CancelOnly) {
            $dialog = Wait-Dialog $app 'native file dialog'
            Activate $dialog
            Key 0x1b
            Start-Sleep -Milliseconds 250
            $remaining = [TransferInput]::Find('Chrovelleaf Choose Transfer Files')
            if ($remaining -ne [IntPtr]::Zero) {
                [void][TransferInput]::PostMessage($remaining, 0x10, [UIntPtr]::Zero, [IntPtr]::Zero)
            }
            [void](Wait-For 'native file dialog to close' {
                [TransferInput]::Find('Chrovelleaf Choose Transfer Files') -eq [IntPtr]::Zero
            })
            Wait-Log $log 'cancel-chooser'
            Wait-Log $log 'restore-chooser'
            [void](Wait-For 'chooser parent focus' { [TransferInput]::GetForegroundWindow() -eq $sourceHandle })
            Write-Output 'Windows chooser dismissed and returned focus to its parent.'
            return
        }

        if (!$SkipOle) {
            Activate $source
            Button $source $chooseButton
        }
        foreach ($count in 1..2) {
            if (!$SkipOle -or $count -gt 1) { Key 0x0d }
            $dialog = Wait-Dialog $app 'native file dialog'
            Set-FileName $dialog (Join-Path $directory $file)
            Wait-Log $log "selected:$file" $count
            Wait-Log $log 'restore-chooser' $count
            [void](Wait-For 'chooser parent focus' { [TransferInput]::GetForegroundWindow() -eq $sourceHandle })
        }
        Key 0x0d
        $dialog = Wait-Dialog $app 'native file dialog'
        Activate $dialog
        Key 0x1b
        Wait-Log $log 'cancel-chooser'
        Wait-Log $log 'restore-chooser' 3
        if (@((Lines $log) -match '^selected:').Count -ne 2) { throw 'Cancel was reported as a selection.' }
    } finally { Stop-App $app $source $target }

    $app, $source, $log = Start-App 'windows-multiple' @('--chooser-probe','--chooser-multiple')
    try {
        $dialog = Wait-Dialog $app 'multi-file dialog'
        $fixtureLine = (Lines $log) -match '^fixtures:' | Select-Object -First 1
        $directory = $fixtureLine.Substring('fixtures:'.Length)
        Set-FileName $dialog ('"{0}" "{1}"' -f (Join-Path $directory $file), (Join-Path $directory 'Second.txt'))
        [void](Wait-For 'two selected files' {
            (Lines $log) | Where-Object { $_ -ceq "selected:$file,Second.txt" -or $_ -ceq "selected:Second.txt,$file" }
        })
    } finally { Stop-App $app $source $target }

    $app, $source, $log = Start-App 'windows-directory' @('--chooser-probe','--chooser-directory')
    try {
        $dialog = Wait-Dialog $app 'directory dialog'
        $fixtureLine = (Lines $log) -match '^fixtures:' | Select-Object -First 1
        Set-FileName $dialog (Join-Path $fixtureLine.Substring('fixtures:'.Length) $folder)
        Wait-Log $log "selected:$folder"
    } finally { Stop-App $app $source $target }
    Write-Output 'Windows transfer fixture passed native keyboard and chooser checks.'
} finally {
    Remove-Item Env:TRANSFER_FIXTURE_DIR -ErrorAction SilentlyContinue
}
