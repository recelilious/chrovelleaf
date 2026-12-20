function New-QuotaMonitorTask {
    param(
        [Parameter(Mandatory)][string] $ProjectRoot,
        [Parameter(Mandatory)][string] $NodePath,
        [Parameter(Mandatory)][string] $CodexPath,
        [Parameter(Mandatory)][string] $User
    )

    $entry = Join-Path $ProjectRoot '.project-local\quota\host\quota.mjs'
    # Task Scheduler owns the worker process directly.
    $arguments = "`"$entry`" monitor `"$ProjectRoot`" `"$CodexPath`""
    $action = New-ScheduledTaskAction -Execute $NodePath -Argument $arguments -WorkingDirectory $ProjectRoot
    $logon = New-ScheduledTaskTrigger -AtLogOn -User $User
    $retryInterval = New-TimeSpan -Minutes 2
    # Omitting RepetitionDuration makes the time trigger repeat indefinitely.
    $retry = New-ScheduledTaskTrigger -Once -At ((Get-Date) + $retryInterval) -RepetitionInterval $retryInterval
    $retry.Repetition.StopAtDurationEnd = $false
    $principal = New-ScheduledTaskPrincipal -UserId $User -LogonType Interactive -RunLevel Limited
    $settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable `
        -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
        -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
    New-ScheduledTask -Action $action -Trigger @($logon, $retry) -Principal $principal -Settings $settings `
        -Description 'Read local Codex quota windows and update the Chrovelleaf dispatch gate.'
}
