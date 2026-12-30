[CmdletBinding()]
param (
    [Parameter(Mandatory)][string]$Fixture,
    [Parameter(Mandatory)][string]$Output,
    [switch]$ComboBox,
    [switch]$EditorPlacement,
    [switch]$BrowserReference,
    [switch]$SearchField,
    [switch]$MaskedEntry,
    [string]$ReferenceDependencies,
    [ValidateRange(1.0, 2.0)][double]$Scale = 1,
    [switch]$Moved
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase, System.Drawing
Add-Type -TypeDefinition @"
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;

public static class FieldImeWindows {
    [StructLayout(LayoutKind.Sequential)]
    public struct Input {
        public uint Kind;
        public Payload Data;
    }
    [StructLayout(LayoutKind.Explicit)]
    public struct Payload {
        [FieldOffset(0)] public Keyboard Key;
        [FieldOffset(0)] public Mouse Mouse;
    }
    [StructLayout(LayoutKind.Sequential)]
    public struct Keyboard {
        public ushort Code, Scan;
        public uint Flags, Time;
        public UIntPtr Extra;
    }
    [StructLayout(LayoutKind.Sequential)]
    public struct Mouse {
        public int X, Y;
        public uint Data, Flags, Time;
        public UIntPtr Extra;
    }
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, IntPtr process);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
    private delegate bool WindowEnumerator(IntPtr window, IntPtr data);
    [DllImport("user32.dll")] private static extern bool EnumWindows(WindowEnumerator callback, IntPtr data);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr window, StringBuilder text, int length);
    [DllImport("user32.dll")] public static extern IntPtr GetKeyboardLayout(uint thread);
    [DllImport("user32.dll")] private static extern int GetKeyboardLayoutList(int capacity, [Out] IntPtr[] layouts);
    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool PostMessage(IntPtr window, uint message, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint SendInput(uint count, Input[] inputs, int inputSize);
    [DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber();
    [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int key);
    [DllImport("imm32.dll")] public static extern bool ImmIsIME(IntPtr layout);
    [DllImport("imm32.dll")] private static extern IntPtr ImmGetContext(IntPtr window);
    [DllImport("imm32.dll")] private static extern bool ImmReleaseContext(IntPtr window, IntPtr context);
    [DllImport("imm32.dll")] private static extern bool ImmGetCandidateWindow(IntPtr context, uint index, out CandidateForm form);
    [DllImport("user32.dll")] private static extern bool ClientToScreen(IntPtr window, ref Point point);
    [DllImport("user32.dll")] private static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")] private static extern IntPtr GetAncestor(IntPtr window, uint flags);
    [DllImport("user32.dll")] private static extern bool GetCursorPos(out Point point);
    [DllImport("user32.dll")] private static extern bool SetCursorPos(int x, int y);
    [StructLayout(LayoutKind.Sequential)]
    public struct Point { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)]
    public struct Rect { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)]
    public struct CandidateForm {
        public uint Index, Style;
        public Point Position;
        public Rect Exclusion;
    }

    public static int[] CandidateAnchor(IntPtr window) {
        IntPtr context = ImmGetContext(window);
        if (context == IntPtr.Zero) { return null; }
        try {
            CandidateForm form;
            if (!ImmGetCandidateWindow(context, 0, out form) || !ClientToScreen(window, ref form.Position)) {
                return null;
            }
            return new[] { (int)form.Style, form.Position.X, form.Position.Y };
        } finally {
            ImmReleaseContext(window, context);
        }
    }

    public static IntPtr[] Layouts() {
        int count = GetKeyboardLayoutList(0, null);
        var layouts = new IntPtr[count];
        int actual = GetKeyboardLayoutList(count, layouts);
        Array.Resize(ref layouts, actual);
        return layouts;
    }

    public static IntPtr FindFixtureWindow(uint process, string expectedTitle) {
        IntPtr fixture = IntPtr.Zero;
        EnumWindows((window, _) => {
            uint owner;
            GetWindowThreadProcessId(window, out owner);
            if (owner != process) { return true; }
            var title = new StringBuilder(expectedTitle.Length + 2);
            GetWindowText(window, title, title.Capacity);
            if (title.ToString() != expectedTitle) { return true; }
            fixture = window;
            return false;
        }, IntPtr.Zero);
        return fixture;
    }
    public static void RequestLayout(IntPtr window, IntPtr layout) {
        if (!PostMessage(window, 0x50, IntPtr.Zero, layout)) {
            throw new Win32Exception(Marshal.GetLastWin32Error());
        }
    }
    private static void AssertIdleKeys() {
        foreach (int modifier in new[] { 0x01, 0x02, 0x04, 0x10, 0x11, 0x12, 0x5B, 0x5C }) {
            if (GetAsyncKeyState(modifier) < 0) {
                throw new InvalidOperationException("A pointer button or modifier is held. No test key was sent.");
            }
        }
    }
    public static void Press(IntPtr window, ushort key) {
        if (GetForegroundWindow() != window) {
            throw new InvalidOperationException("The IME test no longer owns the foreground.");
        }
        AssertIdleKeys();
        var inputs = new Input[2];
        inputs[0].Kind = inputs[1].Kind = 1;
        inputs[0].Data.Key.Code = inputs[1].Data.Key.Code = key;
        inputs[1].Data.Key.Flags = 2;
        if (SendInput(2, inputs, Marshal.SizeOf<Input>()) != 2) {
            throw new Win32Exception(Marshal.GetLastWin32Error());
        }
    }

    public static bool OwnedPoint(IntPtr window, int x, int y) {
        return GetAncestor(WindowFromPoint(new Point { X = x, Y = y }), 2) == window;
    }

    public static void ClickOwned(IntPtr window, int x, int y) {
        AssertIdleKeys();
        if (!OwnedPoint(window, x, y) || !GetCursorPos(out Point original) || !SetCursorPos(x, y)) {
            throw new InvalidOperationException("The test window does not own the activation point.");
        }
        try {
            AssertIdleKeys();
            if (!GetCursorPos(out Point current) || current.X != x || current.Y != y || !OwnedPoint(window, x, y)) {
                throw new InvalidOperationException("The activation hit target changed. No pointer button was sent.");
            }
            var inputs = new Input[2];
            inputs[0].Data.Mouse.Flags = 2;
            inputs[1].Data.Mouse.Flags = 4;
            if (SendInput(2, inputs, Marshal.SizeOf<Input>()) != 2) {
                throw new Win32Exception(Marshal.GetLastWin32Error());
            }
        } finally {
            if (GetCursorPos(out Point current) && current.X == x && current.Y == y) {
                SetCursorPos(original.X, original.Y);
            }
        }
    }
}
"@

