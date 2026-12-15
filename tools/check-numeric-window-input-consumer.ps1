# SPDX-License-Identifier: Apache-2.0
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Executable,
    [Parameter(Mandatory)][string]$Output
)

$ErrorActionPreference = 'Stop'
if (Test-Path -LiteralPath $Output) { throw 'Pass a fresh private capture directory.' }
$null = New-Item -ItemType Directory -Path $Output
$Output = (Resolve-Path -LiteralPath $Output).Path
$log = Join-Path $Output 'observer.log'
. "$PSScriptRoot/fixture-window.ps1"
Add-Type -Path "$PSScriptRoot/windows-unicode-packets/input.cs"
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -Namespace Chrovelleaf -Name CloseWindow -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hwnd, uint msg, IntPtr wparam, IntPtr lparam);
'@

$fw = [Chrovelleaf.FixtureWindow]
$uia = [Windows.Automation.AutomationElement]
$windows = @{}
$samples = [Collections.Generic.List[object]]::new()

function Wait-For([string]$Reason, [scriptblock]$Observe) {
    $deadline = [DateTime]::UtcNow.AddSeconds(5)
    do {
        if ($value = & $Observe) { return $value }
        if ($child.HasExited) { throw "Consumer exited while waiting for $Reason." }
        Start-Sleep -Milliseconds 20
    } while ([DateTime]::UtcNow -lt $deadline)
    throw "Timed out waiting for $Reason."
}

function State([string]$Marker) {
    $line = Get-Content -LiteralPath $log | Where-Object { $_ -match "^state $Marker (true|false) (true|false) -?\d+$" } |
        Select-Object -Last 1
    if (!$line) { return $null }
    $fields = $line -split ' '
    [ordered]@{ pointer = $fields[2] -eq 'true'; active = $fields[3] -eq 'true'; generation = [int]$fields[4] }
}

function Click-Before([string]$Marker) {
    $window = $windows[$Marker]
    $hwnd = [IntPtr]$window.Current.NativeWindowHandle
    $filter = [Windows.Automation.PropertyCondition]::new($uia::NameProperty, "Before $Marker")
    $before = $window.FindFirst([Windows.Automation.TreeScope]::Descendants, $filter)
    if (!$before) { throw "Missing Before $Marker." }
    $rect = $before.Current.BoundingRectangle
    if (!$fw::ActivateHitPoint($hwnd, [int]($rect.Left + $rect.Width / 2), [int]($rect.Top + $rect.Height / 2))) {
        throw "Cannot click the button in window $Marker."
    }
    Wait-For "pointer modality in $Marker" { $state = State $Marker; if ($state.active -and $state.pointer) { $state } }
}

function Key([string]$Marker, [int]$VirtualKey) {
    [PacketInput]::Key([IntPtr]$windows[$Marker].Current.NativeWindowHandle, [uint32]$child.Id, $VirtualKey)
}

function Enter-Editor([string]$Marker) {
    Key $Marker 9
    $provider = Wait-For "keyboard focus in Amount $Marker" {
        $owner = $uia::FocusedElement.Current
        if ($owner.ProcessId -eq $child.Id -and $owner.Name -eq "Amount $Marker" -and $owner.HasKeyboardFocus) {
            $owner
        }
    }
    if ($provider.ControlType.ProgrammaticName -ne 'ControlType.Edit') { throw "Unexpected focus role in $Marker." }
    $state = State $Marker
    if ($state.pointer -or !$state.active) { throw "Keyboard modality missing in $Marker." }
    $samples.Add([ordered]@{ window=$Marker; provider=$provider.Name; role=$provider.ControlType.ProgrammaticName; state=$state })
}

