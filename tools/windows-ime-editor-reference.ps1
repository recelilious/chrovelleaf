[CmdletBinding()]
param (
    [Parameter(Mandatory)][string]$Node,
    [Parameter(Mandatory)][string]$Output,
    [Parameter(Mandatory)][string]$Dependencies,
    [switch]$Moved,
    [switch]$SearchField
)

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/windows-ime-capture.ps1"

function Request-Browser([string]$Path) {
    Invoke-RestMethod -Method Post -Uri "$($connection.origin)$Path" -Headers $headers -TimeoutSec 8
}

function Prepare-BrowserEditor([string]$Name, [string]$Position) {
    $reset = Request-Browser "/prepare?case=$Name&position=$Position"
    $offset = if ($Position -eq 'origin') { 0 } else { $reset.offset }
    Wait-For {
        $state = Request-Browser '/snapshot'
        if ($state.focused -and $state.value -ceq $reset.seed -and
            $state.selection[0] -eq $offset -and $state.selection[1] -eq $offset) { $state }
    } "Chromium did not focus $Name at the expected offset."
}

function Read-UiaEditor([string]$Name) {
    $nameCondition = [System.Windows.Automation.PropertyCondition]::new(
        [System.Windows.Automation.AutomationElement]::NameProperty, $Name)
    $editCondition = [System.Windows.Automation.PropertyCondition]::new(
        [System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Edit)
    $element = $window.FindFirst([System.Windows.Automation.TreeScope]::Descendants,
        [System.Windows.Automation.AndCondition]::new($nameCondition, $editCondition))
    if (!$element) { return }
    $valuePattern = $null
    $hasValue = $element.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$valuePattern)
    $textPattern = $null
    $hasText = $element.TryGetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern, [ref]$textPattern)
    $offset = $null
    if ($hasText) {
        $selection = @($textPattern.GetSelection())
        if ($selection.Count -eq 1) {
            $range = $textPattern.DocumentRange
            $range.MoveEndpointByRange('End', $selection[0], 'Start')
            $offset = ($range.GetText(-1).Replace([string][char]13 + [char]10, [string][char]10)).Length
        }
    }
    @{
        type = $element.Current.ControlType.ProgrammaticName
        bounds = @(Get-Rect $element.Current.BoundingRectangle)
        focused = $element.Current.HasKeyboardFocus
        value = if ($hasValue) { $valuePattern.Current.Value }
        offset = $offset
    }
}

function Observe-Composition([string]$Letters, [string]$Pattern, [string]$Capture) {
    Start-Sleep -Milliseconds 150
    Enter-Phonetic $Letters
    $state = Wait-For {
        $item = Request-Browser '/snapshot'
        $mark = $item.dom | Where-Object { $_.type -eq 'compositionupdate' -and $_.isTrusted } | Select-Object -Last 1
        if ($item.focused -and $mark.data -match $Pattern) { $item }
    } "Chromium did not receive trusted preedit for $Letters."
    $rect = Capture-Client $Capture
    $candidate = Get-Candidate
    @{
        state = $state
        client = $rect
        immAnchor = [FieldImeWindows]::CandidateAnchor($testWindow)
        uiaCandidate = if ($candidate) { @(Get-Rect $candidate.Current.BoundingRectangle) }
    }
}

function Wait-For-End([int]$After) {
    Wait-For {
        $state = Request-Browser '/snapshot'
        $events = @($state.dom | Select-Object -Skip $After)
        if ($state.focused -and ($events | Where-Object { $_.type -eq 'compositionend' }) -and
            ($events | Where-Object { $_.type -eq 'input' -and $_.isTrusted }) -and
            ($state.dom | Select-Object -Last 1).type -eq 'keyup') { $state }
    } 'Chromium did not report finished composition, trusted input and key release.'
}