function Wait-For([scriptblock]$Read, [string]$Failure, [int]$Millis = 4000) {
    $deadline = [DateTime]::UtcNow.AddMilliseconds($Millis)
    do {
        $result = & $Read
        if ($result) { return $result }
        Start-Sleep -Milliseconds 50
    } while ([DateTime]::UtcNow -lt $deadline)
    throw $Failure
}

function Get-NamedElement($Window, [string]$Name) {
    $condition = [System.Windows.Automation.PropertyCondition]::new(
        [System.Windows.Automation.AutomationElement]::NameProperty, $Name
    )
    if ($ComboBox -and $Name -eq 'Search materials') {
        $edit = [System.Windows.Automation.PropertyCondition]::new(
            [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
            [System.Windows.Automation.ControlType]::Edit
        )
        $condition = [System.Windows.Automation.AndCondition]::new($condition, $edit)
    }
    $Window.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $condition)
}

function Get-Candidate {
    $condition = [System.Windows.Automation.PropertyCondition]::new(
        [System.Windows.Automation.AutomationElement]::AutomationIdProperty, 'IME_Candidate_Window'
    )
    $desktop = [System.Windows.Automation.AutomationElement]::RootElement
    # An IME popup may be hosted outside the application's UIA tree.
    foreach ($top in $desktop.FindAll([System.Windows.Automation.TreeScope]::Children,
        [System.Windows.Automation.Condition]::TrueCondition)) {
        try {
            if ($top.Current.AutomationId -eq 'IME_Candidate_Window') {
                $element = $top
            } elseif ($top.Current.ClassName -match 'Input|IME|Pinyin' -or
                $top.Current.NativeWindowHandle -eq $testWindow.ToInt64() -or
                (Get-Process -Id $top.Current.ProcessId -ErrorAction SilentlyContinue).ProcessName -in @('TextInputHost', 'ChsIME', 'ctfmon', 'InputApp')) {
                $element = $top.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $condition)
            } else {
                continue
            }
            if ($element -and !$element.Current.IsOffscreen -and !$element.Current.BoundingRectangle.IsEmpty) {
                return $element
            }
        } catch [System.Windows.Automation.ElementNotAvailableException] {
            continue
        }
    }
}

