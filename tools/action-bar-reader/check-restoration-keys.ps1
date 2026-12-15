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
$railScript = Join-Path (Split-Path $PSScriptRoot) 'linux/wayland-outgoing-rail-input.ps1'
New-Item -ItemType Directory -Path $Output | Out-Null

function Wait-For([string]$Reason, [scriptblock]$Condition, [int]$Milliseconds = 10000) {
    $watch = [Diagnostics.Stopwatch]::StartNew()
    do {
        $result = & $Condition
        if ($result) { return $result }
        Start-Sleep -Milliseconds 22
    } while ($watch.ElapsedMilliseconds -lt $Milliseconds)
    throw "Timed out waiting for $Reason"
}

function Read-Rail {
    $pending = $rail.StandardOutput.ReadLineAsync()
    if (!$pending.Wait(6000)) { throw 'The fixture input helper did not reply' }
    if (!$pending.Result -or $pending.Result.StartsWith('error ')) {
        throw "Fixture input helper failed: $($pending.Result)"
    }
    $pending.Result
}

function Send-Rail([string]$Operation, [hashtable]$Fields = @{}) {
    $message = @{ op = $Operation } + $Fields
    $rail.StandardInput.WriteLine(($message | ConvertTo-Json -Compress))
    $reply = Read-Rail
    "$([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()) $($message | ConvertTo-Json -Compress) $reply" |
        Add-Content -LiteralPath (Join-Path $session 'input.log')
    $reply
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
    $focus = [Windows.Automation.AutomationElement]::FocusedElement
    $copy = Get-BarElement $root 'Copy' $fixture.Id
    [ordered]@{
        app = $App
        focus = if ($focus -and $focus.Current.ProcessId -eq $fixture.Id) { Read-BarElement $focus }
        copy = if ($copy) { Read-BarElement $copy }
    }
}

function Press-Key([string]$InputKey) {
    $shift = $InputKey -eq 'Shift+Tab'
    $operation = if ($InputKey -eq 'ArrowDown') { 'arrow-down' } else { 'tab' }
    if ($shift) { $null = Send-Rail shift @{ source = $hwnd; down = $true } }
    try {
        $null = Send-Rail $operation @{ source = $hwnd; down = $true }
        $null = Send-Rail $operation @{ source = $hwnd; down = $false }
    } finally {
        if ($shift) { $null = Send-Rail shift @{ source = $hwnd; down = $false } }
    }
    Start-Sleep -Milliseconds 230
}

foreach ($life in $Lifetime) {
    foreach ($inputKey in $Key) {
        $session = Join-Path $Output "$life-$($inputKey.Replace('+','-'))"
        New-Item -ItemType Directory -Path $session | Out-Null
        $session = (Resolve-Path -LiteralPath $session).Path
        $commands = [Collections.Generic.List[string]]::new()
        $inputInfo = [Diagnostics.ProcessStartInfo]::new((Join-Path $PSHOME 'pwsh.exe'))
        foreach ($argument in @('-NoProfile','-NonInteractive','-File',$railScript)) { $inputInfo.ArgumentList.Add($argument) }
        $inputInfo.RedirectStandardInput = $true
        $inputInfo.RedirectStandardOutput = $true
        $inputInfo.CreateNoWindow = $true
        $rail = [Diagnostics.Process]::Start($inputInfo)
        $fixture = $null
        try {
            if ((Read-Rail) -ne 'ready') { throw 'Fixture input helper was not ready' }
            $launch = [Diagnostics.ProcessStartInfo]::new($clientPath)
            $launch.ArgumentList.Add('--collection-restoration-keys')
            $launch.ArgumentList.Add($session)
            $launch.Environment['SLINT_SLOW_ANIMATIONS'] = [string]$ActionBarSlowdown
            $fixture = [Diagnostics.Process]::Start($launch)
            $hwnd = Wait-For 'fixture HWND' { $fixture.Refresh(); $fixture.MainWindowHandle.ToInt64() }
            $root = [Windows.Automation.AutomationElement]::FromHandle([IntPtr]$hwnd)
            if ($root.Current.ProcessId -ne $fixture.Id) { throw 'HWND does not belong to the fixture' }
            if ([long](Send-Rail focus @{ hwnd = $hwnd }) -ne $hwnd) { throw 'Fixture did not gain foreground' }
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
            $null = Wait-For 'Copy restored from clipping' { !$copy.Current.IsOffscreen }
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
            $result = [ordered]@{
                protocol='windows'; pid=$fixture.Id; hwnd=$hwnd; executableSha256=$hash
                lifetime=$life; key=$inputKey; before=$before; firstClip=$firstClip; reversal=$reversed; finalClip=$finalClip
                closed=$closed; first=$first; second=$second
            }
            $result | ConvertTo-Json -Depth 16 | Set-Content -LiteralPath (Join-Path $session 'restoration.json')
            Send-Command 'quit'
        } finally {
            $rail.StandardInput.Close()
            if (!$rail.WaitForExit(2500)) { $rail.Kill() }
            if ($fixture -and !$fixture.WaitForExit(2500)) { $fixture.Kill() }
        }
    }
}