function Read-BrowserSearchAction([int]$After, [string]$EventType, [string]$Key, [string]$Value) {
    Wait-For {
        $state = Request-Browser '/snapshot'
        $end = $state.dom | Select-Object -Skip $After | Select-Object -Last 1
        if ($state.focused -and $state.value -ceq $Value -and $end.type -eq $EventType -and
            (!$Key -or $end.key -ceq $Key)) { $state }
    } 'Chromium did not observe the completed search action.'
}

$outputPath = [IO.Path]::GetFullPath($Output)
$artifactBase = Join-Path ([IO.Path]::GetDirectoryName($outputPath)) ([IO.Path]::GetFileNameWithoutExtension($outputPath))
$readyPath = "$artifactBase.ready.json"
if ((Test-Path -LiteralPath $readyPath) -or (Test-Path -LiteralPath $outputPath)) {
    throw 'Choose a fresh output name for the browser IME run.'
}
$originalWindow = [FieldImeWindows]::GetForegroundWindow()
if ($originalWindow -eq [IntPtr]::Zero) { throw 'An interactive foreground window is required.' }
$originalThread = [FieldImeWindows]::GetWindowThreadProcessId($originalWindow, [IntPtr]::Zero)
$originalLayout = [FieldImeWindows]::GetKeyboardLayout($originalThread)
$clipboardSequence = [FieldImeWindows]::GetClipboardSequenceNumber()
$dpiContext = [EditorImeGeometry]::SetThreadDpiAwarenessContext([IntPtr]::new(-4))
$receipt = [ordered]@{
    ime = 'Microsoft Pinyin'
    keyboardInput = 'Win32 SendInput'
    observedAt = [DateTimeOffset]::Now.ToString('o')
    moved = [bool]$Moved
    cases = [Collections.Generic.List[object]]::new()
}
try {
    if ($dpiContext -eq [IntPtr]::Zero) { throw 'Per-monitor DPI awareness is unavailable for the probe.' }
    $launcher = [Diagnostics.ProcessStartInfo]::new((Get-Command $Node).Source)
    $launcher.UseShellExecute = $false
    $launcher.CreateNoWindow = $true
    foreach ($arg in "$PSScriptRoot/../reference/windows-ime-editor-reference.mjs", $Dependencies, $readyPath) {
        $launcher.ArgumentList.Add($arg)
    }
    if ($SearchField) { $launcher.ArgumentList.Add('--search') }
    $parent = [Diagnostics.Process]::Start($launcher)
    $connection = Wait-For {
        if ($parent.HasExited) { throw "The browser launcher exited with code $($parent.ExitCode)." }
        if (Test-Path -LiteralPath $readyPath) { Get-Content -Raw -LiteralPath $readyPath | ConvertFrom-Json }
    } 'The pinned browser fixture did not start.' 20000
    $receipt.browser = $connection.browser
    $receipt.upstream = $connection.upstream
    $headers = @{Authorization = 'Bearer ' + $connection.token}
    $testWindow = Wait-For {
        foreach ($title in $connection.title, ($connection.title + ' - Chromium')) {
            $handle = [FieldImeWindows]::FindFixtureWindow($connection.processId, $title)
            if ($handle -ne [IntPtr]::Zero) { return $handle }
        }
    } 'The dedicated browser process has no matching visible fixture window.'
    $testThread = [FieldImeWindows]::GetWindowThreadProcessId($testWindow, [IntPtr]::Zero)
    $initialLayout = [FieldImeWindows]::GetKeyboardLayout($testThread)
    $layout = [FieldImeWindows]::Layouts() | Where-Object { ($_.ToInt64() -band 0xFFFF) -eq 0x0804 } | Select-Object -First 1
    if (!$layout -or ![FieldImeWindows]::ImmIsIME($layout)) { throw 'A loaded zh-CN IME is required.' }
    $receipt.layout = '{0:X8}' -f $layout.ToInt64()
    [EditorImeGeometry]::SizeClient($testWindow, 1000, 400)
    $viewport = Wait-For {
        $current = Request-Browser '/viewport'
        if ($current[0] -eq 1000 -and $current[1] -gt 0 -and $current[2] -eq 1) { ,$current }
    } 'Chromium did not reach the 1000px reference width and 1x scale.'
    [EditorImeGeometry]::SizeClient($testWindow, 1000, (800 - $viewport[1]))
    $null = Wait-For {
        $current = Request-Browser '/viewport'
        $current[0] -eq 1000 -and $current[1] -eq 400 -and $current[2] -eq 1
    } 'Chromium did not reach the 1000 × 400 reference viewport.'
    [EditorImeGeometry]::Place($testWindow, $Moved)
    $window = [System.Windows.Automation.AutomationElement]::FromHandle($testWindow)
    $null = [FieldImeWindows]::SetForegroundWindow($testWindow)
    if ([FieldImeWindows]::GetForegroundWindow() -ne $testWindow) {
        [EditorImeGeometry]::SetTopmost($testWindow, $true)
        try {
            $client = [EditorImeGeometry]::ClientBounds($testWindow)
            [FieldImeWindows]::ClickOwned($testWindow, $client[0] + 20, $client[1] + 80)
        } finally {
            [EditorImeGeometry]::SetTopmost($testWindow, $false)
        }
    }
    $null = Wait-For { [FieldImeWindows]::GetForegroundWindow() -eq $testWindow } 'The fixture did not gain the foreground.'
    [FieldImeWindows]::RequestLayout($testWindow, $layout)
    $null = Wait-For { [FieldImeWindows]::GetKeyboardLayout($testThread) -eq $layout } 'The browser did not activate its zh-CN layout.'
    $receipt.windowDpi = [EditorImeGeometry]::GetDpiForWindow($testWindow)

    $cases = if ($SearchField) { 'search' } else { 'single', 'newline', 'wrapped', 'scrolled' }
    foreach ($case in $cases) {
        $uiaName = if ($SearchField) { 'Query' } elseif ($case -eq 'single') { 'Title' } else { 'Notes' }
        $sample = [ordered]@{ name = $case; origin = Prepare-BrowserEditor $case 'origin' }
        $receipt.cases.Add($sample)
        $sample.originClient = Capture-Caret "$case-first"
        $sample.baseline = Prepare-BrowserEditor $case 'target'
        $sample.client = Capture-Caret "$case-baseline"
        $sample.baselineUia = Read-UiaEditor $uiaName

        $sample.cancelPreedit = Observe-Composition 'shijie' "^shi'?jie$" "$case-cancel-preedit"
        [FieldImeWindows]::Press($testWindow, 0x1B)
        $sample.canceled = Wait-For-End $sample.cancelPreedit.state.dom.Count
        $sample.postCancelClient = Capture-Client "$case-post-cancel" -Baseline

        $null = Prepare-BrowserEditor $case 'target'
        $sample.selectionPreedit = Observe-Composition 'nihao' "^ni'?hao$" "$case-selection-preedit"
        [FieldImeWindows]::Press($testWindow, 0x31)
        $sample.selected = Wait-For-End $sample.selectionPreedit.state.dom.Count
        $sample.selectedUia = Read-UiaEditor $uiaName

        $null = Prepare-BrowserEditor $case 'target'
        $sample.returnPreedit = Observe-Composition 'nihao' "^ni'?hao$" "$case-return-preedit"
        [FieldImeWindows]::Press($testWindow, 0x0D)
        $sample.firstReturn = Wait-For-End $sample.returnPreedit.state.dom.Count
        [FieldImeWindows]::Press($testWindow, 0x0D)
        $sample.plainReturn = Wait-For {
            $state = Request-Browser '/snapshot'
            $newEvents = @($state.dom | Select-Object -Skip $sample.firstReturn.dom.Count)
            if (($newEvents | Where-Object { $_.type -eq 'keydown' -and $_.key -eq 'Enter' -and !$_.isComposing }) -and
                ($state.dom | Select-Object -Last 1).type -eq 'keyup') { $state }
        } 'Chromium did not observe the ordinary Return release.'
        if ($SearchField) {
            [FieldImeWindows]::Press($testWindow, 0x1B)
            $sample.escapeClear = Read-BrowserSearchAction $sample.plainReturn.dom.Count 'keyup' 'Escape' ''
            [FieldImeWindows]::Press($testWindow, 0x1B)
            $sample.emptyEscape = Read-BrowserSearchAction $sample.escapeClear.dom.Count 'keyup' 'Escape' ''

            $sample.pointerStart = Prepare-BrowserEditor $case 'target'
            $button = $sample.pointerStart.clearButton
            if (!$button) { throw 'Chromium did not expose the clear button.' }
            $client = [EditorImeGeometry]::ClientBounds($testWindow)
            $viewportTop = $client[3] - $sample.pointerStart.viewport[1]
            $sample.pointerPoint = @(
                [int]($client[0] + ($button[0] + $button[2]) / 2),
                [int]($viewportTop + ($button[1] + $button[3]) / 2)
            )
            [FieldImeWindows]::ClickOwned($testWindow, $sample.pointerPoint[0], $sample.pointerPoint[1])
            $sample.pointerClear = Read-BrowserSearchAction $sample.pointerStart.dom.Count 'pointerup' '' ''
        }
    }
} catch {
    $receipt.failure = $_.Exception.GetBaseException().Message
    $receipt.failureLine = $_.InvocationInfo.ScriptLineNumber
    if ($connection -and $case) {
        try { $receipt.lastObservation = Request-Browser '/snapshot' }
        catch { $receipt.observationError = $_.Exception.GetBaseException().Message }
    }
} finally {
    if ($testWindow -and $initialLayout -and !$parent.HasExited) {
        try {
            if ([FieldImeWindows]::GetKeyboardLayout($testThread) -ne $initialLayout) {
                [FieldImeWindows]::RequestLayout($testWindow, $initialLayout)
            }
            $null = Wait-For { [FieldImeWindows]::GetKeyboardLayout($testThread) -eq $initialLayout } 'The browser layout did not restore.' 1500
            $receipt.testLayoutRestored = $true
        } catch { $receipt.testLayoutRestored = $false }
    }
    if ($parent) {
        if (!$parent.HasExited) {
            if ($connection) {
                try { $null = Request-Browser '/close' }
                catch { $receipt.cleanupError = $_.Exception.GetBaseException().Message }
            }
            if (!$parent.WaitForExit(5000)) { $parent.Kill($true); $null = $parent.WaitForExit(2000) }
        }
        $parent.Dispose()
    }
    if ([FieldImeWindows]::GetForegroundWindow() -in @($testWindow, $originalWindow, [IntPtr]::Zero)) {
        $null = [FieldImeWindows]::SetForegroundWindow($originalWindow)
    }
    $receipt.foregroundRestored = [FieldImeWindows]::GetForegroundWindow() -eq $originalWindow
    $receipt.originalLayoutUnchanged = [FieldImeWindows]::GetKeyboardLayout($originalThread) -eq $originalLayout
    $receipt.clipboardUnchanged = [FieldImeWindows]::GetClipboardSequenceNumber() -eq $clipboardSequence
    if ($dpiContext -ne [IntPtr]::Zero) { $null = [EditorImeGeometry]::SetThreadDpiAwarenessContext($dpiContext) }
    $receipt | ConvertTo-Json -Depth 16 | Set-Content -LiteralPath $outputPath -Encoding utf8
}
if ($receipt.failure -or !$receipt.testLayoutRestored -or !$receipt.foregroundRestored -or
    !$receipt.originalLayoutUnchanged -or !$receipt.clipboardUnchanged) {
    Write-Output "Browser IME probe failed. See $outputPath"
    exit 1
}
Write-Output "Browser IME interaction probe passed. See $outputPath"
exit 0