function Get-Rect($Rect) {
    @($Rect.Left, $Rect.Top, $Rect.Right, $Rect.Bottom)
}

function Read-FixtureState {
    if ($ComboBox -or $MaskedEntry) {
        try { return Get-Content -Raw -LiteralPath $statePath | ConvertFrom-Json }
        catch { return }
    }
    $lines = @(Get-Content -LiteralPath $statePath -ErrorAction SilentlyContinue)
    if ($lines.Count -eq 3 -and $lines[1] -match '^\d+$' -and $lines[2] -in @('true', 'false')) {
        return @{ value = $lines[0]; eventCount = [int]$lines[1]; focused = $lines[2] -eq 'true' }
    }
}

function Read-Preedit([string]$Pattern) {
    if (!$ComboBox) {
        $display = $value.Current.Value
        if ($display -match $Pattern) { return $display }
        return
    }
    $line = Get-Content -LiteralPath "$artifactBase.events.jsonl" -ErrorAction SilentlyContinue |
        Where-Object { $_ -like '*Preedit*' } | Select-Object -Last 1
    if ($line) {
        $event = $line | ConvertFrom-Json
        if ($event.ime -match '^Preedit\("([^"]+)"') {
            $preedit = $Matches[1]
            if ($preedit -match $Pattern) { return $preedit }
        }
    }
}

function Assert-UnchangedCombo($Before, [string]$Step, [switch]$AfterCommit) {
    if (!$ComboBox) { return }
    $after = Read-FixtureState
    if (!$after -or !$after.focused -or !$after.open -or $after.selected -ne $Before.selected -or
        $after.selections -ne $Before.selections -or $after.accepts -ne $Before.accepts) {
        throw "$Step moved focus, closed the option popup or committed an option. State: $($after | ConvertTo-Json -Compress)"
    }
    if (!$AfterCommit -and ($after.value -ne $Before.value -or $after.eventCount -ne $Before.eventCount -or
        $after.highlight -ne $Before.highlight)) {
        throw "$Step navigated ComboBox options or edited the committed query. State: $($after | ConvertTo-Json -Compress)"
    }
}

function Select-FirstComboHighlight {
    [FieldImeWindows]::Press($testWindow, 0x28)
    Wait-For {
        $state = Read-FixtureState
        if ($state -and $state.open -and $state.highlight -eq 'granite') { $state }
    } 'Down before composition did not highlight the first ComboBox item.'
}

