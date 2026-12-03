[CmdletBinding()]
param (
    [Parameter(Mandatory)][string]$Fixture,
    [Parameter(Mandatory)][string]$Output,
    [Parameter(Mandatory)][double]$Scale,
    [switch]$Moved
)

# Loaded by check-text-fields-ime.ps1, which supplies the shared input and layout guards.
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;

public static class EditorImeGeometry {
    [StructLayout(LayoutKind.Sequential)] private struct Point {
        public int X, Y;
        public Point(int x, int y) { X = x; Y = y; }
    }
    [StructLayout(LayoutKind.Sequential)] private struct Rect {
        public int Left, Top, Right, Bottom;
    }
    [StructLayout(LayoutKind.Sequential)] private struct MonitorInfo {
        public int Size;
        public Rect Monitor, Work;
        public uint Flags;
    }
    [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr window);
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr window, out Rect rectangle);
    [DllImport("user32.dll")] private static extern bool GetClientRect(IntPtr window, out Rect rectangle);
    [DllImport("user32.dll")] private static extern bool ClientToScreen(IntPtr window, ref Point point);
    [DllImport("user32.dll")] private static extern IntPtr MonitorFromWindow(IntPtr window, uint flags);
    [DllImport("user32.dll")] private static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);
    [DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int cx, int cy, uint flags);

    public static void Place(IntPtr window, bool moved) {
        var info = new MonitorInfo { Size = Marshal.SizeOf<MonitorInfo>() };
        if (!GetMonitorInfo(MonitorFromWindow(window, 2), ref info) || !GetWindowRect(window, out Rect outer)) {
            throw new InvalidOperationException("Cannot measure the fixture monitor and outer rectangle.");
        }
        int x = info.Work.Left + (moved ? 160 : 40);
        int y = info.Work.Top + (moved ? 110 : 40);
        if (x + outer.Right - outer.Left > info.Work.Right || y + outer.Bottom - outer.Top > info.Work.Bottom) {
            throw new InvalidOperationException("The fixture does not fit at this scale and position.");
        }
        // Preserve size, z-order and activation. UIA acquires focus separately.
        if (!SetWindowPos(window, IntPtr.Zero, x, y, 0, 0, 0x15)) {
            throw new InvalidOperationException("Could not position the fixture.");
        }
    }

    public static int[] ClientBounds(IntPtr window) {
        var topLeft = new Point(0, 0);
        if (!GetClientRect(window, out Rect client) || !ClientToScreen(window, ref topLeft)) {
            throw new InvalidOperationException("Cannot read the physical client rectangle.");
        }
        return new[] { topLeft.X, topLeft.Y, topLeft.X + client.Right, topLeft.Y + client.Bottom };
    }

    public static void SetTopmost(IntPtr window, bool enabled) {
        if (!SetWindowPos(window, new IntPtr(enabled ? -1 : -2), 0, 0, 0, 0, 0x13)) {
            throw new InvalidOperationException("Cannot change the fixture's z-order.");
        }
    }
}
"@

function Read-EditorSnapshot {
    try { Get-Content -Raw -LiteralPath $statePath | ConvertFrom-Json -AsHashtable }
    catch { return }
}

function Read-EditorEvents([int]$After = 0) {
    Get-Content -LiteralPath $eventPath | Select-Object -Skip $After | ForEach-Object {
        try { $_ | ConvertFrom-Json -AsHashtable }
        catch { return }
    }
}

function Normalize-Text([string]$Text) {
    $Text.Replace([string][char]13 + [char]10, [string][char]10)
}

function Get-Caret {
    $selected = @($uiaText.GetSelection())
    if ($selected.Count -ne 1) { return }
    $range = $selected[0]
    if ($range.CompareEndpoints('Start', $range, 'End') -ne 0) { return }
    $prefix = $uiaText.DocumentRange
    $prefix.MoveEndpointByRange('End', $range, 'Start')
    $rects = @($range.GetBoundingRectangles())
    $bounds = if ($rects.Count -eq 1 -and $rects[0].Height -gt 0) { @(Get-Rect $rects[0]) }
    @{
        offset = (Normalize-Text $prefix.GetText(-1)).Length
        bounds = $bounds
    }
}

