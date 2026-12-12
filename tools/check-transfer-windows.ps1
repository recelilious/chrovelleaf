[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Executable,
    [Parameter(Mandatory)][string]$Output,
    [switch]$OleOnly,
    [switch]$SkipOle,
    [switch]$CancelOnly,
    [switch]$AcceptOnly,
    [switch]$FocusOnly,
    [switch]$SourceOnly,
    [switch]$TargetOnly,
    [ValidateSet('Baseline','Candidate')][string]$TextTargetStage,
    [ValidateSet(1,2)][int]$TargetScale = 1
)
$ErrorActionPreference = 'Stop'
if ($CancelOnly -or $AcceptOnly) { $SkipOle = $true }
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
    [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint processId);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern void keybd_event(byte key, byte scan, int flags, UIntPtr extra);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [StructLayout(LayoutKind.Sequential)] public struct Point { public int x, y; }
    [DllImport("user32.dll")] private static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")] private static extern IntPtr GetAncestor(IntPtr window, uint flags);
    [DllImport("user32.dll")] private static extern bool ClientToScreen(IntPtr window, ref Point point);
    [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr window);
    [DllImport("user32.dll")] private static extern IntPtr GetDC(IntPtr window);
    [DllImport("user32.dll")] private static extern int ReleaseDC(IntPtr window, IntPtr dc);
    [DllImport("gdi32.dll")] private static extern bool BitBlt(IntPtr dest, int x, int y, int width, int height,
        IntPtr source, int sourceX, int sourceY, uint mode);
    [DllImport("user32.dll")] public static extern void mouse_event(int flags, int dx, int dy, int data, UIntPtr extra);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int w, int h, uint flags);
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hwnd, uint message, UIntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr SendMessageTimeout(IntPtr hwnd, uint message, UIntPtr wParam, string text, uint flags, uint timeout, out UIntPtr result);

    public static bool SetEditText(IntPtr hwnd, string text) {
        UIntPtr accepted;
        return SendMessageTimeout(hwnd, 0x0c, UIntPtr.Zero, text, 2, 2000, out accepted) != IntPtr.Zero
            && accepted != UIntPtr.Zero;
    }

    public static bool MoveOnto(IntPtr hwnd, int x, int y) {
        var hit = GetAncestor(WindowFromPoint(new Point { x = x, y = y }), 2);
        return hit == hwnd && SetCursorPos(x, y);
    }

    public static Point ClientPoint(IntPtr window, int x, int y) {
        var point = new Point { x = x, y = y };
        if (!ClientToScreen(window, ref point)) throw new InvalidOperationException("Invalid client coordinates");
        return point;
    }

    public static bool CaptureLayered(IntPtr dest, int x, int y, int width, int height) {
        IntPtr screen = GetDC(IntPtr.Zero);
        if (screen == IntPtr.Zero) return false;
        try { return BitBlt(dest, 0, 0, width, height, screen, x, y, 0x40cc0020); }
        finally { ReleaseDC(IntPtr.Zero, screen); }
    }

    public static IntPtr Find(string title, uint pid) {
        IntPtr match = IntPtr.Zero;
        EnumWindows((window, arg) => {
            uint owner;
            GetWindowThreadProcessId(window, out owner);
            if (pid != 0 && owner != pid) return true;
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
function Top-Window($Name, [uint32]$PidFilter = 0) {
    if ($Name -in @('Chrovelleaf Transfer Source', 'Chrovelleaf Transfer Destination')) {
        $root = [System.Windows.Automation.AutomationElement]::RootElement
        $condition = New-Object System.Windows.Automation.PropertyCondition(
            [System.Windows.Automation.AutomationElement]::NameProperty, $Name)
        $window = $root.FindFirst([System.Windows.Automation.TreeScope]::Children, $condition)
        if ($window -and (!$PidFilter -or $window.Current.ProcessId -eq $PidFilter)) { return $window }
    }
    $handle = [TransferInput]::Find($Name, $PidFilter)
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
    $edit = Dialog-Control $Dialog '1148' ([System.Windows.Automation.ControlType]::Edit)
    if (!$edit) { throw 'No enabled native file name edit was found.' }
    $valuePattern = $edit.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
    try { $valuePattern.SetValue($Name) }
    catch {
        $handle = [IntPtr]$edit.Current.NativeWindowHandle
        if ($handle -eq [IntPtr]::Zero -or ![TransferInput]::SetEditText($handle, $Name)) { throw }
    }
    if ($valuePattern.Current.Value -cne $Name) {
        throw 'The native file name field did not accept the fixture path.'
    }
    Confirm-Selection $Dialog
}
function Confirm-Selection($Dialog) {
    $accept = Dialog-Control $Dialog '1' ([System.Windows.Automation.ControlType]::Button)
    $invoke = $null
    if ($accept -and $accept.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$invoke)) {
        $invoke.Invoke()
    } elseif (![TransferInput]::PostMessage([IntPtr]$Dialog.Current.NativeWindowHandle, 0x111, [UIntPtr]::new(1), [IntPtr]::Zero)) {
        throw 'Could not submit the fixture chooser.'
    }
}
function Dialog-Control($Dialog, $Id, $Type, [switch]$ByName) {
    $property = if ($ByName) { [System.Windows.Automation.AutomationElement]::NameProperty }
        else { [System.Windows.Automation.AutomationElement]::AutomationIdProperty }
    $idCondition = New-Object System.Windows.Automation.PropertyCondition(
        $property, $Id)
    $typeCondition = New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::ControlTypeProperty, $Type)
    $conditions = [System.Windows.Automation.Condition[]]@($idCondition, $typeCondition)
    $condition = [System.Windows.Automation.AndCondition]::new($conditions)
    $Dialog.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $condition)
}
function Wait-Dialog($Process, $Label) {
    try { Wait-For $Label { Top-Window 'Chrovelleaf Choose Transfer Files' $Process.Id } }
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
function Assert-ChooserTrace($Path, [string[]]$Expected) {
    $events = (Lines $Path) | Where-Object { $_ -match '^(choose:|restore-chooser$|selected:|cancel-chooser$)' }
    if (($events -join [char]10) -cne ($Expected -join [char]10)) {
        throw "Unexpected chooser events: $($events -join ', ')"
    }
}
function Start-App($Tag, $Argument) {
    $stdout = Join-Path $Output "$Tag.log"
    $stderr = Join-Path $Output "$Tag-errors.log"
    $process = Start-Process -FilePath $Executable -ArgumentList @($Argument) -PassThru -WindowStyle Hidden -RedirectStandardOutput $stdout -RedirectStandardError $stderr
    try {
        $window = Wait-For 'transfer source' { Top-Window 'Chrovelleaf Transfer Source' $process.Id }
        $script:target = $null
        if ($Argument -notcontains '--chooser-probe' -and $Argument -notcontains '--chooser-focus') {
            $script:target = Wait-For 'transfer destination' { Top-Window 'Chrovelleaf Transfer Destination' $process.Id }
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
function Wait-ChooserFocus($App, $Source, $Button, $Outcome) {
    $handle = [IntPtr]$Source.Current.NativeWindowHandle
    $state = @{}
    try {
        [void](Wait-For "foreground and UIA focus $Outcome" {
            $state.foreground = [TransferInput]::GetForegroundWindow() -eq $handle
            try {
                $focused = [System.Windows.Automation.AutomationElement]::FocusedElement
                $state.element = if ($focused -and $focused.Current.ProcessId -eq $App.Id) {
                    $focused.Current.Name
                }
                $state.uia = $state.element -ceq $Button -and $focused.Current.HasKeyboardFocus
            } catch [System.Windows.Automation.ElementNotAvailableException] {
                $state.element = $null
                $state.uia = $false
            }
            $state.foreground -and $state.uia
        })
    } finally {
        Write-Host ("{0} foreground-parent={1} focused-element={2} keyboard-focus={3}" -f `
            $Outcome, $state.foreground, $state.element, $state.uia)
    }
}
function Test-ChooserFocus($Button, $File) {
    $app, $source, $log = Start-App 'windows-focus' '--chooser-focus'
    try {
        Activate $source
        Button $source $Button
        Wait-ChooserFocus $app $source $Button 'before native open'
        Key 0x0d
        $dialog = Wait-Dialog $app 'visible native chooser opened by Enter'
        $dialogHandle = [IntPtr]$dialog.Current.NativeWindowHandle
        [void](Wait-For 'native chooser foreground before cancellation' { [TransferInput]::GetForegroundWindow() -eq $dialogHandle })
        Key 0x1b
        Wait-Log $log 'cancel-chooser'
        Wait-ChooserFocus $app $source $Button 'after cancellation'

        Key 0x0d
        Wait-Log $log 'choose:2'
        $dialog = Wait-Dialog $app 'native chooser reopened by the first key after cancellation'
        $dialogHandle = [IntPtr]$dialog.Current.NativeWindowHandle
        [void](Wait-For 'native chooser foreground before selection' { [TransferInput]::GetForegroundWindow() -eq $dialogHandle })
        $fixtures = (Lines $log) -match '^fixtures:' | Select-Object -First 1
        Set-FileName $dialog (Join-Path $fixtures.Substring('fixtures:'.Length) $File)
        Wait-Log $log "selected:$File"
        Wait-ChooserFocus $app $source $Button 'after selection'

        Key 0x0d
        Wait-Log $log 'choose:3'
        $dialog = Wait-Dialog $app 'native chooser reopened by the first key after selection'
        Assert-ChooserTrace $log @('choose:1','restore-chooser','cancel-chooser',
            'choose:2','restore-chooser',"selected:$File",'choose:3')
        [void][TransferInput]::PostMessage([IntPtr]$dialog.Current.NativeWindowHandle, 0x10, [UIntPtr]::Zero, [IntPtr]::Zero)
        Wait-Log $log 'cancel-chooser' 2
        Write-Output 'The first foreground Enter after each completion reopened the native picker from the focused trigger.'
    } finally { Stop-App $app $source $null }
}

function Capture-Patch($Point, $Path) {
    $bitmap = [Drawing.Bitmap]::new(90, 20)
    $graphics = [Drawing.Graphics]::FromImage($bitmap)
    try {
        $dc = $graphics.GetHdc()
        try {
            if (![TransferInput]::CaptureLayered($dc, ($Point.x + 74), ($Point.y + 2), $bitmap.Width, $bitmap.Height)) {
                throw 'Could not capture the fixture target with layered windows.'
            }
        } finally { $graphics.ReleaseHdc($dc) }
        $bitmap.Save($Path)
    } finally { $graphics.Dispose(); $bitmap.Dispose() }
}

function Assert-PreviewPatch($BeforePath, $DragPath) {
    $before = [Drawing.Bitmap]::new($BeforePath)
    $during = [Drawing.Bitmap]::new($DragPath)
    try {
        $changed = 0
        $card = 0
        $badge = 0
        for ($y = 0; $y -lt $before.Height; $y++) {
            for ($x = 0; $x -lt $before.Width; $x++) {
                $pixel = $during.GetPixel($x, $y)
                if ($before.GetPixel($x, $y) -eq $pixel) { continue }
                $changed++
                if ($pixel.R -ge 160 -and $pixel.G -ge 160 -and $pixel.B -ge 160) { $card++ }
                if ($pixel.B -ge 130 -and $pixel.B -gt $pixel.G + 30 -and $pixel.B -gt $pixel.R + 50) { $badge++ }
            }
        }
        if ($card -lt 400 -or $badge -lt 20) {
            throw "Native target capture missed the preview card or badge (card=$card badge=$badge)."
        }
        Write-Output "Native drag preview changed $changed of 1800 pixels (card=$card badge=$badge) beyond the pointer glyph."
    } finally { $during.Dispose(); $before.Dispose() }
}

function Test-NativeSource($File) {
    Add-Type -AssemblyName System.Drawing
    $sourceLog = Join-Path $Output 'native-source.log'
    $targetLog = Join-Path $Output 'native-target.log'
    $targetScript = Join-Path $PSScriptRoot 'native-drag-target.ps1'
    $receiver = Start-Process powershell.exe -ArgumentList ('-NoProfile -ExecutionPolicy Bypass -Sta -File "{0}"' -f $targetScript) `
        -PassThru -WindowStyle Hidden -RedirectStandardOutput $targetLog -RedirectStandardError (Join-Path $Output 'native-target-errors.log')
    $sender = $null
    try {
        $sender = Start-Process $Executable -ArgumentList '--native-drag-source' -PassThru -WindowStyle Hidden `
            -RedirectStandardOutput $sourceLog -RedirectStandardError (Join-Path $Output 'native-source-errors.log')
        $source = Wait-For 'native drag source window' { Top-Window 'Chrovelleaf Native Drag Source' $sender.Id }
        $target = Wait-For 'native drop target window' { Top-Window 'Chrovelleaf Native Drop Target' $receiver.Id }
        Wait-Log $targetLog 'native-target-ready'
        $sourceHandle = [IntPtr]$source.Current.NativeWindowHandle
        $targetHandle = [IntPtr]$target.Current.NativeWindowHandle
        if (![TransferInput]::SetWindowPos($sourceHandle, [IntPtr]::new(-1), 680, 110, 0, 0, 0x11)) {
            throw 'Could not position the source preview window.'
        }
        $press = [TransferInput]::ClientPoint($sourceHandle, 42, 36)
        $move = [TransferInput]::ClientPoint($sourceHandle, 68, 36)
        $accept = [TransferInput]::ClientPoint($targetHandle, 125, 87)
        $reject = [TransferInput]::ClientPoint($targetHandle, 415, 87)
        $before = Join-Path $Output 'target-before.png'
        $overlay = Join-Path $Output 'target-preview.png'
        Capture-Patch $accept $before
        $attempt = 0
        foreach ($case in 'Escape','Reject','Copy','Link') {
            $attempt++
            if (![TransferInput]::MoveOnto($sourceHandle, $press.x, $press.y)) { throw 'Drag source is obscured.' }
            [TransferInput]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
            try {
                if (![TransferInput]::MoveOnto($sourceHandle, $move.x, $move.y)) { throw 'Drag source movement failed.' }
                [void](Wait-For 'native source drag start' { @((Lines $sourceLog) -match '^native-source-start:').Count -ge $attempt })
                $effect = switch ($case) { 'Reject' { 0 }; 'Link' { 4 }; default { 1 } }
                $effectCount = @((Lines $targetLog) -ceq "native-target-effect:$effect").Count + 1
                $point = if ($case -eq 'Reject') { $reject } else { $accept }
                if ($case -eq 'Link') {
                    [TransferInput]::keybd_event(0x11, 0, 0, [UIntPtr]::Zero)
                    [TransferInput]::keybd_event(0x10, 0, 0, [UIntPtr]::Zero)
                }
                if (![TransferInput]::MoveOnto($targetHandle, $point.x, $point.y)) { throw 'Native drop target is obscured.' }
                Wait-Log $targetLog "native-target-effect:$effect" $effectCount
                if ($case -eq 'Escape') { Key 0x1b }
                if ($case -eq 'Copy') {
                    Start-Sleep -Milliseconds 250
                    Capture-Patch $accept $overlay
                }
            } finally {
                [TransferInput]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
                if ($case -eq 'Link') {
                    [TransferInput]::keybd_event(0x10, 0, 2, [UIntPtr]::Zero)
                    [TransferInput]::keybd_event(0x11, 0, 2, [UIntPtr]::Zero)
                }
            }
            $completed = if ($case -in 'Escape','Reject') { 'Canceled' } else { "Dropped with $case" }
            $count = if ($case -eq 'Reject') { 2 } else { 1 }
            Wait-Log $sourceLog "native-source-result:$completed" $count
            if ($case -in 'Escape','Reject' -and @((Lines $targetLog) -match '^native-target-drop:').Count) {
                throw "The native drop target committed a $case drag."
            }
        }
        $fixture = ((Lines $sourceLog) -match '^native-source-fixtures:' | Select-Object -First 1)
        $outcomes = @((Lines $sourceLog) -match '^native-source-result:')
        $expected = @('native-source-result:Canceled', 'native-source-result:Canceled',
            'native-source-result:Dropped with Copy', 'native-source-result:Dropped with Link')
        if (($outcomes -join [char]10) -cne ($expected -join [char]10)) {
            throw 'The native source did not report exactly one result for each gesture.'
        }
        $parent = $fixture.Substring('native-source-fixtures:'.Length)
        $files = @((Join-Path $parent $File), (Join-Path $parent 'Second.txt')) | ForEach-Object { [IO.Path]::GetFullPath($_) }
        $drops = @((Lines $targetLog) -match '^native-target-drop:')
        if ($drops.Count -ne 2) { throw 'Expected exactly two drops at the cross-process target.' }
        foreach ($index in 0..1) {
            $effect = @(1,4)[$index]
            $prefix = "native-target-drop:${effect}:Chrovelleaf native drag " + [char]0x6587 + ':'
            if (!$drops[$index].StartsWith($prefix)) { throw 'Unexpected native text or drop effect.' }
            $actual = $drops[$index].Substring($prefix.Length).Split('|') | ForEach-Object { [IO.Path]::GetFullPath($_) }
            if (($actual -join '|') -cne ($files -join '|')) { throw 'Unexpected native file-drop paths.' }
        }
        Assert-PreviewPatch $before $overlay
        Write-Output 'Windows native source passed Escape, target rejection, Copy and Link with typed text and two paths.'
    } finally {
        if ($sender) { Stop-App $sender $source $null }
        Stop-App $receiver $target $null
    }
}
function Drag-Files($Sender, $Destination, $LogPath, $SourceLog, [bool]$Cancel, [int]$Count, [int]$Attempt) {
    $senderRect = $Sender.Current.BoundingRectangle
    $targetRect = $Destination.Current.BoundingRectangle
    $senderHandle = [IntPtr]$Sender.Current.NativeWindowHandle
    $targetHandle = [IntPtr]$Destination.Current.NativeWindowHandle
    $sourceX = [int]($senderRect.Left + $senderRect.Width / 2)
    $sourceY = [int]($senderRect.Top + $senderRect.Height * 0.7)
    $targetX = [int]($targetRect.Left + 70)
    $targetY = [int]($targetRect.Top + 75)
    if (![TransferInput]::MoveOnto($senderHandle, $sourceX, $sourceY)) {
        throw 'The fixture OLE source is obscured or the desktop pointer is unavailable.'
    }
    [TransferInput]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
    try {
        Wait-Log $SourceLog 'ole-source-mousedown' $Attempt
        if (![TransferInput]::MoveOnto($targetHandle, $targetX, $targetY)) {
            throw 'The fixture OLE destination is obscured or the desktop pointer is unavailable.'
        }
        Wait-Log $LogPath 'winit-hover-path' $Count
        if ($Cancel -and ![TransferInput]::MoveOnto($senderHandle, $sourceX, $sourceY)) {
            throw 'Could not move the fixture drag away from the destination.'
        }
    } finally {
        [TransferInput]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
    }
}
function Test-Ole($Target, $TargetHandle, $Directory, $Log, $File) {
    $before = @(Lines $Log | Where-Object { $_ }).Count
    $senderScript = Join-Path $PSScriptRoot 'transfer-ole-source.ps1'
    $senderArgs = '-NoProfile -ExecutionPolicy Bypass -Sta -File "{0}" -Directory "{1}"' -f $senderScript, $Directory
    $sourceLog = Join-Path $Output 'ole-source.log'
    $sourceErrors = Join-Path $Output 'ole-source-errors.log'
    $ole = Start-Process -FilePath powershell.exe -ArgumentList $senderArgs -WindowStyle Hidden -PassThru -RedirectStandardOutput $sourceLog -RedirectStandardError $sourceErrors
    try {
        $sender = Wait-For 'OLE source window' { Top-Window 'Chrovelleaf OLE Source' $ole.Id }
        if (![TransferInput]::SetWindowPos($TargetHandle, [IntPtr]::new(-1), 150, 180, 0, 0, 0x11)) {
            throw 'Could not position the fixture OLE destination.'
        }
        Drag-Files $sender $Target $Log $sourceLog $true 1 1
        Wait-Log $Log 'winit-cancel-path'
        if (@((Lines $Log | Select-Object -Skip $before) -match '^winit-drop-path$').Count -ne 0) {
            throw 'Canceled OLE drag committed.'
        }
        $priorHovers = @((Lines $Log) -match '^winit-hover-path$').Count
        Drag-Files $sender $Target $Log $sourceLog $false ($priorHovers + 1) 2
        Wait-Log $Log 'winit-drop-path' 2
        [void](Wait-For 'one OLE drop batch with both paths' {
            (Lines $Log) | Where-Object { $_ -ceq "drop:0:Copy:Path=$File,Path=Second.txt" -or $_ -ceq "drop:0:Copy:Path=Second.txt,Path=$File" }
        })
        $transport = (Lines $Log) | Select-Object -Skip $before |
            Where-Object { $_ -match '^(enter:0|exit:0|winit-cancel-path|winit-drop-path|drop:0:)' }
        if (@($transport -ceq 'enter:0').Count -ne 2 -or @($transport -ceq 'exit:0').Count -ne 2 -or
            @($transport -ceq 'winit-cancel-path').Count -ne 1 -or @($transport -ceq 'winit-drop-path').Count -ne 2 -or
            @($transport -match '^drop:0:Copy:Path=').Count -ne 1) {
            throw "Unexpected OLE callback counts: $($transport -join ', ')"
        }
    } finally {
        if (!$ole.HasExited) { $ole.Kill(); $ole.WaitForExit() }
    }
    Write-Output 'Windows transfer fixture passed native OLE hover, cancellation and two-path delivery.'
}

function Test-PreciseTarget($File) {
    $targetTitle = 'Chrovelleaf Windows File Drop'
    $sourceTitle = 'Chrovelleaf OLE Source'
    $previousScale = $env:SLINT_SCALE_FACTOR
    try {
        $env:SLINT_SCALE_FACTOR = [string]$TargetScale
        foreach ($mode in 'enabled', 'disabled') {
            $targetLog = Join-Path $Output "$mode-target.log"
            $sourceLog = Join-Path $Output "$mode-source.log"
            $arguments = @('--windows-drop-target')
            if ($mode -eq 'disabled') { $arguments += '--disable-right' }
            $receiver = Start-Process $Executable -ArgumentList $arguments -PassThru -WindowStyle Hidden `
                -RedirectStandardOutput $targetLog -RedirectStandardError (Join-Path $Output "$mode-target-errors.log")
            $sender = $target = $source = $null
            try {
                $target = Wait-For 'precise OLE target' { Top-Window $targetTitle $receiver.Id }
                Wait-Log $targetLog "target-ready:scale=$TargetScale"
                $targetHandle = [IntPtr]$target.Current.NativeWindowHandle
                if (![TransferInput]::SetWindowPos($targetHandle, [IntPtr]::new(-1), 120, 180, 0, 0, 0x11)) {
                    throw 'Could not position the file drop target.'
                }
                $nativeDpi = [TransferInput]::GetDpiForWindow($targetHandle)
                if (!$nativeDpi) { throw 'Could not read the Win32 window DPI.' }
                $directory = ((Lines $targetLog) -match '^target-fixtures:' | Select-Object -First 1).Substring('target-fixtures:'.Length)
                $peer = Join-Path $PSScriptRoot 'transfer-ole-source.ps1'
                $command = '-NoProfile -ExecutionPolicy Bypass -Sta -File "{0}" -Directory "{1}"' -f $peer, $directory
                $sender = Start-Process powershell.exe -ArgumentList $command -PassThru -WindowStyle Hidden `
                    -RedirectStandardOutput $sourceLog -RedirectStandardError (Join-Path $Output "$mode-source-errors.log")
                $source = Wait-For 'external file sender' { Top-Window $sourceTitle $sender.Id }
                Wait-Log $sourceLog 'ole-source-ready'
                $sourceHandle = [IntPtr]$source.Current.NativeWindowHandle
                $sourcePoint = [TransferInput]::ClientPoint($sourceHandle, 120, 65)
                $points = @{
                    left = [TransferInput]::ClientPoint($targetHandle, (60 * $TargetScale), (60 * $TargetScale));
                    inner = [TransferInput]::ClientPoint($targetHandle, (80 * $TargetScale), (65 * $TargetScale));
                    right = [TransferInput]::ClientPoint($targetHandle, (210 * $TargetScale), (70 * $TargetScale));
                    outside = [TransferInput]::ClientPoint($targetHandle, (330 * $TargetScale), (80 * $TargetScale));
                }
                $routes = if ($mode -eq 'enabled') { @('right','left','outside') } else { @('right') }
                $attempt = 0
                foreach ($destination in $routes) {
                    $attempt++
                    $accept = $mode -eq 'enabled' -and $destination -ne 'outside'
                    $start = if ($destination -eq 'left') { 'right' } else { 'left' }
                    $startZone = if ($start -eq 'left') { 0 } else { 1 }
                    $entered = @((Lines $targetLog) -match "^target-enter:${startZone}:").Count
                    $point = $points[$destination]
                    $effectLine = "ole-source-feedback:Copy:$($point.x),$($point.y)"
                    $feedbackCount = @((Lines $sourceLog) -ceq $effectLine).Count
                    if (![TransferInput]::MoveOnto($sourceHandle, $sourcePoint.x, $sourcePoint.y)) { throw 'File sender is obscured.' }
                    [TransferInput]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
                    try {
                        Wait-Log $sourceLog 'ole-source-mousedown' $attempt
                        $point = $points[$start]
                        if (![TransferInput]::MoveOnto($targetHandle, $point.x, $point.y)) { throw 'Drop target is obscured.' }
                        [void](Wait-For 'start zone' { @((Lines $targetLog) -match "^target-enter:${startZone}:").Count -gt $entered })
                        if ($mode -eq 'enabled' -and $attempt -eq 1) {
                            $inner = $points.inner
                            if (![TransferInput]::MoveOnto($targetHandle, $inner.x, $inner.y)) { throw 'Left zone is obscured.' }
                            $scaled = '{0},{1}' -f (80 * $TargetScale), (65 * $TargetScale)
                            Wait-Log $targetLog "target-motion:0:${scaled}:80,65:60,40"
                        }
                        $point = $points[$destination]
                        if (![TransferInput]::MoveOnto($targetHandle, $point.x, $point.y)) { throw 'Release point is obscured.' }
                        if ($accept) {
                            $zone = 1 - $startZone
                            $logical = if ($zone) { '210,70:45,45' } else { '60,60:40,35' }
                            $physical = if ($zone) { "$(210 * $TargetScale),$(70 * $TargetScale)" } else { "$(60 * $TargetScale),$(60 * $TargetScale)" }
                            Wait-Log $targetLog "target-enter:${zone}:${physical}:$logical"
                            Wait-Log $sourceLog $effectLine ($feedbackCount + 1)
                        } else {
                            $count = if ($mode -eq 'enabled') { 3 } else { 1 }
                            Wait-Log $targetLog "target-exit:$startZone" $count
                        }
                        $cursor = [System.Windows.Forms.Cursor]::Position
                        if ($cursor.X -ne $point.x -or $cursor.Y -ne $point.y) {
                            throw 'The pointer left the intended release point.'
                        }
                    } finally { [TransferInput]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero) }
                    $result = Wait-For 'OLE source completion' {
                        (Lines $sourceLog) -match '^ole-source-result:' | Select-Object -Skip ($attempt - 1) -First 1
                    }
                    if ($accept) {
                        if ($result -cne 'ole-source-result:Copy') {
                            throw "A valid release reported $result."
                        }
                        Wait-Log $targetLog "target-release:${zone}:${physical}:$logical"
                        Wait-Log $targetLog "target-drop:${zone}:Copy:$File|Second.txt"
                    }
                }
                $left = '{0},{1}:60,60:40,35' -f (60 * $TargetScale), (60 * $TargetScale)
                $inner = '{0},{1}:80,65:60,40' -f (80 * $TargetScale), (65 * $TargetScale)
                $right = '{0},{1}:210,70:45,45' -f (210 * $TargetScale), (70 * $TargetScale)
                $expected = @("target-enter:0:$left", 'target-exit:0')
                if ($mode -eq 'enabled') {
                    $expected = @(
                        "target-enter:0:$left", "target-motion:0:$inner", 'target-exit:0',
                        "target-enter:1:$right", "target-release:1:$right", "target-drop:1:Copy:$File|Second.txt", 'target-exit:1',
                        "target-enter:1:$right", 'target-exit:1',
                        "target-enter:0:$left", "target-release:0:$left", "target-drop:0:Copy:$File|Second.txt", 'target-exit:0',
                        "target-enter:0:$left", 'target-exit:0'
                    )
                }
                $events = (Lines $targetLog) -match '^target-(enter|motion|exit|release|drop):'
                if (($events -join "`n") -cne ($expected -join "`n")) {
                    throw "Unexpected $mode target events: $($events -join ', ')"
                }
                Write-Output "Native OLE $mode target passed at Win32 DPI $nativeDpi, Slint scale $TargetScale."
            } finally {
                if ($sender) { Stop-App $sender $source $null }
                Stop-App $receiver $target $null
            }
        }
    } finally { $env:SLINT_SCALE_FACTOR = $previousScale }
}

function Test-TextTarget($File) {
    $candidate = $TextTargetStage -eq 'Candidate'
    $cases = if (!$candidate) {
        @(
            @{name='text-file-only'; offer='Text'; points=@('left'); effect='None'},
            @{name='empty-text-file-only'; offer='EmptyText'; points=@('left'); effect='None'}
        )
    } else {
        @(
            @{name='text-cross'; offer='Text'; points=@('left','inner','right'); effect='Copy'; data='text'},
            @{name='empty-text'; offer='EmptyText'; points=@('left'); effect='Copy'; data='text'},
            @{name='text-cancel'; offer='Text'; points=@('left'); effect='None'; cancel=$true},
            @{name='text-outside'; offer='Text'; points=@('left','outside'); effect='None'},
            @{name='mixed-text'; offer='Mixed'; points=@('left'); effect='Copy'; data='text'},
            @{name='mixed-files'; offer='Mixed'; points=@('left','right'); effect='Copy'; data='files'},
            @{name='text-disabled'; offer='Text'; points=@('left','right'); effect='None'; disabled=$true},
            @{name='files-in-text-mode'; offer='Files'; points=@('right','left','right'); effect='Copy'; data='files'}
        )
    }
    $coordinates = @{
        left=@{zone=0; x=60; y=60; local='40,35'}; inner=@{zone=0; x=80; y=65; local='60,40'};
        right=@{zone=1; x=210; y=70; local='45,45'}; outside=@{zone=-1; x=330; y=80}
    }
    $text = "OLE $([char]0x6587) $([char]::ConvertFromUtf32(0x1F9EA)) e$([char]0x0301)`r`nsecond line"
    $hex = [BitConverter]::ToString([Text.Encoding]::UTF8.GetBytes($text)).Replace('-', '').ToLowerInvariant()
    $peer = Join-Path $PSScriptRoot 'transfer-ole-source.ps1'
    $previousScale = $env:SLINT_SCALE_FACTOR
    $traces = [System.Collections.Generic.List[object]]::new()
    try {
        $env:SLINT_SCALE_FACTOR = [string]$TargetScale
        foreach ($case in $cases) {
            $name = $case.name
            $offeredHex = if ($case.offer -eq 'EmptyText') { '' } else { $hex }
            $targetLog = Join-Path $Output "$name-target.log"
            $sourceLog = Join-Path $Output "$name-source.log"
            $arguments = @('--windows-drop-target')
            if ($candidate) { $arguments += '--accept-text' }
            if ($case.disabled) { $arguments += '--disable-right' }
            $receiver = Start-Process $Executable -ArgumentList $arguments -PassThru -WindowStyle Hidden `
                -RedirectStandardOutput $targetLog -RedirectStandardError (Join-Path $Output "$name-target-errors.log")
            $sender = $target = $source = $null
            try {
                $target = Wait-For 'precise OLE target' { Top-Window 'Chrovelleaf Windows File Drop' $receiver.Id }
                Wait-Log $targetLog "target-ready:scale=$TargetScale"
                $targetHandle = [IntPtr]$target.Current.NativeWindowHandle
                if (![TransferInput]::SetWindowPos($targetHandle, [IntPtr]::new(-1), 120, 180, 0, 0, 0x11)) {
                    throw 'Could not position the drop target.'
                }
                $dpi = [TransferInput]::GetDpiForWindow($targetHandle)
                if (!$dpi) { throw 'Could not read the Win32 window DPI.' }
                $directory = ((Lines $targetLog) -match '^target-fixtures:' | Select-Object -First 1).Substring('target-fixtures:'.Length)
                $paths = @((Join-Path $directory $File), (Join-Path $directory 'Second.txt'))
                $initialHashes = @(Get-FileHash -Algorithm SHA256 -LiteralPath $paths | ForEach-Object { $_.Hash.ToLowerInvariant() })
                $command = '-NoProfile -ExecutionPolicy Bypass -Sta -File "{0}" -Directory "{1}" -Offer {2}' -f $peer, $directory, $case.offer
                $sender = Start-Process powershell.exe -ArgumentList $command -PassThru -WindowStyle Hidden `
                    -RedirectStandardOutput $sourceLog -RedirectStandardError (Join-Path $Output "$name-source-errors.log")
                $source = Wait-For 'independent OLE source' { Top-Window 'Chrovelleaf OLE Source' $sender.Id }
                $sourceHandle = [IntPtr]$source.Current.NativeWindowHandle
                Wait-Log $sourceLog 'ole-source-ready'
                Wait-Log $sourceLog "ole-source-process:$($sender.Id):$($case.offer)"
                if ($case.offer -ne 'Files') { Wait-Log $sourceLog "ole-source-text:$offeredHex" }
                $sourcePoint = [TransferInput]::ClientPoint($sourceHandle, 120, 65)
                if (![TransferInput]::MoveOnto($sourceHandle, $sourcePoint.x, $sourcePoint.y)) { throw 'OLE source is obscured.' }

                $expected = [System.Collections.Generic.List[string]]::new()
                $route = [System.Collections.Generic.List[object]]::new()
                $feedbackCounts = @{}
                $hover = -1
                $addEvent = {
                    param([string]$line)
                    $expected.Add($line)
                    Wait-Log $targetLog $line @($expected | Where-Object { $_ -ceq $line }).Count
                }
                [TransferInput]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
                try {
                    Wait-Log $sourceLog 'ole-source-mousedown'
                    if ($case.offer -ne 'Files') { Wait-Log $sourceLog 'ole-source-format:UnicodeText' }
                    foreach ($stop in $case.points) {
                        $where = $coordinates[$stop]
                        $zone = $where.zone
                        $physical = @{x=$where.x * $TargetScale; y=$where.y * $TargetScale}
                        $point = [TransferInput]::ClientPoint($targetHandle, $physical.x, $physical.y)
                        if (![TransferInput]::MoveOnto($targetHandle, $point.x, $point.y)) { throw "$name $stop is obscured." }
                        $eligible = $candidate -and $zone -ge 0 -and !($case.disabled -and $zone -eq 1) -and !($case.offer -eq 'Files' -and $zone -eq 0)
                        $position = '{0},{1}:{2},{3}:{4}' -f $physical.x,$physical.y,$where.x,$where.y,$where.local
                        if ($hover -ge 0 -and (!$eligible -or $zone -ne $hover)) {
                            & $addEvent "target-exit:$hover"
                            $hover = -1
                        }
                        if ($eligible) {
                            $kind = if ($zone -eq $hover) {'motion'} else {'enter'}
                            & $addEvent "target-${kind}:${zone}:$position"
                            $effect = 'Copy'
                            $hover = $zone
                        } else {
                            $effect = 'None'
                        }
                        $observedEffect = Wait-For "$name $stop source feedback" {
                            # The WinForms FileDrop source can report Copy after the target has cleared hover.
                            $effects = if (!$eligible -and $case.offer -eq 'Files') { @('None','Copy') } else { @($effect) }
                            foreach ($reported in $effects) {
                                $line = "ole-source-feedback:${reported}:$($point.x),$($point.y)"
                                if (@((Lines $sourceLog) -ceq $line).Count -gt [int]$feedbackCounts[$line]) {
                                    return $reported
                                }
                            }
                        }
                        $feedback = "ole-source-feedback:${observedEffect}:$($point.x),$($point.y)"
                        $feedbackCounts[$feedback]++
                        $route.Add(@{location=$stop; screen=@($point.x,$point.y); eligible=$eligible; source_feedback=$observedEffect})
                    }
                    if ($case.cancel) {
                        Key 0x1b
                        Wait-Log $sourceLog 'ole-source-result:None'
                        $expected.Add("target-exit:$hover")
                        $hover = -1
                    }
                    $cursor = [System.Windows.Forms.Cursor]::Position
                    if ($cursor.X -ne $point.x -or $cursor.Y -ne $point.y) { throw 'The pointer left the intended release point.' }
                } finally { [TransferInput]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero) }

                Wait-Log $sourceLog "ole-source-result:$($case.effect)"
                if ($case.effect -eq 'Copy') {
                    $expected.Add("target-release:${zone}:$position")
                    $expected.Add($(if ($case.data -eq 'text') { "target-drop:${zone}:Copy:Text:$offeredHex" }
                                     else { "target-drop:${zone}:Copy:$File|Second.txt" }))
                    $expected.Add("target-exit:$zone")
                }
                foreach ($line in $expected) { Wait-Log $targetLog $line }
                $events = @((Lines $targetLog) -match '^target-(enter|motion|exit|release|drop):')
                if (($events -join "`n") -cne ($expected -join "`n")) { throw "Unexpected target sequence for $name - $events" }
                if (@((Lines $sourceLog) -match '^ole-source-result:').Count -ne 1) { throw "Unexpected source result count for $name" }
                $finalHashes = @(Get-FileHash -Algorithm SHA256 -LiteralPath $paths | ForEach-Object { $_.Hash.ToLowerInvariant() })
                if (($initialHashes -join ',') -cne ($finalHashes -join ',')) { throw 'Fixture source bytes changed.' }

                $traces.Add(@{name=$name; offer=$case.offer; source_pid=$sender.Id; target_pid=$receiver.Id;
                    source_hwnd=$sourceHandle.ToInt64(); target_hwnd=$targetHandle.ToInt64(); win32_dpi=$dpi;
                    slint_scale=$TargetScale; route=$route.ToArray(); cancel=[bool]$case.cancel;
                    disabled=[bool]$case.disabled; source_effect=$case.effect; target_events=$events;
                    source_files_before=$initialHashes; source_files_after=$finalHashes})
                Write-Output "Native OLE $name passed at Win32 DPI $dpi, Slint scale $TargetScale."
            } finally {
                if ($sender) { Stop-App $sender $source $null }
                Stop-App $receiver $target $null
            }
        }
        [ordered]@{stage=$TextTargetStage; binary_sha256=(Get-FileHash -Algorithm SHA256 -LiteralPath $Executable).Hash.ToLowerInvariant();
            cases=$traces.ToArray()} | ConvertTo-Json -Depth 8 | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $Output 'text-target-receipt.json')
    } finally { $env:SLINT_SCALE_FACTOR = $previousScale }
}

[IO.Directory]::CreateDirectory($Output) | Out-Null
$env:TRANSFER_FIXTURE_DIR = $Output
$file = 'Sample ' + [char]0x6587 + '.txt'
$folder = 'Sample folder ' + [char]0x6587
$chooseButton = 'Choose files' + [char]0x2026
try {
    if ($TextTargetStage) {
        Test-TextTarget $file
        return
    }
    if ($TargetOnly) {
        Test-PreciseTarget $file
        return
    }
    if ($SourceOnly) {
        Test-NativeSource $file
        return
    }
    if ($FocusOnly) {
        Test-ChooserFocus $chooseButton $file
        return
    }
    $initialMode = if ($AcceptOnly) { @('--chooser-probe','--chooser-repeat') }
        elseif ($SkipOle) { '--chooser-probe' } else { '--desktop' }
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
        if ($AcceptOnly) {
            foreach ($count in 1..2) {
                $dialog = Wait-Dialog $app 'native file dialog'
                Set-FileName $dialog (Join-Path $directory $file)
                Wait-Log $log "selected:$file" $count
            }
            Assert-ChooserTrace $log @('choose:1','restore-chooser',"selected:$file",'choose:2','restore-chooser',"selected:$file")
            Write-Output 'Windows chooser selected the fixture Unicode path twice through its native controls.'
        }
        if ($CancelOnly) {
            $dialog = Wait-Dialog $app 'native file dialog'
            $dialogHandle = [IntPtr]$dialog.Current.NativeWindowHandle
            if (![TransferInput]::PostMessage($dialogHandle, 0x10, [UIntPtr]::Zero, [IntPtr]::Zero)) {
                throw 'Could not send WM_CLOSE to the fixture chooser.'
            }
            [void](Wait-For 'native file dialog to close' {
                [TransferInput]::Find('Chrovelleaf Choose Transfer Files', $app.Id) -eq [IntPtr]::Zero
            })
            Wait-Log $log 'cancel-chooser'
            Wait-Log $log 'restore-chooser'
            Assert-ChooserTrace $log @('choose:1','restore-chooser','cancel-chooser')
            [void](Wait-For 'chooser parent to be enabled' { [TransferInput]::IsWindowEnabled($sourceHandle) })
            Write-Output 'Windows chooser dismissed through its HWND and emitted the focus-restoration and cancel callbacks.'
            return
        }

        if (!$AcceptOnly) {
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
            Assert-ChooserTrace $log @('choose:1','restore-chooser',"selected:$file",'choose:2','restore-chooser',"selected:$file",'choose:3','restore-chooser','cancel-chooser')
        }
    } finally { Stop-App $app $source $target }

    $app, $source, $log = Start-App 'windows-multiple' @('--chooser-probe','--chooser-multiple')
    try {
        $dialog = Wait-Dialog $app 'multi-file dialog'
        $fixtureLine = (Lines $log) -match '^fixtures:' | Select-Object -First 1
        $directory = $fixtureLine.Substring('fixtures:'.Length)
        Set-FileName $dialog ('"{0}" "{1}"' -f (Join-Path $directory $file), (Join-Path $directory 'Second.txt'))
        $selected = Wait-For 'two selected files' {
            (Lines $log) | Where-Object { $_ -ceq "selected:$file,Second.txt" -or $_ -ceq "selected:Second.txt,$file" }
        }
        Assert-ChooserTrace $log @('choose:1','restore-chooser',$selected)
        Write-Output 'Windows chooser returned both fixture files in a single native result.'
    } finally { Stop-App $app $source $target }

    $app, $source, $log = Start-App 'windows-directory' @('--chooser-probe','--chooser-directory')
    try {
        $dialog = Wait-Dialog $app 'directory dialog'
        $item = Wait-For 'fixture folder entry in the native file list' {
            Dialog-Control $dialog $folder ([System.Windows.Automation.ControlType]::ListItem) -ByName
        }
        $selection = $item.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern)
        $selection.Select()
        Confirm-Selection $dialog
        Wait-Log $log "selected:$folder"
        Assert-ChooserTrace $log @('choose:1','restore-chooser',"selected:$folder")
    } finally { Stop-App $app $source $target }
    Write-Output 'Windows transfer fixture passed native file and directory selection checks.'
} finally {
    Remove-Item Env:TRANSFER_FIXTURE_DIR -ErrorAction SilentlyContinue
}
