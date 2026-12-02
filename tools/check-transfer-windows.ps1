[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Executable,
    [Parameter(Mandatory)][string]$Output
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms
Add-Type @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class TransferInput {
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
    $edit = By-Property $Dialog ([System.Windows.Automation.AutomationElement]::AutomationIdProperty) '1148'
    if (!$edit) {
        $edit = By-Property $Dialog ([System.Windows.Automation.AutomationElement]::ControlTypeProperty) ([System.Windows.Automation.ControlType]::Edit)
    }
    if (!$edit) { throw 'No native file name edit was found.' }
    $edit.SetFocus()
    $value = $edit.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
    $value.SetValue($Name)
    Key 0x0d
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
        $script:target = Wait-For 'transfer destination' { Top-Window 'Chrovelleaf Transfer Destination' }
        return $process, $window, $stdout
    } catch {
        $process.Kill()
        throw
    }
}
function Stop-App($Process, $Source, $Target) {
    if (!$Process.HasExited) {
        try {
            foreach ($entry in @($Target, $Source)) {
                $window = $entry.GetCurrentPattern([System.Windows.Automation.WindowPattern]::Pattern)
                $window.Close()
            }
        } catch [System.Windows.Automation.ElementNotAvailableException] {}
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

[IO.Directory]::CreateDirectory($Output) | Out-Null
$env:TRANSFER_FIXTURE_DIR = $Output
$file = 'Sample ' + [char]0x6587 + '.txt'
$folder = 'Sample folder ' + [char]0x6587
$chooseButton = 'Choose files' + [char]0x2026
try {
    $app, $source, $log = Start-App 'windows-chooser' '--desktop'
    try {
        Activate $source
        Button $source 'Start transfer'
        Key 0x0d
        Wait-Log $log 'enter:0'
        $targetHandle = [IntPtr]$target.Current.NativeWindowHandle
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
        $sourceHandle = [IntPtr]$source.Current.NativeWindowHandle
        [void](Wait-For 'source after Escape' { [TransferInput]::GetForegroundWindow() -eq $sourceHandle })

        Button $source $chooseButton
        foreach ($count in 1..2) {
            Key 0x0d
            $dialog = Wait-Dialog $app 'native file dialog'
            Set-FileName $dialog $file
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

        $fixtureLine = (Lines $log) -match '^fixtures:' | Select-Object -First 1
        $directory = $fixtureLine.Substring('fixtures:'.Length)
        $senderScript = Join-Path $PSScriptRoot 'transfer-ole-source.ps1'
        $senderArgs = '-NoProfile -ExecutionPolicy Bypass -Sta -File "{0}" -Directory "{1}"' -f $senderScript, $directory
        $ole = Start-Process -FilePath powershell.exe -ArgumentList $senderArgs -WindowStyle Hidden -PassThru
        try {
            $sender = Wait-For 'OLE source window' { Top-Window 'Chrovelleaf OLE Source' }
            [void][TransferInput]::SetWindowPos($targetHandle, [IntPtr]::Zero, 150, 180, 0, 0, 0x15)
            Drag-Files $sender $target $log $true 1
            Wait-Log $log 'winit-cancel-path'
            if (@((Lines $log) -match '^winit-drop-path$').Count -ne 0) { throw 'Canceled OLE drag committed.' }
            $priorHovers = @((Lines $log) -match '^winit-hover-path$').Count
            Drag-Files $sender $target $log $false ($priorHovers + 1)
            Wait-Log $log 'winit-drop-path' 2
            [void](Wait-For 'one OLE drop batch with both paths' {
                (Lines $log) | Where-Object { $_ -ceq "drop:0:Copy:Path=$file,Path=Second.txt" -or $_ -ceq "drop:0:Copy:Path=Second.txt,Path=$file" }
            })
        } finally {
            if (!$ole.HasExited) { $ole.Kill(); $ole.WaitForExit() }
        }
    } finally { Stop-App $app $source $target }

    $app, $source, $log = Start-App 'windows-multiple' '--chooser-multiple'
    try {
        Activate $source
        Button $source $chooseButton
        Key 0x0d
        $dialog = Wait-Dialog $app 'multi-file dialog'
        Set-FileName $dialog ('"{0}" "Second.txt"' -f $file)
        [void](Wait-For 'two selected files' {
            (Lines $log) | Where-Object { $_ -ceq "selected:$file,Second.txt" -or $_ -ceq "selected:Second.txt,$file" }
        })
    } finally { Stop-App $app $source $target }

    $app, $source, $log = Start-App 'windows-directory' '--chooser-directory'
    try {
        Activate $source
        Button $source $chooseButton
        Key 0x0d
        $dialog = Wait-Dialog $app 'directory dialog'
        Set-FileName $dialog $folder
        Wait-Log $log "selected:$folder"
    } finally { Stop-App $app $source $target }
    Write-Output 'Windows transfer fixture passed native keyboard and chooser checks.'
} finally {
    Remove-Item Env:TRANSFER_FIXTURE_DIR -ErrorAction SilentlyContinue
}
