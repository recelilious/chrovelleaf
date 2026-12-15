[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$NvdaExe,
    [string]$NativeExe,
    [Parameter(Mandatory)][string]$SessionDir,
    [ValidateSet('both','browser','native')][string]$Mode = 'both',
    [switch]$ObserveUia,
    [switch]$DeepMenu,
    [switch]$ActionBar,
    [switch]$ActionBarProviderOnly,
    [switch]$MenuBrowseMode,
    [switch]$MenuRetainedUia,
    [switch]$FormValidation,
    [switch]$FormEvents,
    [switch]$TabPanel,
    [ValidateSet('stock','extended')][string]$FormMode = 'stock',
    [string]$UiaProbe,
    [string]$ReferenceDependencies
)

$ErrorActionPreference = 'Stop'
$checkout = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$common = git -C $checkout rev-parse --path-format=absolute --git-common-dir
if ($LASTEXITCODE) { throw 'Cannot locate the main checkout.' }
$localRoot = [IO.Path]::GetFullPath((Join-Path (Split-Path -Parent $common) '.project-local'))
$SessionDir = [IO.Path]::GetFullPath($SessionDir)
if (!$SessionDir.StartsWith(($localRoot + [IO.Path]::DirectorySeparatorChar), [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Keep screen-reader captures under .project-local in the main checkout.'
}
if ((Test-Path -LiteralPath $SessionDir) -or (Get-Process -Name nvda,narrator -ErrorAction SilentlyContinue)) {
    throw 'Use a new session directory and leave any active personal screen reader running.'
}
if ($FormValidation) { . (Join-Path $checkout 'tools/form-validation-reader/sequence.ps1') }
if ($ActionBarProviderOnly -and (!$ActionBar -or $Mode -ne 'native')) {
    throw 'Provider-only mode requires a native ActionBar fixture.'
}
if ($ActionBar) {
    if ($Mode -eq 'both' -or $ObserveUia -or $FormValidation -or $DeepMenu -or $TabPanel) {
        throw 'Select one ActionBar fixture per reader session.'
    }
    . (Join-Path $checkout 'tools/action-bar-reader/sequence.ps1')
}
if ($DeepMenu) {
    if ($Mode -eq 'both' -or $ObserveUia -or $FormValidation) { throw 'Select one deep Menu fixture per reader session.' }
    . (Join-Path $checkout 'tools/menu-depth-reader/sequence.ps1')
}

if ($TabPanel) {
    if ($Mode -eq 'both' -or $ObserveUia -or $FormValidation -or $DeepMenu -or $ActionBar) {
        throw 'Select one TabPanel fixture per reader session.'
    }
    . (Join-Path $checkout 'tools/tab-panel-reader/sequence.ps1')
    $env:CHROVELLEAF_READER_FOCUS_EVENTS = '1'
}

Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class ReaderWindow {
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern IntPtr FindWindow(string cls, string title);
    public static IntPtr FindTitle(string title) { return FindWindow(null, title); }
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr window, int command);
    [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr window);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out int processId);
}
'@

function Wait-For([string]$purpose, [scriptblock]$get, [int]$milliseconds = 6000) {
    $timer = [Diagnostics.Stopwatch]::StartNew()
    while ($timer.ElapsedMilliseconds -lt $milliseconds) {
        if ($value = & $get) { return $value }
        Start-Sleep -Milliseconds 35
    }
    throw "Timed out waiting for $purpose. Review only the private fixture logs."
}

function Fixture-Records([string]$file) {
    if (Test-Path -LiteralPath $file) {
        foreach ($line in Get-Content -LiteralPath $file) {
            try { if ($line.StartsWith('{')) { ConvertFrom-Json -InputObject $line } } catch { }
        }
    }
}