$env:SLINT_SCALE_FACTOR = '1'
$env:SLINT_BACKEND = 'winit-software'
$foreground = $fw::GetForegroundWindow()
$cursor = [Chrovelleaf.FixtureWindow+Point]::new()
if (!$fw::GetCursorPos([ref]$cursor)) { throw 'Cannot save the pointer position.' }
$child = Start-Process -FilePath $Executable -PassThru -WindowStyle Hidden -ArgumentList @('--trace', ('"{0}"' -f $log)) `
    -RedirectStandardOutput (Join-Path $Output 'stdout.log') -RedirectStandardError (Join-Path $Output 'stderr.log')
try {
    $pidFilter = [Windows.Automation.PropertyCondition]::new($uia::ProcessIdProperty, $child.Id)
    foreach ($marker in 'A','B') {
        $windows[$marker] = Wait-For "window $marker" {
            $uia::RootElement.FindAll([Windows.Automation.TreeScope]::Children, $pidFilter) |
                Where-Object { $_.Current.Name -eq "Numeric window input $marker" -and $_.Current.NativeWindowHandle } |
                Select-Object -First 1
        }
    }
    $aPointer = Click-Before 'A'
    Enter-Editor 'A'
    Key 'A' 0x75
    Key 'A' 38
    $null = Wait-For 'A host shortcut and value' {
        $rows = Get-Content -LiteralPath $log
        ('host A 1' -in $rows) -and ('value A 4' -in $rows)
    }
    $beforeRelease = State 'A'
    Key 'A' 13
    $releasedA = Wait-For 'A repeat cancellation' {
        $state = State 'A'
        if ($state.generation -eq $beforeRelease.generation + 1) { $state }
    }
    $bPointer = Click-Before 'B'
    $inactiveA = Wait-For 'A deactivation' {
        $state = State 'A'
        if (!$state.active -and $state.generation -eq $releasedA.generation + 1) { $state }
    }
    Enter-Editor 'B'
    Key 'B' 0x75
    Key 'B' 38
    $null = Wait-For 'B host shortcut and value' {
        $rows = Get-Content -LiteralPath $log
        ('host B 1' -in $rows) -and ('value B 10' -in $rows)
    }
    $beforeRelease = State 'B'
    Key 'B' 13
    $releasedB = Wait-For 'B repeat cancellation' {
        $state = State 'B'
        if ($state.generation -eq $beforeRelease.generation + 1) { $state }
    }
    $untouchedA = State 'A'
    if ($untouchedA.generation -ne $inactiveA.generation -or $untouchedA.active -or $untouchedA.pointer -ne $inactiveA.pointer) {
        throw 'B input changed the state of inactive window A.'
    }
    $actions = @(Get-Content -LiteralPath $log | Where-Object { $_ -match '^(host|value) ' })
    if (($actions -join ';') -ne 'host A 1;value A 4;host B 1;value B 10') {
        throw "Unexpected shortcut or value callback sequence: $($actions -join ', ')."
    }
    foreach ($marker in 'A','B') {
        $null = [Chrovelleaf.CloseWindow]::PostMessage([IntPtr]$windows[$marker].Current.NativeWindowHandle,
            0x0010,[IntPtr]::Zero,[IntPtr]::Zero)
    }
    if (!$child.WaitForExit(7000) -or $child.ExitCode) { throw 'The consumer did not exit successfully.' }
    [ordered]@{
        executableSha256=(Get-FileHash -LiteralPath $Executable).Hash.ToLowerInvariant()
        pointerA=$aPointer; pointerB=$bPointer; editors=$samples.ToArray()
        releaseA=$releasedA; inactiveA=$inactiveA; releaseB=$releasedB; independentA=$untouchedA
        actions=$actions; exitCode=$child.ExitCode
    } | ConvertTo-Json -Depth 8 | Set-Content -Encoding utf8NoBOM (Join-Path $Output 'receipt.json')
} finally {
    if (!$child.HasExited) { $child.Kill(); $child.WaitForExit() }
    $child.Dispose()
    [void]$fw::SetCursorPos($cursor.X, $cursor.Y)
    if ($foreground -ne [IntPtr]::Zero) { [void]$fw::SetForegroundWindow($foreground) }
}
