# SPDX-License-Identifier: Apache-2.0
# Loaded inside the project-owned isolated NVDA desktop runner.

Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
public static class FormReaderBounds {
    [StructLayout(LayoutKind.Sequential)]
    struct Rect { public int left, top, right, bottom; }
    [DllImport("user32.dll", SetLastError = true)]
    static extern bool GetWindowRect(IntPtr window, out Rect rectangle);
    public static int[] Of(IntPtr window) {
        Rect rect;
        if (!GetWindowRect(window, out rect)) throw new Win32Exception(Marshal.GetLastWin32Error());
        return new int[] { rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top };
    }
}
'@

function Read-FormProvider([IntPtr]$Window) {
    $state = & $UiaProbe --form-reader $Window.ToInt64() 2>&1
    if ($LASTEXITCODE -ne 0) { throw "Could not read UIA from the focused Form fixture. $($state -join ' ')" }
    $state | ConvertFrom-Json -AsHashtable
}

function Focus-FormControl([IntPtr]$Window, [string]$Name) {
    $diagnostic = & $UiaProbe --form-reader $Window.ToInt64() $Name 2>&1
    if ($LASTEXITCODE -ne 0) { throw "Could not focus $Name in the Form fixture. $($diagnostic -join ' ')" }
}

function Start-FormEventProbe([IntPtr]$Window) {
    $events = Join-Path $SessionDir 'form-uia-events.jsonl'
    $stop = Join-Path $SessionDir 'native-uia-stop'
    $start = @{
        FilePath = $UiaProbe
        ArgumentList = @('--form-reader-events', $Window.ToInt64(), ('"' + $stop + '"'))
        WindowStyle = 'Hidden'
        PassThru = $true
        RedirectStandardOutput = $events
        RedirectStandardError = Join-Path $SessionDir 'form-uia-events.stderr.log'
    }
    $script:observer = Start-Process @start
    $null = Wait-For 'the Form UIA event subscriptions' {
        if ($script:observer.HasExited) { throw 'The Form UIA event probe exited before readiness.' }
        Fixture-Records $events | Where-Object event -eq 'ready' | Select-Object -First 1
    }
}

function Set-ReaderStep([string]$Name, [IntPtr]$Window, [int]$Owner, [string]$Step) {
    $target = @{phase = $Name; window = $Window.ToInt64(); process = $Owner; step = $Step} | ConvertTo-Json -Compress
    [IO.File]::WriteAllText("$targetFile.next", $target)
    [IO.File]::Move("$targetFile.next", $targetFile, $true)
}

function Capture-FormWindow([IntPtr]$Window, [string]$Step) {
    if ([ReaderWindow]::GetForegroundWindow() -ne $Window) { throw 'The Form fixture lost the foreground.' }
    $bounds = [FormReaderBounds]::Of($Window)
    $image = [Drawing.Bitmap]::new($bounds[2], $bounds[3])
    try {
        $graphics = [Drawing.Graphics]::FromImage($image)
        try { $graphics.CopyFromScreen($bounds[0], $bounds[1], 0, 0, $image.Size) }
        finally { $graphics.Dispose() }
        $image.Save((Join-Path $SessionDir "$Step.png"), [Drawing.Imaging.ImageFormat]::Png)
    } finally { $image.Dispose() }
}

function Read-FormApp([string]$Name) {
    if ($Name -eq 'browser') {
        Get-Content -LiteralPath (Join-Path $SessionDir 'browser-state.json') -Raw | ConvertFrom-Json -AsHashtable
    } else {
        Fixture-Records (Join-Path $SessionDir 'native.jsonl') |
            Where-Object event -eq 'validation' | Select-Object -Last 1
    }
}

function Invoke-FormReaderSequence([string]$Name, [IntPtr]$Window, [int]$Owner) {
    $result = [ordered]@{
        client = if ($Name -eq 'browser') { 'browser' } else { $FormMode }
        window = $Window.ToInt64()
        process = $Owner
        windows = (Get-ItemProperty 'HKLM:/SOFTWARE/Microsoft/Windows NT/CurrentVersion').DisplayVersion
        phases = [Collections.Generic.List[object]]::new()
    }
    $tracePath = Join-Path $SessionDir 'form-phases.json'
    $steps = @(
        @{step = 'initial-help'; anchor = 'Reset'; expected = 'Title'; focus = 'Title'}
        @{step = 'first-invalid'; anchor = 'Submit'; expected = 'Title'; key = '{ENTER}'}
        @{step = 'repeat-invalid'; expected = 'Title'; key = '{ENTER}'}
        @{step = 'typing-title'; expected = 'Title'; key = 'Atlas'}
        @{step = 'corrected-title'; anchor = 'Reset'; expected = 'Title'; focus = 'Title'}
        @{step = 'next-invalid'; expected = 'Notes'; key = '{ENTER}'}
        @{step = 'reset'; anchor = 'Reset'; expected = 'Reset'; key = '{ENTER}'}
        @{step = 'reset-notes'; expected = 'Notes'; focus = 'Notes'}
    )
    try {
        foreach ($item in $steps) {
            $step = $item.step
            if ($item.anchor) {
                Set-ReaderStep $Name $Window $Owner "$step-setup"
                Focus-FormControl $Window $item.anchor
                $null = Wait-For "$($item.anchor) in NVDA before $step" {
                    Fixture-Records $speechFile | Where-Object {
                        $_.event -eq 'focus' -and $_.phase -eq $Name -and
                        $_.step -eq "$step-setup" -and $_.name -ceq $item.anchor
                    } | Select-Object -Last 1
                }
                Start-Sleep -Milliseconds 350
            }
            $before = Read-FormProvider $Window
            Set-ReaderStep $Name $Window $Owner $step
            $from = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
            if ($item.focus) { Focus-FormControl $Window $item.focus }
            else { Send-FixtureKey $Window $item.key }
            Start-Sleep -Milliseconds 1050
            $provider = Read-FormProvider $Window
            $app = Read-FormApp $Name
            $to = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
            Set-ReaderStep $Name $Window $Owner 'between-actions'
            $result.phases.Add([ordered]@{
                step = $step; from = $from; to = $to; before = $before; provider = $provider; app = $app
            })
            if ($provider.focus.Trim() -cne $item.expected) { throw "Unexpected UIA focus after $step." }
            Capture-FormWindow $Window $step
        }
    } finally {
        $result | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath $tracePath -Encoding utf8
    }
}
