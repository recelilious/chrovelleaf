param([Parameter(Mandatory)][string] $ProjectRoot)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'scheduled-task.ps1')
$root = (Resolve-Path -LiteralPath $ProjectRoot).ProviderPath
$local = Join-Path $root '.project-local\quota'
$hostScripts = Join-Path $local 'host'
$taskName = 'Chrovelleaf Quota Monitor'
$nodePath = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$codexPath = (Get-Command codex.exe -CommandType Application | Select-Object -First 1).Source
$user = [Security.Principal.WindowsIdentity]::GetCurrent().Name

$existing = Get-ScheduledTask -TaskName $taskName -TaskPath '\' -ErrorAction SilentlyContinue
if ($existing -and $existing.Actions.WorkingDirectory -ne $root) {
    throw 'The existing quota task belongs to a different project root.'
}
$definition = New-QuotaMonitorTask -ProjectRoot $root -NodePath $nodePath -CodexPath $codexPath -User $user
if ($existing -and $existing.State -eq 'Running') {
    Stop-ScheduledTask -InputObject $existing
    $deadline = [DateTime]::UtcNow.AddSeconds(10)
    while ((Get-ScheduledTask -TaskName $taskName -TaskPath '\').State -eq 'Running') {
        if ([DateTime]::UtcNow -ge $deadline) { throw 'The previous quota monitor is still running.' }
        Start-Sleep -Milliseconds 200
    }
}

$null = New-Item -ItemType Directory -Path $hostScripts -Force
foreach ($name in 'app-server.mjs', 'policy.mjs', 'quota.mjs', 'recovery.mjs', 'toast.ps1') {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination $hostScripts -Force
}

$identity = 'HKCU:\Software\Classes\AppUserModelId\Chrovelleaf.Quota'
$null = New-Item -Path $identity -Force
$null = New-ItemProperty -LiteralPath $identity -Name DisplayName -Value 'Chrovelleaf Quota' -PropertyType String -Force
$shortcutPath = Join-Path ([Environment]::GetFolderPath('Programs')) 'Chrovelleaf Quota.lnk'
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = Join-Path $env:SystemRoot 'explorer.exe'
$shortcut.Arguments = "`"$local`""
$shortcut.Description = 'Open local Chrovelleaf quota state'
$shortcut.Save()
Add-Type -Path (Join-Path $PSScriptRoot 'shortcut.cs')
[QuotaShortcut]::SetAppId($shortcutPath, 'Chrovelleaf.Quota')

$null = Register-ScheduledTask -TaskName $taskName -TaskPath '\' -InputObject $definition -Force
Start-ScheduledTask -TaskName $taskName -TaskPath '\'