function Switch-Foreground([IntPtr]$window) {
    if ([ReaderWindow]::GetForegroundWindow() -ne $window) {
        $processId = 0
        [void][ReaderWindow]::GetWindowThreadProcessId($window, [ref]$processId)
        [void]$script:shell.AppActivate($processId)
        [void][ReaderWindow]::SetForegroundWindow($window)
    }
    [ReaderWindow]::GetForegroundWindow() -eq $window
}

function Send-FixtureKey([IntPtr]$window, [string]$key) {
    if ([ReaderWindow]::GetForegroundWindow() -ne $window) { throw 'The fixture lost foreground before input.' }
    $script:shell.SendKeys($key)
}

function Start-Reader {
    if ($script:reader -and !$script:reader.HasExited) { return }
    $arguments = @('--minimal','--no-sr-flag','--lang=en',"--config-path=`"$config`"","--log-file=`"$nvdaLog`"")
    $script:reader = Start-Process -FilePath $NvdaExe -ArgumentList $arguments -WindowStyle Hidden -PassThru
    $ready = Wait-For 'NVDA readiness' {
        Fixture-Records $speechFile | Where-Object event -eq 'ready' | Select-Object -First 1
    } 12000
    if ($ready.synth -ne 'espeak' -or $ready.volume -ne 0 -or ($ready.language -replace '_','-') -ne 'en-US') {
        throw "Unexpected NVDA synth, language or volume (language $($ready.language))."
    }
    $null = Wait-For 'NVDA UI Automation event registration to finish' {
        Fixture-Records $speechFile | Where-Object event -eq 'uia-ready' | Select-Object -First 1
    } 10000
}

function Stop-Reader {
    if ($script:reader -and !$script:reader.HasExited) {
        $quit = Start-Process -FilePath $NvdaExe -ArgumentList @('--quit','--minimal','--no-sr-flag',"--config-path=`"$config`"") -WindowStyle Hidden -PassThru
        [void]$quit.WaitForExit(3500)
        if (!$script:reader.WaitForExit(3500)) {
            $script:reader.Kill()
            if (!$script:reader.WaitForExit(3500)) { throw 'The portable reader did not exit.' }
        }
    }
    $script:reader = $null
}

function Stop-Observer {
    if ($script:observer -and !$script:observer.HasExited) {
        [IO.File]::WriteAllText((Join-Path $SessionDir 'native-uia-stop'), '')
        if (!$script:observer.WaitForExit(2500)) {
            $script:observer.Kill()
            [void]$script:observer.WaitForExit(2500)
        }
    }
    $script:observer = $null
}

function Start-Fixture([string]$name) {
    $stdout = Join-Path $SessionDir "$name.jsonl"
    $stderr = Join-Path $SessionDir "$name.stderr.log"
    if ($name -eq 'browser' -and $TabPanel) {
        $entry = Join-Path $checkout 'reference/capture-tabs-overflow.mjs'
        $arguments = @(('"' + $entry + '"'), ('"' + $SessionDir + '"'), '--reader')
        $process = Start-Process -FilePath node -ArgumentList $arguments -WorkingDirectory $checkout -WindowStyle Hidden -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
        $titles = @('Responsive TabPanel Reader Fixture', 'Responsive TabPanel Reader Fixture - Chromium')
    } elseif ($name -eq 'native' -and $TabPanel) {
        $process = Start-Process -FilePath $NativeExe -ArgumentList @('--tab-panel-reader', ('"' + $SessionDir + '"')) -WindowStyle Hidden -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
        $titles = @('Chrovelleaf · Responsive tabs')
    } elseif ($name -eq 'browser' -and $ActionBar) {
        $entry = Join-Path $checkout 'reference/action-bar-lifecycle.mjs'
        $arguments = @(('"' + $entry + '"'), ('"' + $SessionDir + '"'), '--reader')
        $start = @{
            WorkingDirectory = $checkout; WindowStyle = 'Hidden'; PassThru = $true
            RedirectStandardOutput = $stdout; RedirectStandardError = $stderr
            Environment = @{ ACTIONBAR_REFERENCE_DIR = $ReferenceDependencies }
        }
        $process = Start-Process -FilePath node -ArgumentList $arguments @start
    } elseif ($name -eq 'native' -and $ActionBar) {
        $start = @{
            WindowStyle = 'Hidden'; PassThru = $true
            RedirectStandardOutput = $stdout; RedirectStandardError = $stderr
            Environment = @{ SLINT_BACKEND = 'winit-software'; SLINT_SLOW_ANIMATIONS = "$ActionBarSlowdown" }
        }
        $process = Start-Process -FilePath $NativeExe -ArgumentList @('--collection-reader', ('"' + $SessionDir + '"')) @start
        $titles = @('Chrovelleaf collection ActionBar')
    } elseif ($name -eq 'browser' -and $DeepMenu) {
        $entry = Join-Path $checkout 'reference/menus.mjs'
        $arguments = @(('"' + $entry + '"'), ('"' + $ReferenceDependencies + '"'), ('"' + $SessionDir + '"'),
            '--menu-depth-reader', '--headed')
        $process = Start-Process -FilePath node -ArgumentList $arguments -WorkingDirectory $checkout -WindowStyle Hidden -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
        $titles = @('Deep Menu Browser Fixture', 'Deep Menu Browser Fixture - Chromium')
    } elseif ($name -eq 'native' -and $DeepMenu) {
        $process = Start-Process -FilePath $NativeExe -ArgumentList @(('"' + $SessionDir + '"'), '--menu-depth-reader') -WindowStyle Hidden -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
        $titles = @('Chrovelleaf nested menus')
    } elseif ($name -eq 'browser' -and $FormValidation) {
        $entry = Join-Path $checkout 'reference/form-validation.mjs'
        $arguments = @(('"' + $entry + '"'), ('"' + $ReferenceDependencies + '"'), ('"' + $SessionDir + '"'), '--reader')
        $process = Start-Process -FilePath node -ArgumentList $arguments -WorkingDirectory $checkout `
            -WindowStyle Hidden -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
        $titles = @('Form Validation Browser Fixture', 'Form Validation Browser Fixture - Chromium')
    } elseif ($name -eq 'native' -and $FormValidation) {
        $process = Start-Process -FilePath $NativeExe -ArgumentList '--form-validation-reader' -WindowStyle Hidden -PassThru `
            -RedirectStandardOutput $stdout -RedirectStandardError $stderr
        $titles = @('Chrovelleaf form validation')
    } elseif ($name -eq 'browser') {
        $entry = Join-Path $checkout 'reference/pending-reader.mjs'
        $profile = Join-Path $SessionDir 'browser-profile'
        $arguments = @(('"' + $entry + '"'), ('"' + $profile + '"'))
        $process = Start-Process -FilePath node -ArgumentList $arguments -WorkingDirectory $checkout `
            -WindowStyle Hidden -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
        $titles = @('Pending Button Browser Fixture', 'Pending Button Browser Fixture - Chromium')
    } else {
        $process = Start-Process -FilePath $NativeExe -WindowStyle Hidden -PassThru `
            -RedirectStandardOutput $stdout -RedirectStandardError $stderr
        $titles = @('Pending Button Native Fixture')
    }
    $script:fixtureProcess = $process
    if ($name -eq 'browser' -and $ActionBar) {
        $ready = Wait-For 'the pinned ActionBar browser process' {
            Fixture-Records $stdout | Where-Object event -eq 'browser-ready' | Select-Object -First 1
        } 10000
        $titles = @($ready.title, "$($ready.title) - Chromium")
    } elseif ($name -eq 'browser' -and $TabPanel) {
        $ready = Wait-For 'the pinned TabPanel browser process' {
            Fixture-Records $stdout | Where-Object event -eq 'browser-ready' | Select-Object -First 1
        } 10000
    }
    $window = Wait-For "$name window" {
        if ($process.HasExited) { throw "The $name fixture exited during launch." }
        foreach ($title in $titles) {
            $found = [ReaderWindow]::FindTitle($title)
            if ($found -ne [IntPtr]::Zero) { return $found }
        }
    } 10000
    $owner = 0
    [void][ReaderWindow]::GetWindowThreadProcessId($window, [ref]$owner)
    if ($name -eq 'native' -and $owner -ne $process.Id) { throw 'A different process owns the native fixture title.' }
    if (($ActionBar -or $TabPanel) -and $name -eq 'browser' -and $ready.processId -ne $owner) {
        throw 'Unexpected Chromium HWND owner.'
    }
    $script:fixtureWindow = $window
    $target = @{ phase = $name; window = $window.ToInt64(); process = $owner } | ConvertTo-Json -Compress
    [IO.File]::WriteAllText($targetFile, $target)
    [void][ReaderWindow]::ShowWindow($window, 5)
    if ($TabPanel) {
        [void](Wait-For "$name foreground" { Switch-Foreground $window } 3000)
        if ($name -eq 'native') {
            $ready = Wait-For 'the native TabPanel fixture' {
                Fixture-Records $stdout | Where-Object event -eq 'native-ready' | Select-Object -First 1
            }
            if ($ready.processId -ne $owner) { throw 'A different process owns the TabPanel fixture title.' }
        }
        Start-Reader
        Invoke-TabPanelReaderSequence $name $window $owner $stdout
        Send-TabsRequest 'stop'
        if (!$process.WaitForExit(5000) -or $process.ExitCode -ne 0) { throw "The $name TabPanel fixture did not close cleanly." }
        $script:fixtureProcess = $null
        $script:fixtureWindow = [IntPtr]::Zero
        return
    }
    if ($ActionBar) {
        [void](Wait-For "$name foreground" { Switch-Foreground $window } 3000)
        if (!$ActionBarProviderOnly) { Start-Reader }
        Invoke-ActionBarSequence $name $window $owner
        if (!$process.WaitForExit(5000) -or $process.ExitCode -ne 0) { throw "The $name ActionBar fixture did not close cleanly." }
        $script:fixtureProcess = $null
        $script:fixtureWindow = [IntPtr]::Zero
        return
    }
    if ($DeepMenu) {
        [void](Wait-For "$name foreground" { Switch-Foreground $window } 3000)
        $ready = Wait-For "the deep Menu $name fixture" {
            Fixture-Records $stdout | Where-Object event -eq "$name-ready" | Select-Object -First 1
        }
        if ($ready.processId -ne $owner) { throw 'A different process owns the deep Menu fixture title.' }
        Start-Reader
        Invoke-MenuDepthSequence $name $window $owner $stdout
        [IO.File]::WriteAllText((Join-Path $SessionDir 'menu-stop'), '')
        if (!$process.WaitForExit(5000) -or $process.ExitCode -ne 0) { throw "The $name Menu fixture did not close cleanly." }
        $script:fixtureProcess = $null
        $script:fixtureWindow = [IntPtr]::Zero
        return
    }
    if ($FormValidation) {
        [void](Wait-For "$name foreground" { Switch-Foreground $window } 3000)
        Start-Reader
        if ($name -eq 'browser') {
            $ready = Wait-For 'the pinned Chromium Form fixture' {
                Fixture-Records $stdout | Where-Object event -eq 'browser-ready' | Select-Object -First 1
            }
            if ($ready.processId -ne $owner) { throw 'A different process owns the Chromium fixture title.' }
        }
        if ($FormEvents) { Start-FormEventProbe $window }
        Invoke-FormReaderSequence $name $window $owner
        if ($FormEvents) { Stop-Observer }
        if ($name -eq 'browser') {
            [IO.File]::WriteAllText((Join-Path $SessionDir 'form-stop'), '')
        } else {
            [void]$process.CloseMainWindow()
        }
        if (!$process.WaitForExit(5000) -or $process.ExitCode -ne 0) { throw "The $name Form fixture did not close cleanly." }
        $script:fixtureProcess = $null
        $script:fixtureWindow = [IntPtr]::Zero
        return
    }
    if ($name -eq 'browser') {
        [void](Wait-For "$name foreground" { Switch-Foreground $window } 3000)
        [IO.File]::WriteAllText((Join-Path $SessionDir 'browser-focus'), '')
        [void](Wait-For 'browser focus setup' { Test-Path -LiteralPath (Join-Path $SessionDir 'browser-focus-ready') })
    } else {
        [void](Switch-Foreground $window)
        & powershell.exe -NoProfile -File (Join-Path $PSScriptRoot 'focus-uia.ps1') -Window $window.ToInt64()
        if ($LASTEXITCODE) { throw 'The native fixture focus request failed.' }
        [void](Wait-For "$name foreground" { Switch-Foreground $window } 3000)
        if ($ObserveUia) {
            $observerPath = Join-Path $PSScriptRoot 'observe-uia.ps1'
            $script:observer = Start-Process -FilePath pwsh -ArgumentList @(
                '-NoProfile', '-File', ('"' + $observerPath + '"'), '-Window', $window.ToInt64(),
                '-SessionDir', ('"' + $SessionDir + '"')
            ) -WindowStyle Hidden -PassThru -RedirectStandardError (Join-Path $SessionDir 'native-uia.stderr.log')
            [void](Wait-For 'the UIA listener' { Test-Path -LiteralPath (Join-Path $SessionDir 'native-uia-ready') })
        }
    }
    Start-Reader
    if ($name -eq 'native' -and !(Fixture-Records $speechFile | Where-Object {
        $_.phase -eq $name -and $_.event -eq 'focus' -and $_.name -eq 'Archive samples' -and $_.role -eq 'BUTTON'
    })) {
        $anchor = & powershell.exe -NoProfile -File (Join-Path $PSScriptRoot 'focus-uia.ps1') `
            -Window $window.ToInt64() -Name 'Fixture anchor' -Optional
        if ($LASTEXITCODE) { throw 'The native fixture anchor focus request failed.' }
        if ($anchor -eq 'focused') {
            $null = Wait-For 'native focus anchor in NVDA' {
                Fixture-Records $speechFile | Where-Object { $_.phase -eq $name -and $_.event -eq 'focus' -and $_.name -eq 'Fixture anchor' }
            }
            & powershell.exe -NoProfile -File (Join-Path $PSScriptRoot 'focus-uia.ps1') -Window $window.ToInt64()
            if ($LASTEXITCODE) { throw 'The native fixture Button refocus request failed.' }
        }
    }
    $null = Wait-For "$name Button focus in NVDA" {
        Fixture-Records $speechFile | Where-Object { $_.phase -eq $name -and $_.event -eq 'focus' -and $_.name -eq 'Archive samples' -and $_.role -eq 'BUTTON' } | Select-Object -Last 1
    }
    Start-Sleep -Milliseconds 1400
    Send-FixtureKey $window '{ENTER}'
    $null = Wait-For "completed $name sequence" {
        Fixture-Records $stdout | Where-Object event -eq 'done' | Select-Object -Last 1
    } 20000
    if (!$process.WaitForExit(5000)) { throw "The $name fixture did not close." }
    if ($process.ExitCode -ne 0) { throw "The $name fixture closed with exit code $($process.ExitCode)." }
    $script:fixtureProcess = $null
    $script:fixtureWindow = [IntPtr]::Zero
    Write-Output "Captured $name fixture and NVDA events."
}

$NvdaExe = (Resolve-Path -LiteralPath $NvdaExe).Path
if ($Mode -ne 'browser') {
    if (!$NativeExe) { throw 'Supply the staged native fixture executable.' }
    $NativeExe = (Resolve-Path -LiteralPath $NativeExe).Path
}
$config = Join-Path $SessionDir 'nvda-config'
$pluginDir = Join-Path $config 'scratchpad/globalPlugins'
New-Item -ItemType Directory -Path $pluginDir -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'nvda_probe.py') -Destination (Join-Path $pluginDir 'pendingReaderProbe.py')
@'
[general]
    language = en
    saveConfigurationOnExit = False
    askToExit = False
    playStartAndExitSounds = False
    showWelcomeDialogAtStartup = False
    preventDisplayTurningOff = False
[speech]
    synth = espeak
    autoLanguageSwitching = False
    [[espeak]]
        voice = en-us
        volume = 0
[braille]
    display = noBraille
[audio]
    audioDuckingMode = 0
    audioAwakeTime = 0
[update]
    autoCheck = False
[development]
    enableScratchpadDir = True
[UIA]
    eventRegistration = global
[mouse]
    enableMouseTracking = False
'@ | Set-Content -LiteralPath (Join-Path $config 'nvda.ini') -Encoding ascii
$env:CHROVELLEAF_READER_SESSION = $SessionDir
$env:CHROVELLEAF_READER_INTERVALS = 'cancel:400,sustain:2400,repeat-a:1700,repeat-b:1700'
$env:CHROVELLEAF_READER_GAP_MS = '1500'
$env:SLINT_BACKEND = 'winit-software'
$env:SLINT_DEBUG_PERFORMANCE = 'refresh_lazy,console'
$targetFile = Join-Path $SessionDir 'target.json'
$speechFile = Join-Path $SessionDir 'nvda-speech.jsonl'
$nvdaLog = Join-Path $SessionDir 'nvda.log'
$script:shell = New-Object -ComObject WScript.Shell
$original = [ReaderWindow]::GetForegroundWindow()
$script:fixtureWindow = [IntPtr]::Zero
$script:fixtureProcess = $null
$script:reader = $null
$script:observer = $null
try {
    if ($Mode -eq 'native' -and !$ActionBarProviderOnly) { Start-Reader }
    if ($Mode -in 'both','browser') { Start-Fixture 'browser' }
    if ($Mode -in 'both','native') { Start-Fixture 'native' }
} catch {
    $_.ToString() | Set-Content -LiteralPath (Join-Path $SessionDir 'runner-error.txt')
    throw
} finally {
    try {
        if ($script:fixtureWindow -ne [IntPtr]::Zero -and [ReaderWindow]::IsWindow($script:fixtureWindow)) {
            $appPid = 0
            [void][ReaderWindow]::GetWindowThreadProcessId($script:fixtureWindow, [ref]$appPid)
            $app = Get-Process -Id $appPid -ErrorAction SilentlyContinue
            if ($app) { [void]$app.CloseMainWindow() }
        }
        if ($script:fixtureProcess -and !$script:fixtureProcess.WaitForExit(2500)) {
            $script:fixtureProcess.Kill($true)
            [void]$script:fixtureProcess.WaitForExit(2500)
        }
    } finally {
        try {
            try { Stop-Observer } finally { Stop-Reader }
        } finally {
            $available = $original -ne [IntPtr]::Zero -and [ReaderWindow]::IsWindow($original)
            $restored = $available -and (Switch-Foreground $original)
            @{ originalWindowAvailable = $available; foregroundRestored = $restored } |
                ConvertTo-Json -Compress | Set-Content -LiteralPath (Join-Path $SessionDir 'cleanup.json')
            if ($available -and !$restored) { throw 'Could not restore the original foreground window.' }
            if ($restored) {
                Write-Output 'Restored the original foreground window.'
            } elseif ($original -eq [IntPtr]::Zero) {
                Write-Output 'There was no foreground window at the start.'
            } else {
                Write-Output 'The original foreground window closed during the capture.'
            }
        }
    }
}