function Capture-Fixture([string]$Name) {
    if ([FieldImeWindows]::GetForegroundWindow() -ne $testWindow) {
        throw 'The fixture lost foreground ownership before capture.'
    }
    $rect = $window.Current.BoundingRectangle
    $bitmap = $null
    $graphics = $null
    try {
        $bitmap = [Drawing.Bitmap]::new([int]$rect.Width, [int]$rect.Height)
        $graphics = [Drawing.Graphics]::FromImage($bitmap)
        $graphics.CopyFromScreen([int]$rect.Left, [int]$rect.Top, 0, 0, $bitmap.Size)
        $bitmap.Save("$artifactBase-$Name.png", [Drawing.Imaging.ImageFormat]::Png)
    } catch {
        $result.captureFailure = $_.Exception.GetBaseException().Message
    } finally {
        if ($graphics) { $graphics.Dispose() }
        if ($bitmap) { $bitmap.Dispose() }
    }
    return Get-Rect $rect
}

function Enter-Phonetic([string]$Text) {
    foreach ($letter in $Text.ToUpperInvariant().ToCharArray()) {
        [FieldImeWindows]::Press($testWindow, [ushort]$letter)
        Start-Sleep -Milliseconds 45
    }
}

if ($MaskedEntry -and ($BrowserReference -or $EditorPlacement -or $SearchField -or $ComboBox)) {
    throw 'Select a single native password fixture.'
}
if ($BrowserReference) {
    if ($EditorPlacement -or $ComboBox -or !$ReferenceDependencies) { throw 'Select the browser fixture and its pinned dependencies.' }
    & "$PSScriptRoot/windows-ime-editor-reference.ps1" -Node $Fixture -Output $Output -Dependencies $ReferenceDependencies -Moved:$Moved -SearchField:$SearchField
    exit $LASTEXITCODE
}

if ($EditorPlacement) {
    if ($ComboBox) { throw 'Select one IME fixture.' }
    & "$PSScriptRoot/windows-ime-editor-placement.ps1" -Fixture $Fixture -Output $Output -Scale $Scale -Moved:$Moved -SearchField:$SearchField
    exit $LASTEXITCODE
}
if ($SearchField) { throw 'Select BrowserReference or EditorPlacement for the paired SearchField fixture.' }

