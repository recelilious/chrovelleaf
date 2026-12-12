# SPDX-License-Identifier: Apache-2.0
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Executable,
    [Parameter(Mandatory)][string]$Output,
    [Parameter(Mandatory)][ValidateSet('stock','prepared')][string]$Mode,
    [switch]$WinitOnly
)

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/../fixture-window.ps1"
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
Add-Type -Path "$PSScriptRoot/input.cs"
$directory = [IO.Path]::GetFullPath($Output)
if (Test-Path -LiteralPath $directory) { throw 'Use a new output directory.' }
[IO.Directory]::CreateDirectory($directory) | Out-Null
$fw = [Chrovelleaf.FixtureWindow]
$uia = [Windows.Automation.AutomationElement]
$before = $fw::GetForegroundWindow()
$beforeOwner = [PacketInput]::Owner($before)
if (!$beforeOwner) { throw 'An interactive foreground window is required.' }
$clipboard = [PacketInput]::GetClipboardSequenceNumber()
if ($clipboard -eq 0) { throw 'Could not read the interactive clipboard sequence.' }
$packets = 'A漢١𝟏.𞥑𑁧😀😀Z'
$stockText = 'A漢١.Z'
$matching = $Mode -eq 'prepared'
$deliveredText = if ($matching) { $packets } else { $stockText }
$start = [Diagnostics.ProcessStartInfo]::new((Resolve-Path -LiteralPath $Executable).Path)
$start.UseShellExecute = $false
$start.CreateNoWindow = $true
$trace = Join-Path $directory 'winit.jsonl'
if ($WinitOnly) {
    $start.ArgumentList.Add('--winit-packet-events')
    $start.ArgumentList.Add($trace)
} else {
    $start.ArgumentList.Add('--unicode-packets')
    $start.ArgumentList.Add($directory)
}
$start.ArgumentList.Add($before.ToInt64().ToString())
$start.ArgumentList.Add($beforeOwner.ToString())
$rows = [Collections.Generic.List[object]]::new()
$script:ordinal = 0

function Same($Actual, $Expected, [string]$Message) {
    $a = ConvertTo-Json -Compress -Depth 7 -InputObject $Actual
    $e = ConvertTo-Json -Compress -Depth 7 -InputObject $Expected
    if ($a -cne $e) { throw "$Message expected $e and observed $a" }
}

function Owned-Window([string]$Title) {
    $name = [Windows.Automation.PropertyCondition]::new($uia::NameProperty, $Title)
    $process = [Windows.Automation.PropertyCondition]::new($uia::ProcessIdProperty, $child.Id)
    $filter = [Windows.Automation.AndCondition]::new($name, $process)
    $deadline = [DateTime]::UtcNow.AddSeconds(12)
    do {
        $window = $uia::RootElement.FindFirst([Windows.Automation.TreeScope]::Children, $filter)
        if ($window -and $window.Current.NativeWindowHandle -and $window.Current.BoundingRectangle.Width -gt 100) { return $window }
        if ($child.HasExited) { throw "Owned client exited $($child.ExitCode)." }
        Start-Sleep -Milliseconds 40
    } while ([DateTime]::UtcNow -lt $deadline)
    throw "Owned fixture window '$Title' did not appear."
}

function Activate($Window) {
    [IntPtr]$handle = $Window.Current.NativeWindowHandle
    if ($fw::GetForegroundWindow() -ne $handle) {
        $null = $fw::SetForegroundWindow($handle)
        if ($fw::GetForegroundWindow() -ne $handle) {
            $rect = $Window.Current.BoundingRectangle
            if (!$fw::ActivateHitPoint($handle, [int]($rect.Left+$rect.Width/2), [int]($rect.Top+22))) {
                throw 'Could not activate the owned fixture.'
            }
        }
    }
    if ($fw::GetForegroundWindow() -ne $handle) { throw 'Fixture lost foreground.' }
    return $handle
}

