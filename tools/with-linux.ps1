[CmdletBinding(DefaultParameterSetName='Session')]
param(
    [Parameter(Mandatory)][string]$Worktree,
    [Parameter(Mandatory)][string]$Command,
    [Parameter(ParameterSetName='Session')][switch]$Desktop,
    [Parameter(Mandatory,ParameterSetName='Build')][switch]$BuildOnly
)

$ErrorActionPreference = 'Stop'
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
function Confirm-Gate {
    if (Test-Path -LiteralPath (Join-Path $local 'chat-map.json')) {
        & node (Join-Path $root 'tools/quota/quota.mjs') gate $root | Out-Null
        if ($LASTEXITCODE) { exit $LASTEXITCODE }
    }
}
Confirm-Gate
$slot = if ($BuildOnly) { 'Local\Chrovelleaf.Fedora.Build' } else { 'Local\Chrovelleaf.Fedora' }
$mutex = [Threading.Mutex]::new($false, $slot)
$owned = $false
try {
    while (!$owned) {
        try { $owned = $mutex.WaitOne([TimeSpan]::FromSeconds(15)) }
        catch [Threading.AbandonedMutexException] { $owned = $true }
        Confirm-Gate
    }
    # Pass directory and shell text as separate argv entries. Run project code as the Fedora user.
    $start = 'export PATH="$HOME/.cargo/bin:$PATH"; cd -- "$1" || exit 1; exec /bin/bash -c "$2"'
    if ($BuildOnly) {
        $start = 'export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/build-only"; ' + $start
    }
    $arguments = @('-d', $config.distro, '--cd', '/', '--exec', '/usr/bin/env',
                   'CARGO_BUILD_JOBS=2', '/bin/bash', '-c', $start, 'chrovelleaf', $linuxPath, $Command)
    if ($config.mode -eq 'system-launcher') {
        $uid = [int]$config.uid
        if ($uid -lt 1000) { throw 'Configure an ordinary Fedora user UID.' }
        # Find the distro init by root filesystem identity and PID-namespace membership.
        $lookup = 'for p in /proc/[0-9]*; do [ "$(cat "$p/comm" 2>/dev/null)" = systemd ] || continue; [ "$(stat -Lc "%d:%i" "$p/root" 2>/dev/null)" = "$(stat -Lc "%d:%i" /mnt/wslg/distro)" ] || continue; [ "$(awk ''/^NSpid:/ {print $NF}'' "$p/status")" = 1 ] || continue; grep -qx ''ID=fedora'' "$p/root/etc/os-release" || continue; echo "${p##*/}"; done'
        $found = @(& wsl.exe --system --user root --exec /bin/sh -c $lookup)
        if ($LASTEXITCODE -or $found.Count -ne 1 -or $found[0] -notmatch '^\d+$') {
            throw 'Could not identify a unique running Fedora init.'
        }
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
    } elseif ($config.mode -ne 'normal') {
        throw 'Unknown Linux launcher mode.'
    }
    if ($Desktop) {
        & (Join-Path $root 'tools/with-desktop.ps1') -Program wsl.exe -ArgumentList $arguments
    } else {
        & wsl.exe @arguments
    }
    exit $LASTEXITCODE
} finally {
    if ($owned) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