function Select-Offset([int]$Offset) {
    $range = $uiaText.DocumentRange
    $range.MoveEndpointByRange('End', $range, 'Start')
    if ($Offset -gt 0) {
        $moved = $range.MoveEndpointByUnit('End', 'Character', $Offset)
        if ($moved -ne $Offset) { throw "UIA moved $moved characters instead of $Offset." }
        $range.MoveEndpointByRange('Start', $range, 'End')
    }
    $range.Select()
    try { Wait-For {
        $caret = Get-Caret
        if ($caret -and $caret.offset -eq $Offset) { $caret }
    } "The UIA caret did not move to offset $Offset." } catch {
        $result.caretDiagnostic = @{ offset = $Offset; lastCaret = Get-Caret; extentCount = @($uiaText.GetSelection()).Count }
        throw
    }
}

function Set-Caret([int]$Offset) {
    # A physical move runs the editor's cursor callback and its caret scrolling path.
    if ($Offset -gt 0) {
        $null = Select-Offset ($Offset - 1)
        [FieldImeWindows]::Press($testWindow, 0x27)
    } else {
        $null = Select-Offset 1
        [FieldImeWindows]::Press($testWindow, 0x25)
    }
    Wait-For {
        $caret = Get-Caret
        if ($caret -and $caret.offset -eq $Offset) { $caret }
    } "Win32 cursor movement did not produce offset $Offset."
}

function Capture-Client([string]$Name, [switch]$Baseline) {
    if ([FieldImeWindows]::GetForegroundWindow() -ne $testWindow) { throw 'Fixture lost the foreground before capture.' }
    $rect = [EditorImeGeometry]::ClientBounds($testWindow)
    if ($Baseline) {
        foreach ($x in ($rect[0] + 4), ($rect[2] - 4)) {
            foreach ($y in ($rect[1] + 4), ($rect[3] - 4)) {
                if (![FieldImeWindows]::OwnedPoint($testWindow, $x, $y)) {
                    throw 'The test client is obscured. No screenshot was taken.'
                }
            }
        }
        if (![FieldImeWindows]::OwnedPoint($testWindow, ($rect[0] + $rect[2]) / 2, ($rect[1] + $rect[3]) / 2)) {
            throw 'The center of the test client is obscured.'
        }
    }
    $bitmap = [Drawing.Bitmap]::new(($rect[2] - $rect[0]), ($rect[3] - $rect[1]))
    try {
        $graphics = [Drawing.Graphics]::FromImage($bitmap)
        try { $graphics.CopyFromScreen($rect[0], $rect[1], 0, 0, $bitmap.Size) }
        finally { $graphics.Dispose() }
        $bitmap.Save("$artifactBase-$Name.png", [Drawing.Imaging.ImageFormat]::Png)
    } finally {
        $bitmap.Dispose()
    }
    $rect
}

function Capture-Caret([string]$Name) {
    Start-Sleep -Milliseconds 170
    $bounds = Capture-Client $Name -Baseline
    for ($frame = 1; $frame -le 2; $frame++) {
        Start-Sleep -Milliseconds 375
        $next = Capture-Client "$Name-blink-$frame" -Baseline
        if (Compare-Object $bounds $next) { throw 'The fixture moved during the caret capture.' }
    }
    $bounds
}

function Get-CurrentEditor([string]$Text) {
    Wait-For {
        $state = Read-EditorSnapshot
        $field = if ($state) { $state[$case.field] }
        if ($field.focused -and $field.value -ceq $Text -and $editor.Current.HasKeyboardFocus) {
            $field
        }
    } "The fixture did not report the expected focused value for $($case.name)."
}

function Assert-SameEditor($Before, $After) {
    if ($After.edits -ne $Before.edits -or $After.accepts -ne $Before.accepts) {
        throw 'Preedit or cancellation emitted a committed action.'
    }
}

function Start-Composition([string]$Letters, [string]$Pattern, $Baseline) {
    $count = @(Read-EditorEvents).Count
    Enter-Phonetic $Letters
    $mark = Wait-For {
        $last = Read-EditorEvents $count | Where-Object { $_.Contains('preedit') } | Select-Object -Last 1
        if ($last -and $last.preedit -match $Pattern) { $last }
    } "winit did not report preedit for $Letters."
    Assert-SameEditor $Baseline (Get-CurrentEditor $case.seed)
    $mark
}

function Read-Commit([int]$After, [string]$Expected, $Baseline) {
    $commit = Wait-For {
        $match = Read-EditorEvents $After | Where-Object { $_.Contains('commit') -and $_.commit -ne '' } | Select-Object -Last 1
        if ($match -and $match.commit -match $Expected) { $match }
    } 'winit did not report the expected IME commit.'
    $expectedValue = $case.seed.Insert($case.offset, $commit.commit)
    $final = Get-CurrentEditor $expectedValue
    if ($final.edits -ne ($Baseline.edits + 1) -or $final.accepts -ne $Baseline.accepts) {
        throw 'The IME commit emitted an unexpected editor action.'
    }
    $uiaCaret = Wait-For {
        $current = Get-Caret
        if ((Normalize-Text $value.Current.Value) -ceq $expectedValue -and
            $current -and $current.offset -eq ($case.offset + $commit.commit.Length)) { $current }
    } 'UIA did not expose the committed value and updated caret.'
    @{ commit = $commit.commit; value = $expectedValue; caret = $uiaCaret; edits = 1 }
}