function State([string]$Operation = 'state', [int]$Window = 0, [hashtable]$Options = @{}) {
    $id = $script:ordinal++
    $options['op'] = $Operation
    $options['window'] = $Window
    $tmp = Join-Path $directory "$id.requesting"
    [IO.File]::WriteAllText($tmp, ($Options | ConvertTo-Json -Compress))
    [IO.File]::Move($tmp, (Join-Path $directory "$id.req"))
    $path = Join-Path $directory "$id.json"
    $deadline = [DateTime]::UtcNow.AddSeconds(6)
    while (!(Test-Path -LiteralPath $path)) {
        if ($child.HasExited -or [DateTime]::UtcNow -gt $deadline) { throw "Fixture did not answer $Operation." }
        Start-Sleep -Milliseconds 16
    }
    return Get-Content -Raw -LiteralPath $path | ConvertFrom-Json -AsHashtable
}

function Confirm-Editor([IntPtr]$Handle, [string]$Editor, [int]$Window = 0) {
    $current = State -Window $Window
    Same $current.editor $Editor 'Native fixture focus'
    $owner = $uia::FocusedElement
    if ($fw::GetForegroundWindow() -ne $Handle -or $owner.Current.ProcessId -ne $child.Id) {
        throw 'UI Automation focus escaped the owned fixture.'
    }
    return $current
}

function Send-Text([IntPtr]$Handle, [string]$Text) { [PacketInput]::Text($Handle, $child.Id, $Text) }
function Send-Key([IntPtr]$Handle, [int]$Key) { [PacketInput]::Key($Handle, $child.Id, $Key) }
function Send-Units([IntPtr]$Handle, [int[]]$Units) { [PacketInput]::Units($Handle, $child.Id, $Units) }
function After-Input([int]$Window = 0) { Start-Sleep -Milliseconds 90; State -Window $Window }

function Check-Winit {
    $handle = Activate (Owned-Window 'Chrovelleaf packet events')
    Send-Key $handle 0x41
    Send-Text $handle $packets
    Start-Sleep -Milliseconds 150
    Send-Key $handle 0x1b
    if (!$child.WaitForExit(5000) -or $child.ExitCode) { throw 'The winit probe did not exit successfully.' }
    $events = @(Get-Content -LiteralPath $trace | ForEach-Object { $_ | ConvertFrom-Json -AsHashtable })
    $packetRows = @($events | Where-Object { $_.kind -eq 'key' -and $_.logical -eq 'Unidentified(Windows(0x00E7))' })
    $packetMessages = @($events | Where-Object { $_.kind -eq 'message' -and $_.name -eq 'KEYDOWN' -and $_.value -eq 0xe7 })
    $physical = @($events | Where-Object { $_.kind -eq 'key' -and $_.state -eq 'Pressed' -and $_.logical -match '^Character' })
    Same $physical.Count 1 'Physical letter count'
    if (!$physical[0].text) { throw 'Physical letter had no text.' }
    Same $packetMessages.Count $packets.Length 'Native VK_PACKET presses'
    Same $packetRows.Count (2 * $packets.Length) 'Winit packet transitions'
    $chars = @($events | Where-Object { $_.kind -eq 'message' -and $_.name -eq 'CHAR' })
    Same @($chars[1..$packets.Length] | ForEach-Object { $_.value }) @($packets.ToCharArray() | ForEach-Object { [int]$_ }) 'Win32 UTF-16 units'
    Same ($packetRows.text -join '') $deliveredText 'Winit text'
    Same ($packetRows.allModifiers -join '') $deliveredText 'Winit text with modifiers'
    Same @($packetRows | Where-Object { $_.state -eq 'Released' -and ($_.text -or $_.allModifiers) }).Count 0 'Packet release text'
    Same @($events | Where-Object kind -eq 'ime').Count 0 'Packet input delivered by IME'
    $rows.Add([ordered]@{case='winit'; rawUnits=$packets.Length; delivered=$deliveredText})
}

