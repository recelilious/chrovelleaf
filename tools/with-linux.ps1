[CmdletBinding(DefaultParameterSetName='Session')]
param(
    [Parameter(Mandatory)][string]$Worktree,
    [Parameter(Mandatory)][string]$Command,
    [Parameter(ParameterSetName='Session')][switch]$Desktop,
    [Parameter(Mandatory,ParameterSetName='Build')][switch]$BuildOnly
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$common = git -C $PSScriptRoot rev-parse --path-format=absolute --git-common-dir
if ($LASTEXITCODE) { throw 'Cannot identify the project checkout.' }
$root = Split-Path -Parent $common
$location = (Resolve-Path -LiteralPath $Worktree).Path
$other = git -C $location rev-parse --path-format=absolute --git-common-dir
if ($LASTEXITCODE -or $other -ne $common) { throw 'Pass a worktree of this project.' }
if ($location -notmatch '^([A-Za-z]):\\(.*)$') { throw 'The worktree requires a mounted Windows drive.' }
$linuxPath = '/mnt/' + $Matches[1].ToLowerInvariant() + '/' + $Matches[2].Replace('\', '/')
$local = Join-Path $root '.project-local'
$configPath = Join-Path $local 'linux-launcher.json'
$config = if (Test-Path -LiteralPath $configPath) {
    Get-Content -Raw -LiteralPath $configPath | ConvertFrom-Json
} else {
    [pscustomobject]@{ distro = 'FedoraLinux-44'; mode = 'normal' }
}
$gatePath = Join-Path $local 'quota/gate.json'
$gateBlockPath = Join-Path $local 'quota/gate-write-block.json'
$chatMapPath = Join-Path $local 'chat-map.json'
$script:quotaGateRequired = $false
function Read-QuotaGate([int]$TimeoutMs = 5000) {
    if (-not $script:quotaGateRequired) {
        $script:quotaGateRequired = (Test-Path -LiteralPath $chatMapPath) -or (Test-Path -LiteralPath $gatePath) -or
            (Test-Path -LiteralPath $gateBlockPath)
        if (-not $script:quotaGateRequired) { return @{ Code = 0 } }
    }
    $probe = [Diagnostics.Process]::new()
    $probe.StartInfo.FileName = 'node.exe'
    $probe.StartInfo.UseShellExecute = $false
    $probe.StartInfo.CreateNoWindow = $true
    $probe.StartInfo.RedirectStandardOutput = $true
    foreach ($arg in @((Join-Path $root 'tools/quota/quota.mjs'), 'gate', $root)) {
        $probe.StartInfo.ArgumentList.Add($arg)
    }
    try {
        $null = $probe.Start()
        $stdout = $probe.StandardOutput.ReadToEndAsync()
        if (-not $probe.WaitForExit($TimeoutMs)) {
            try { $probe.Kill() } catch [InvalidOperationException] {}
            return @{ Code = 75; State = @{ paused = $true; reason = 'no-fresh-reading' } }
        }
        $code = $probe.ExitCode
        $output = $stdout.GetAwaiter().GetResult()
    } finally {
        $probe.Dispose()
    }
    try { $state = $output | ConvertFrom-Json }
    catch { return @{ Code = $(if ($code) { $code } else { 1 }) } }
    if ($state.paused -isnot [bool] -or ($code -eq 0 -and $state.paused)) {
        return @{ Code = $(if ($code) { $code } else { 1 }) }
    }
    return @{ Code = $code; State = $state }
}

function Confirm-Gate {
    $current = Read-QuotaGate
    if ($current.Code) { exit $current.Code }
}

function Test-TransientClosure($gate, $outageSince) {
    $state = $gate.State
    if ($gate.Code -ne 75 -or $state.paused -ne $true -or $state.quotaPause -or $state.blockingReason) {
        return $false
    }
    if ($state.reason -eq 'no-fresh-reading') { return $true }
    if ($state.reason -ne 'unavailable') { return $false }
    if ($state.PSObject.Properties['blockingReason']) { return $true }
    # An older gate can establish a new outage or extend the episode this waiter saw.
    return $state.pauseSince -and ($state.pauseSince -eq $state.checkedAt -or $state.pauseSince -eq $outageSince)
}
Confirm-Gate

# Pass directory and shell text as separate argv entries. Run project code as the Fedora user.
$start = 'export PATH="$HOME/.cargo/bin:$PATH"; cd -- "$1" || exit 1; exec /bin/bash -c "$2"'
if ($BuildOnly) {
    $start = 'export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/build-only"; ' + $start
}
$arguments = @('-d', $config.distro, '--cd', '/', '--exec', '/usr/bin/env',
               'CARGO_BUILD_JOBS=2', '/bin/bash', '-c', $start, 'chrovelleaf', $linuxPath, $Command)

$slot = if ($BuildOnly) { 'Local\Chrovelleaf.Fedora.Build' } else { 'Local\Chrovelleaf.Fedora' }
$mutex = [Threading.Mutex]::new($false, $slot)
$owned = $false
$outage = $null
$outageSince = $null
$grace = [TimeSpan]::FromSeconds(90)
$pollDelay = [TimeSpan]::FromSeconds(5)
try {
    $gate = @{ Code = 0 }
    while ($true) {
        if ($outage -and $outage.Elapsed -ge $grace) { exit 75 }
        if ($gate.Code -eq 0) {
            if ($owned) { break }
            $outage = $null
            $outageSince = $null
            try { $owned = $mutex.WaitOne([TimeSpan]::FromSeconds(15)) }
            catch [Threading.AbandonedMutexException] { $owned = $true }
        } else {
            if (-not (Test-TransientClosure $gate $outageSince)) { exit $gate.Code }
            if ($owned) {
                $mutex.ReleaseMutex()
                $owned = $false
            }
            if (-not $outage) { $outage = [Diagnostics.Stopwatch]::StartNew() }
            if ($gate.State.reason -eq 'unavailable' -and -not $outageSince) { $outageSince = $gate.State.pauseSince }
            $remaining = $grace - $outage.Elapsed
            if ($remaining -le [TimeSpan]::Zero) { exit 75 }
            $delayMs = [Math]::Min($remaining.TotalMilliseconds, $pollDelay.TotalMilliseconds)
            Start-Sleep -Milliseconds ([int][Math]::Ceiling($delayMs))
            if ($outage.Elapsed -ge $grace) { exit 75 }
        }
        $probeBudgetMs = if ($outage) { [Math]::Min(5000, ($grace - $outage.Elapsed).TotalMilliseconds) } else { 5000 }
        if ($probeBudgetMs -le 0) { exit 75 }
        $gate = Read-QuotaGate ([int][Math]::Ceiling($probeBudgetMs))
    }
    if ($config.mode -eq 'system-launcher') {
        $uid = [int]$config.uid
        if ($uid -lt 1000) { throw 'Configure an ordinary Fedora user UID.' }
        # Find the distro init by root filesystem identity and PID-namespace membership.
        $lookup = 'for p in /proc/[0-9]*; do [ "$(cat "$p/comm" 2>/dev/null)" = systemd ] || continue; [ "$(stat -Lc "%d:%i" "$p/root" 2>/dev/null)" = "$(stat -Lc "%d:%i" /mnt/wslg/distro)" ] || continue; [ "$(awk ''/^NSpid:/ {print $NF}'' "$p/status")" = 1 ] || continue; grep -qx ''ID=fedora'' "$p/root/etc/os-release" || continue; echo "${p##*/}"; done'
        $found = @(& wsl.exe --system --user root --exec /bin/sh -c $lookup)
        if ($LASTEXITCODE -or $found.Count -ne 1 -or $found[0] -notmatch '^\d+$') {
            throw 'Could not identify a unique running Fedora init.'
        }
        Confirm-Gate
        $userInfo = @(& wsl.exe --system --user root --exec /usr/bin/nsenter --target $found[0] --mount --pid --root -- /usr/bin/getent passwd $uid)
        if ($LASTEXITCODE -or $userInfo.Count -ne 1) { throw 'Cannot identify the configured Fedora user.' }
        $fields = $userInfo[0].Split(':')
        if ($fields.Length -ne 7 -or [int]$fields[2] -ne $uid) { throw 'Invalid Fedora identity.' }
        $runtime = "/run/user/$uid"
        $arguments = @('--system', '--user', 'root', '--exec', '/usr/bin/nsenter', '--target', $found[0],
            '--mount', '--pid', '--ipc', '--uts', '--net', '--root', '--', '/usr/bin/setpriv',
            "--reuid=$uid", "--regid=$($fields[3])", '--init-groups', '--no-new-privs', '/usr/bin/env', '-i',
            "HOME=$($fields[5])", "USER=$($fields[0])", "LOGNAME=$($fields[0])",
            "PATH=$($fields[5])/.cargo/bin:/usr/local/bin:/usr/bin:/bin", 'LANG=C.UTF-8',
            "XDG_RUNTIME_DIR=$runtime", "DBUS_SESSION_BUS_ADDRESS=unix:path=$runtime/bus",
            'DISPLAY=:0', 'WAYLAND_DISPLAY=wayland-0', 'PULSE_SERVER=unix:/mnt/wslg/PulseServer',
            'CARGO_BUILD_JOBS=2', '/bin/bash', '-c', $start, 'chrovelleaf', $linuxPath, $Command)
        Confirm-Gate
    } elseif ($config.mode -ne 'normal') {
        throw 'Unknown Linux launcher mode.'
    }
    if ($Desktop) {
        & (Join-Path $PSScriptRoot 'with-desktop.ps1') -Program wsl.exe -ArgumentList $arguments `
            -RequireQuotaGate:$script:quotaGateRequired
    } else {
        & wsl.exe @arguments
    }
    exit $LASTEXITCODE
} finally {
    if ($owned) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