$scaleText = $Scale.ToString([Globalization.CultureInfo]::InvariantCulture)
$outputPath = [IO.Path]::GetFullPath($Output)
$artifactBase = Join-Path ([IO.Path]::GetDirectoryName($outputPath)) ([IO.Path]::GetFileNameWithoutExtension($outputPath))
$statePath = "$artifactBase.state"
$eventPath = "$artifactBase.events.jsonl"
$restorePath = "$artifactBase.restore"
if (Test-Path -LiteralPath $restorePath) { throw 'Choose a fresh output name for this desktop run.' }
$originalWindow = [FieldImeWindows]::GetForegroundWindow()
if ($originalWindow -eq [IntPtr]::Zero) { throw 'An interactive foreground window is required.' }
$originalThread = [FieldImeWindows]::GetWindowThreadProcessId($originalWindow, [IntPtr]::Zero)
$originalLayout = [FieldImeWindows]::GetKeyboardLayout($originalThread)
$clipboardSequence = [FieldImeWindows]::GetClipboardSequenceNumber()
$dpiContext = [EditorImeGeometry]::SetThreadDpiAwarenessContext([IntPtr]::new(-4))
$result = [ordered]@{
    ime = 'Microsoft Pinyin'
    observedAt = [DateTimeOffset]::Now.ToString('o')
    windowsBuild = [Environment]::OSVersion.VersionString
    imeFileVersion = (Get-Item -LiteralPath "$env:WINDIR/System32/InputMethod/CHS/ChsIME.exe" -ErrorAction SilentlyContinue).VersionInfo.FileVersion
    requestedSlintScale = $Scale
    moved = [bool]$Moved
    cases = [Collections.Generic.List[object]]::new()
}
try {
    if ($dpiContext -eq [IntPtr]::Zero) { throw 'Per-monitor DPI awareness is unavailable for the probe.' }
    $start = [Diagnostics.ProcessStartInfo]::new((Resolve-Path -LiteralPath $Fixture).Path)
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.ArgumentList.Add('--ime-editors')
    $start.ArgumentList.Add($statePath)
    $start.EnvironmentVariables['SLINT_BACKEND'] = 'winit-software'
    $start.EnvironmentVariables['SLINT_SCALE_FACTOR'] = $scaleText
    $client = [Diagnostics.Process]::Start($start)
    $testWindow = Wait-For {
        if ($client.HasExited) { throw 'The trace fixture exited before opening its window.' }
        $handle = [FieldImeWindows]::FindFixtureWindow($client.Id, 'Chrovelleaf IME editors')
        if ($handle -ne [IntPtr]::Zero) { $handle }
    } 'The trace fixture did not open its window.'
    $testThread = [FieldImeWindows]::GetWindowThreadProcessId($testWindow, [IntPtr]::Zero)
    $initialLayout = [FieldImeWindows]::GetKeyboardLayout($testThread)
    $layout = [FieldImeWindows]::Layouts() | Where-Object { ($_.ToInt64() -band 0xFFFF) -eq 0x0804 } | Select-Object -First 1
    if (!$layout -or ![FieldImeWindows]::ImmIsIME($layout)) { throw 'A loaded zh-CN IME is required.' }
    $result.layout = '{0:X8}' -f $layout.ToInt64()
    $window = [System.Windows.Automation.AutomationElement]::FromHandle($testWindow)
    [EditorImeGeometry]::Place($testWindow, $Moved)
    $title = Wait-For { Get-NamedElement $window 'Title' } 'UIA did not expose Title.'
    $note = Wait-For { Get-NamedElement $window 'Notes' } 'UIA did not expose Notes.'
    $title.SetFocus()
    $null = [FieldImeWindows]::SetForegroundWindow($testWindow)
    Start-Sleep -Milliseconds 150
    if ([FieldImeWindows]::GetForegroundWindow() -ne $testWindow) {
        [EditorImeGeometry]::SetTopmost($testWindow, $true)
        try {
            $hit = $title.Current.BoundingRectangle
            [FieldImeWindows]::ClickOwned($testWindow, $hit.Left + 8, $hit.Top + $hit.Height / 2)
            $result.activation = 'WindowFromPoint-guarded click in the fixture editor'
        } finally {
            [EditorImeGeometry]::SetTopmost($testWindow, $false)
        }
    } else { $result.activation = 'UIA SetFocus and SetForegroundWindow' }
    $null = Wait-For { [FieldImeWindows]::GetForegroundWindow() -eq $testWindow } 'The fixture did not gain the foreground.'
    [FieldImeWindows]::RequestLayout($testWindow, $layout)
    $null = Wait-For { [FieldImeWindows]::GetKeyboardLayout($testThread) -eq $layout } 'The fixture did not activate its zh-CN layout.'
    $result.windowDpi = [EditorImeGeometry]::GetDpiForWindow($testWindow)
    $scaleSample = Wait-For { Read-EditorSnapshot } 'The trace fixture did not publish its scale.'
    $result.slintScale = $scaleSample.slintScale
    $result.winitScale = $scaleSample.winitScale

    $line = [string][char]10
    $tall = (0..11 | ForEach-Object { 'Line {0:D2} atlas row' -f $_ }) -join $line
    $cases = @(
        @{name='single'; field='title'; element=$title; seed='Atlas seed'; offset=5},
        @{name='newline'; field='notes'; element=$note; seed=('first line','second row','third line' -join $line); offset=17},
        @{name='wrapped'; field='notes'; element=$note; seed='alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima'; offset=47},
        @{name='scrolled'; field='notes'; element=$note; seed=$tall; offset=$tall.LastIndexOf(' atlas') + 6}
    )
    foreach ($case in $cases) {
        $editor = $case.element
        $editor.SetFocus()
        $value = $editor.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
        $uiaText = $editor.GetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern)
        $value.SetValue($case.seed)
        $null = Get-CurrentEditor $case.seed
        $sample = [ordered]@{ name = $case.name; firstCaret = Set-Caret 0 }
        $result.cases.Add($sample)
        $sample.firstClient = Capture-Caret "$($case.name)-first"
        $sample.caret = Set-Caret $case.offset
        $sample.editor = Get-Rect $editor.Current.BoundingRectangle
        $baseline = Get-CurrentEditor $case.seed
        $sample.client = Capture-Caret "$($case.name)-baseline"
        $sample.cancelPreedit = Start-Composition 'shijie' "^shi'?jie$" $baseline
        $sample.cancelClient = Capture-Client "$($case.name)-cancel-preedit"
        $cancelFrom = @(Read-EditorEvents).Count
        [FieldImeWindows]::Press($testWindow, 0x1B)
        $null = Wait-For {
            $event = Read-EditorEvents $cancelFrom | Where-Object { $_.Contains('preedit') } | Select-Object -Last 1
            $caret = Get-Caret
            $event -and $event.preedit -eq '' -and $caret -and $caret.offset -eq $case.offset -and
                (Normalize-Text $value.Current.Value) -ceq $case.seed
        } 'Escape did not clear preedit or restore the UIA value and caret.'
        Assert-SameEditor $baseline (Get-CurrentEditor $case.seed)
        $cancelCommits = @(Read-EditorEvents $cancelFrom | Where-Object { $_.Contains('commit') })
        if ($cancelCommits | Where-Object { $_.commit -ne '' }) { throw 'Escape committed IME text.' }
        $sample.emptyCommitOnCancel = $cancelCommits.Count -gt 0
        $sample.canceled = $true
        $sample.postCancelClient = Capture-Client "$($case.name)-post-cancel" -Baseline

        $sample.selectionPreedit = Start-Composition 'nihao' "^ni'?hao$" $baseline
        $display = Normalize-Text $value.Current.Value
        $sample.uiaPreeditValue = $display
        if ($display -ceq $case.seed) { $sample.uiaShowsPreedit = $false }
        elseif ($display -ceq $case.seed.Insert($case.offset, $sample.selectionPreedit.preedit)) { $sample.uiaShowsPreedit = $true }
        else { throw "UIA exposed unexpected preedit text in $($case.name)." }
        $sample.selectionClient = Capture-Client "$($case.name)-selection-preedit"
        $sample.immAnchor = [FieldImeWindows]::CandidateAnchor($testWindow)
        $candidate = Get-Candidate
        if ($candidate) { $sample.uiaCandidate = Get-Rect $candidate.Current.BoundingRectangle }
        $commitFrom = @(Read-EditorEvents).Count
        [FieldImeWindows]::Press($testWindow, 0x31)
        $sample.selected = Read-Commit $commitFrom '^你好$' $baseline

        $value.SetValue($case.seed)
        $null = Get-CurrentEditor $case.seed
        $null = Set-Caret $case.offset
        $beforeReturn = Get-CurrentEditor $case.seed
        $sample.returnPreedit = Start-Composition 'nihao' "^ni'?hao$" $beforeReturn
        $returnFrom = @(Read-EditorEvents).Count
        [FieldImeWindows]::Press($testWindow, 0x0D)
        $sample.firstReturn = Read-Commit $returnFrom "^(ni'?hao|你好)$" $beforeReturn
        $afterComposition = Get-CurrentEditor $sample.firstReturn.value
        [FieldImeWindows]::Press($testWindow, 0x0D)
        if ($case.field -eq 'title') {
            $sample.plainReturn = Wait-For {
                $now = (Read-EditorSnapshot).title
                if ($now.focused -and $now.value -ceq $afterComposition.value -and
                    $now.edits -eq $afterComposition.edits -and $now.accepts -eq ($afterComposition.accepts + 1)) { $now }
            } 'The next plain Return did not accept TextField exactly once.'
        } else {
            $withNewline = $sample.firstReturn.value.Insert($sample.firstReturn.caret.offset, $line)
            $sample.plainReturn = Get-CurrentEditor $withNewline
            if ($sample.plainReturn.edits -ne ($afterComposition.edits + 1) -or
                (Normalize-Text $value.Current.Value) -cne $withNewline) {
                throw 'The next plain Return did not insert one TextArea line break in the application and UIA.'
            }
        }
    }
    foreach ($editor in $title, $note) {
        $editor.SetFocus()
        $null = Wait-For { $editor.Current.HasKeyboardFocus } 'The editor did not recover focus.'
    }
    $result.focusRestored = $true
} catch {
    $result.failure = $_.Exception.GetBaseException().Message
    $result.failureLine = $_.InvocationInfo.ScriptLineNumber
} finally {
    if ($testWindow -and $initialLayout -and !$client.HasExited) {
        try {
            if ([FieldImeWindows]::GetKeyboardLayout($testThread) -ne $initialLayout) {
                [FieldImeWindows]::RequestLayout($testWindow, $initialLayout)
            }
            $null = Wait-For { [FieldImeWindows]::GetKeyboardLayout($testThread) -eq $initialLayout } 'The fixture layout did not restore.' 1500
            $result.testLayoutRestored = $true
        } catch { $result.testLayoutRestored = $false }
    }
    if ($client) {
        if (!$client.HasExited) {
            if ([FieldImeWindows]::GetForegroundWindow() -eq $testWindow -and $originalWindow -ne $testWindow) {
                $originalWindow.ToInt64() | Set-Content -LiteralPath "$restorePath.pending" -Encoding ascii
                Move-Item -LiteralPath "$restorePath.pending" -Destination $restorePath
                try {
                    $null = Wait-For { [FieldImeWindows]::GetForegroundWindow() -eq $originalWindow } 'Foreground restore request was not accepted.' 1200
                } catch { $result.fixtureFocusRestore = $_.Exception.Message }
            }
            $null = $client.CloseMainWindow()
            if (!$client.WaitForExit(2000)) { $client.Kill(); $null = $client.WaitForExit(2000) }
        }
        $client.Dispose()
    }
    if (Test-Path -LiteralPath $restorePath) { Remove-Item -LiteralPath $restorePath }
    if ([FieldImeWindows]::GetForegroundWindow() -in @($testWindow, $originalWindow, [IntPtr]::Zero)) {
        $null = [FieldImeWindows]::SetForegroundWindow($originalWindow)
    }
    $result.foregroundRestored = [FieldImeWindows]::GetForegroundWindow() -eq $originalWindow
    $result.originalLayoutUnchanged = [FieldImeWindows]::GetKeyboardLayout($originalThread) -eq $originalLayout
    $result.clipboardUnchanged = [FieldImeWindows]::GetClipboardSequenceNumber() -eq $clipboardSequence
    if ($dpiContext -ne [IntPtr]::Zero) { $null = [EditorImeGeometry]::SetThreadDpiAwarenessContext($dpiContext) }
    $result | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $outputPath -Encoding utf8
}
if ($result.failure -or !$result.testLayoutRestored -or !$result.foregroundRestored -or
    !$result.originalLayoutUnchanged -or !$result.clipboardUnchanged) {
    Write-Output "IME editor probe failed. See $outputPath"
    exit 1
}
Write-Output "IME editor interaction probe passed. See $outputPath"
exit 0