function Check-Application {
    $primary = Owned-Window 'Chrovelleaf Unicode packets A'
    $handle = Activate $primary
    foreach ($editor in 'single','multiline','plain','readonly') {
        $null = State reset -Options @{editor=$editor}
        $initial = Confirm-Editor $handle $editor
        Send-Text $handle $packets
        $after = After-Input
        $text = if ($editor -eq 'readonly') { 'seed' } else { $deliveredText }
        Same $after[$editor] $text "$editor replacement"
        Same $after.events.Count $(if ($editor -eq 'readonly') { 0 } else { [Globalization.StringInfo]::new($text).LengthInTextElements }) "$editor edit count"
        if ($editor -ne 'readonly') {
            Same $after.events[-1][0] $editor "$editor callback owner"
            Same $after.events[-1][1] $text "$editor callback text"
        }
        $rows.Add([ordered]@{case=$editor; initial=$initial; final=$after})
    }

    $null = State reset -Options @{seed='abZcd'}
    $null = Confirm-Editor $handle 'single'
    Send-Key $handle 0x24
    Send-Key $handle 0x27
    Send-Key $handle 0x27
    [PacketInput]::ShiftKey($handle, $child.Id, 0x27)
    Send-Text $handle '😀'
    $replacement = After-Input
    Same $replacement.single $(if ($matching) { 'ab😀cd' } else { 'abZcd' }) 'Partial selection replacement'
    Same $replacement.events.Count $(if ($matching) { 1 } else { 0 }) 'Partial replacement callback count'
    Send-Text $handle '+'
    $caret = After-Input
    Same $caret.single $(if ($matching) { 'ab😀+cd' } else { 'ab+cd' }) 'Caret after a supplementary scalar'
    Same $caret.events.Count $(if ($matching) { 2 } else { 1 }) 'Caret follow-up callback count'
    $rows.Add([ordered]@{case='selection-and-caret'; replacement=$replacement; final=$caret})

    $math = '𝟏𝟐𝟑𝟒.𝟓'
    $adlam = '𞥑𞥒𞥓𞥔,𞥕'
    $brahmi = '𑁧𑁨𑁩𑁪.𑁫'
    foreach ($case in @(
        @('en-US','1234.5','1234.5',$true), @('ar-EG','١٢٣٤٫٥','١٢٣٤٫٥',$true),
        @('en-u-nu-mathbold',$math,'.',$false), @('fr-u-nu-adlm',$adlam,',',$false), @('en-US-u-nu-brah',$brahmi,'.',$false)
    )) {
        $locale,$input,$stock,$valid = $case
        $null = State reset -Options @{editor='number'; locale=$locale}
        $initial = Confirm-Editor $handle 'number'
        Send-Text $handle $input
        $draft = After-Input
        Same $draft.draft $(if ($matching) { $input } else { $stock }) "$locale numeric draft"
        Same $draft.model 12.5 "$locale pending model"
        Same $draft.events.Count 0 "$locale early change"
        Send-Key $handle 13
        $commit = After-Input
        Same $commit.editor 'number' "$locale Enter focus"
        Same $commit.model $(if ($valid) { 1234.5 } else { 12.5 }) "$locale committed model"
        Same $commit.events.Count $(if ($valid) { 1 } else { 0 }) "$locale changes"
        if ($valid) {
            Same $commit.events[0][0] 'number' "$locale callback owner"
            Same $commit.events[0][1] 1234.5 "$locale callback value"
        }
        if (!$valid) { Same $commit.draft $initial.draft "$locale invalid draft reset" }
        Send-Key $handle 9
        $final = After-Input
        if ($final.editor -eq 'number') { throw 'Tab did not leave the number editor.' }
        Same $final.events $commit.events "$locale duplicate on blur"
        $rows.Add([ordered]@{case=$locale; initial=$initial; draft=$draft; commit=$commit; final=$final})
    }

    $null = State reset
    $null = Confirm-Editor $handle 'single'
    Send-Units $handle @(0xDE00,0xD835,0xD83D)
    $partial = After-Input
    Same $partial.single 'seed' 'Unpaired surrogates'
    Same $partial.events.Count 0 'Unpaired edits'
    Send-Units $handle @(0xDE00)
    $joined = After-Input
    Same $joined.single $(if ($matching) { '😀' } else { 'seed' }) 'Separate packet calls and latest leading surrogate'
    Same $joined.events.Count $(if ($matching) { 1 } else { 0 }) 'Joined edit count'
    $rows.Add([ordered]@{case='malformed-and-split'; partial=$partial; final=$joined})

    $null = State reset
    Send-Units $handle @(0xD83D)
    Send-Text $handle '!'
    Send-Units $handle @(0xDE00)
    $interrupted = After-Input
    Same $interrupted.single '!' 'BMP packet interrupts a half'
    Same $interrupted.events.Count 1 'BMP interrupt edit count'
    $rows.Add([ordered]@{case='bmp-interrupt'; final=$interrupted})

    foreach ($method in 'tab','host-focus') {
        $null = State reset
        $null = Confirm-Editor $handle 'single'
        Send-Units $handle @(0xD83D)
        $startState = After-Input
        Same $startState.single 'seed' "$method leading surrogate"
        if ($method -eq 'tab') { Send-Key $handle 9 } else { $null = State focus -Options @{editor='multiline'} }
        Start-Sleep -Milliseconds 65
        $null = Confirm-Editor $handle 'multiline'
        Send-Units $handle @(0xDE00)
        $after = After-Input
        Same $after.multiline 'seed' "$method does not transfer a pending half"
        Same $after.events.Count 0 "$method emits no edit"
        Send-Text $handle 'ok😀'
        $valid = After-Input
        if (!$valid.multiline.EndsWith($(if ($matching) { 'ok😀' } else { 'ok' }))) { throw "$method dropped the subsequent valid text." }
        $rows.Add([ordered]@{case=$method; partial=$startState; interrupted=$after; final=$valid})
    }

    $null = State reset
    $null = Confirm-Editor $handle 'single'
    Send-Units $handle @(0xD83D)
    $null = After-Input
    $null = State activate 1
    $secondary = Owned-Window 'Chrovelleaf Unicode packets B'
    $other = Activate $secondary
    $null = State reset 1
    $null = Confirm-Editor $other 'single' 1
    Send-Units $other @(0xDE00)
    $destination = After-Input 1
    Same $destination.single 'seed' 'No cross-window pairing'
    Same $destination.events.Count 0 'Cross-window edit count'
    $null = State activate
    $handle = Activate $primary
    $null = Confirm-Editor $handle 'single'
    Send-Units $handle @(0xDE00)
    $returned = After-Input
    Same $returned.single 'seed' 'Returning to a native window clears its previous half'
    Same $returned.events.Count 0 'Returning to a native window emits no edit'
    $rows.Add([ordered]@{case='native-window'; other=$destination; final=$returned})
    $null = State quit
    if (!$child.WaitForExit(5000) -or $child.ExitCode) { throw 'The Slint probe did not exit successfully.' }
}