$originalWindow = [FieldImeWindows]::GetForegroundWindow()
if ($originalWindow -eq [IntPtr]::Zero) { throw 'An interactive desktop with a foreground window is required.' }
$originalThread = [FieldImeWindows]::GetWindowThreadProcessId($originalWindow, [IntPtr]::Zero)
$originalLayout = [FieldImeWindows]::GetKeyboardLayout($originalThread)
$clipboardSequence = [FieldImeWindows]::GetClipboardSequenceNumber()
$result = [ordered]@{
    ime = 'Microsoft Pinyin'
    keyboardInput = 'Win32 SendInput'
    layoutSwitch = 'WM_INPUTLANGCHANGEREQUEST to the fixture HWND'
    candidateObservation = 'Windows UI Automation IME_Candidate_Window'
    screenCoordinates = 'physical pixels'
    fixtureScale = 1
}
if ($ComboBox) {
    $result.control = 'ComboBox'
    $result.preeditObservation = 'winit WindowEvent::Ime from the operating system'
}
$start = [System.Diagnostics.ProcessStartInfo]::new((Resolve-Path -LiteralPath $Fixture).Path)
$outputPath = [IO.Path]::GetFullPath($Output)
$artifactBase = Join-Path ([IO.Path]::GetDirectoryName($outputPath)) ([IO.Path]::GetFileNameWithoutExtension($outputPath))
$statePath = "$artifactBase.state"
if ($MaskedEntry) {
    $result.control = 'Password'
    $start.ArgumentList.Add('--ime-password')
    $start.ArgumentList.Add($statePath)
} else {
    $start.ArgumentList.Add('--ime-observe')
    $start.ArgumentList.Add($statePath)
}
$start.UseShellExecute = $false
$start.CreateNoWindow = $true
$start.EnvironmentVariables['SLINT_BACKEND'] = 'winit-software'
$start.EnvironmentVariables['SLINT_SCALE_FACTOR'] = '1'
$client = [System.Diagnostics.Process]::Start($start)
try {
    $title = if ($MaskedEntry) { 'Chrovelleaf masked entry' } elseif ($ComboBox) { 'Chrovelleaf menu and picker consumer' } else { 'Chrovelleaf text fields' }
    $testWindow = Wait-For {
        if ($client.HasExited) { throw 'The fixture exited before opening its window.' }
        $handle = [FieldImeWindows]::FindFixtureWindow($client.Id, $title)
        if ($handle -ne [IntPtr]::Zero) { $handle }
    } 'The fixture did not open its window.'
    $testThread = [FieldImeWindows]::GetWindowThreadProcessId($testWindow, [IntPtr]::Zero)
    $initialLayout = [FieldImeWindows]::GetKeyboardLayout($testThread)
    $layout = @([FieldImeWindows]::Layouts() | Where-Object {
        ($_.ToInt64() -band 0xFFFF) -eq 0x0804
    }) | Select-Object -First 1
    $result.loadedLayouts = @([FieldImeWindows]::Layouts() | ForEach-Object { '{0:X8}' -f $_.ToInt64() })
    if (!$layout) { throw 'Win32 did not enumerate a loaded zh-CN layout.' }
    $result.selectedLayout = '{0:X8}' -f $layout.ToInt64()
    $result.immIsIme = [FieldImeWindows]::ImmIsIME($layout)

    $window = [System.Windows.Automation.AutomationElement]::FromHandle($testWindow)
    $null = [FieldImeWindows]::SetForegroundWindow($testWindow)
    $null = Wait-For { [FieldImeWindows]::GetForegroundWindow() -eq $testWindow } 'Windows refused foreground access to the fixture.'
    $editorName = if ($ComboBox) { 'Search materials' } else { 'Search' }
    $otherName = if ($ComboBox) { 'Autocomplete' } else { 'Notes' }
    if ($MaskedEntry) {
        $editorName = 'Password'
        $otherName = 'Account'
    }
    $search = Wait-For { Get-NamedElement $window $editorName } "UI Automation did not find $editorName."
    $notes = Wait-For { Get-NamedElement $window $otherName } "UI Automation did not find $otherName."
    $result.fixtureBefore = Get-Rect $window.Current.BoundingRectangle
    $value = $search.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
    $value.SetValue('')
    $search.SetFocus()
    $null = Wait-For { $search.Current.HasKeyboardFocus -and $value.Current.Value -eq '' } 'Search did not receive keyboard focus and an empty value.'
    [FieldImeWindows]::RequestLayout($testWindow, $layout)
    $null = Wait-For { [FieldImeWindows]::GetKeyboardLayout($testThread) -eq $layout } 'The fixture did not activate the zh-CN layout.'
    $result.editor = Get-Rect $search.Current.BoundingRectangle
    $result.insertion = @($result.editor[0], [Math]::Round(($result.editor[1] + $result.editor[3]) / 2, 1))
    $result.insertionMethod = 'Empty, left-aligned editor leading edge and vertical center from the UIA Edit rectangle'

    if ($MaskedEntry) {
        function Measure-PasswordMask {
            $range = $search.GetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern).DocumentRange.GetText(-1)
            $masked = $value.Current.Value
            if (!$search.Current.IsPassword -or !$search.Current.HasKeyboardFocus -or
                $masked -match '[^\u25cf]' -or $range -match '[^\u25cf]') {
                throw 'The password lost focus or its accessible output was unmasked.'
            }
            return $masked.Length
        }
        $baseline = Wait-For { $s = Read-FixtureState; if ($s.empty) { $s } } 'The masked editor did not start empty.'
        Enter-Phonetic 'nihao'
        $null = Wait-For { (Read-FixtureState).composing } 'No winit Pinyin preedit in the masked editor.'
        $result.candidateVisible = [bool](Get-Candidate)
        $result.preeditMaskLength = Measure-PasswordMask
        [FieldImeWindows]::Press($testWindow, 0x1B)
        $null = Wait-For {
            $s = Read-FixtureState
            $s.empty -and !$s.composing -and $s.edits -eq $baseline.edits -and (Measure-PasswordMask) -eq 0
        } 'Escape failed to cancel masked preedit.'
        $result.cancelled = $true
        Enter-Phonetic 'nihao'
        $null = Wait-For { (Read-FixtureState).composing } 'Pinyin did not reopen after cancellation.'
        [FieldImeWindows]::Press($testWindow, 0x31)
        $null = Wait-For {
            $s = Read-FixtureState
            $s.sampleCommitted -and $s.edits -eq ($baseline.edits + 1) -and (Measure-PasswordMask) -eq 2
        } 'Expected one masked two-character commit.'
        $result.committedMaskLength = Measure-PasswordMask
    } else {
        if ($ComboBox) {
            $result.beforeComposition = Select-FirstComboHighlight
        }

        $baseline = Wait-For {
            $state = Read-FixtureState
            if ($state -and $state.focused -and $state.value -eq '') { $state }
        } 'The application did not report the initial empty, focused search field.'
        $result.capture = Capture-Fixture 'baseline'
        Enter-Phonetic 'nihao'
        $preedit = Wait-For { Read-Preedit "^ni'?hao$" } 'The test did not observe the Pinyin preedit.'
        if ($ComboBox) { $result.winitPreedit = $preedit } else { $result.uiaPreedit = $preedit }
        $state = Read-FixtureState
        if (!$state -or $state.value -ne '' -or $state.eventCount -ne $baseline.eventCount) {
            throw 'Preedit changed the committed application value or emitted an edit.'
        }
        $result.applicationPreedit = $state.value
        $result.immCandidateAnchor = [FieldImeWindows]::CandidateAnchor($testWindow)
        $null = Capture-Fixture 'selection-preedit'
        $candidate = Get-Candidate
        if ($candidate) {
            $result.candidate = Get-Rect $candidate.Current.BoundingRectangle
            $result.candidateOffset = @(
                [Math]::Round($result.candidate[0] - $result.insertion[0], 1),
                [Math]::Round($result.candidate[1] - $result.insertion[1], 1)
            )
        }

        if ($ComboBox) {
            Assert-UnchangedCombo $baseline 'Preedit'
            foreach ($arrow in @(@{key=0x28; name='Down'}, @{key=0x26; name='Up'})) {
                [FieldImeWindows]::Press($testWindow, $arrow.key)
                Start-Sleep -Milliseconds 150
                $null = Wait-For { Read-Preedit "^ni'?hao$" } "$($arrow.name) did not leave Pinyin preedit active."
                Assert-UnchangedCombo $baseline $arrow.name
                $null = Capture-Fixture "candidate-$($arrow.name.ToLowerInvariant())"
            }
            $result.arrowKeysPreservedOptions = $true
        }

        [FieldImeWindows]::Press($testWindow, 0x31)
        $committed = Wait-For {
            $state = Read-FixtureState
            if ($state -and $state.focused -and $state.value -match '[\u3400-\u9FFF]') { $state }
        } 'The first candidate did not commit Han characters and retain editor focus.'
        $result.committed = $committed.value
        $result.commitEvents = $committed.eventCount - $baseline.eventCount
        if ($result.commitEvents -ne 1) { throw 'Selection did not emit exactly one edit.' }
        Assert-UnchangedCombo $baseline 'Candidate selection' -AfterCommit
        $null = Capture-Fixture 'post-selection'

        $value.SetValue('')
        $baseline = Wait-For {
            $state = Read-FixtureState
            if ($state -and $state.focused -and $state.value -eq '') { $state }
        } 'Search did not reset for the cancel test.'
        if ($ComboBox) { $baseline = Select-FirstComboHighlight }
        Enter-Phonetic 'shijie'
        $result.cancelPreedit = Wait-For { Read-Preedit "^shi'?jie$" } 'The test did not observe the cancel sequence preedit.'
        $null = Capture-Fixture 'cancel-preedit'
        [FieldImeWindows]::Press($testWindow, 0x1B)
        $null = Wait-For { $value.Current.Value -eq '' -and $search.Current.HasKeyboardFocus } 'Escape did not dismiss preedit and keep editor focus.'
        $state = Read-FixtureState
        if (!$state -or $state.value -ne '' -or $state.eventCount -ne $baseline.eventCount) {
            throw 'Cancel changed the committed application value or emitted an edit.'
        }
        if ($ComboBox) {
            $null = Wait-For {
                $event = Get-Content -LiteralPath "$artifactBase.events.jsonl" |
                    Where-Object { $_ -like '*Preedit*' } | Select-Object -Last 1 | ConvertFrom-Json
                $event.ime -eq 'Preedit("", None)'
            } 'winit did not report empty preedit after Escape.'
            Assert-UnchangedCombo $baseline 'Escape during preedit'
        }
        $result.canceledValue = $state.value
        $null = Capture-Fixture 'post-cancel'
        if ($ComboBox) {
            Enter-Phonetic 'nihao'
            $null = Wait-For { Read-Preedit "^ni'?hao$" } 'The test did not observe preedit before Enter.'
            [FieldImeWindows]::Press($testWindow, 0x0D)
            $entered = Wait-For {
                $state = Read-FixtureState
                if ($state -and $state.value -ne '' -and $state.eventCount -eq ($baseline.eventCount + 1)) { $state }
            } 'Enter during preedit did not commit IME text.'
            Assert-UnchangedCombo $baseline 'Enter during preedit' -AfterCommit
            $result.enterCommitted = $entered.value
            [FieldImeWindows]::Press($testWindow, 0x1B)
            $result.afterPlainEscape = Wait-For {
                $state = Read-FixtureState
                if ($state -and !$state.open -and $state.focused -and $state.value -eq '' -and
                    $state.selections -eq $baseline.selections -and $state.accepts -eq $baseline.accepts) { $state }
            } 'Escape after composition did not dismiss the ComboBox and retain focus.'
        }
    }
    $notes.SetFocus()
    $null = Wait-For { $notes.Current.HasKeyboardFocus } 'The temporary focus move to Notes failed.'
    $search.SetFocus()
    $null = Wait-For { $search.Current.HasKeyboardFocus } 'Search did not recover focus.'
    $result.focusRestored = $true
} catch {
    $result.failure = $_.Exception.GetBaseException().Message
} finally {
    if ($testWindow -and $initialLayout -and !$client.HasExited) {
        try {
            if ([FieldImeWindows]::GetKeyboardLayout($testThread) -ne $initialLayout) {
                [FieldImeWindows]::RequestLayout($testWindow, $initialLayout)
            }
            $null = Wait-For { [FieldImeWindows]::GetKeyboardLayout($testThread) -eq $initialLayout } 'The test layout did not restore.' 1500
            $result.testLayoutRestored = $true
        } catch {
            $result.testLayoutRestored = $false
        }
    }
    if (!$client.HasExited) {
        $null = $client.CloseMainWindow()
        if (!$client.WaitForExit(2000)) { $client.Kill(); $null = $client.WaitForExit(2000) }
    }
    $client.Dispose()
    if ([FieldImeWindows]::GetForegroundWindow() -in @($testWindow, $originalWindow, [IntPtr]::Zero)) {
        $null = [FieldImeWindows]::SetForegroundWindow($originalWindow)
    }
    $result.foregroundRestored = [FieldImeWindows]::GetForegroundWindow() -eq $originalWindow
    $result.originalLayoutUnchanged = [FieldImeWindows]::GetKeyboardLayout($originalThread) -eq $originalLayout
    $result.clipboardUnchanged = [FieldImeWindows]::GetClipboardSequenceNumber() -eq $clipboardSequence
    $result | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $Output -Encoding utf8
    $result | ConvertTo-Json -Depth 6
}
if ($result.failure -or !$result.testLayoutRestored -or !$result.foregroundRestored -or !$result.originalLayoutUnchanged -or !$result.clipboardUnchanged) {
    exit 1
}