$child = [Diagnostics.Process]::Start($start)
$failure = $null
try {
    if ($WinitOnly) { Check-Winit } else { Check-Application }
} catch {
    $failure = $_
} finally {
    if (!$WinitOnly -and !$child.HasExited) {
        try { $null = State quit; $null = $child.WaitForExit(2000) } catch { }
    }
    if ($WinitOnly -and !$child.HasExited -and $child.CloseMainWindow()) { $null = $child.WaitForExit(2000) }
    if (!$child.HasExited) { $child.Kill(); $child.WaitForExit() }
    $foreground = $fw::GetForegroundWindow()
    if ($foreground -eq [IntPtr]::Zero -or [PacketInput]::Owner($foreground) -eq $child.Id) {
        $null = $fw::SetForegroundWindow($before)
    }
    $restored = $fw::GetForegroundWindow() -eq $before
    $unchanged = $clipboard -eq [PacketInput]::GetClipboardSequenceNumber()
    [ordered]@{
        mode=$Mode; executableSha256=(Get-FileHash -LiteralPath $start.FileName).Hash.ToLowerInvariant()
        windowsBuild=[Environment]::OSVersion.Version.ToString(); foregroundRestored=$restored
        interactiveClipboardUnchanged=$unchanged; rows=$rows
    } | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath (Join-Path $directory 'receipt.json') -Encoding utf8
    if (!$restored -or !$unchanged) { Write-Warning 'The fixture did not leave foreground and clipboard as found.' }
}
if ($failure) { throw $failure }
if (!$restored -or !$unchanged) { exit 1 }
Write-Output "Verified $($rows.Count) $Mode Unicode keyboard packet profiles."
