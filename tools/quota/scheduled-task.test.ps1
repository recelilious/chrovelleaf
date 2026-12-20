$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'scheduled-task.ps1')

function Assert-Equal($Actual, $Expected, [string] $Setting) {
    if ($Actual -cne $Expected) { throw "Unexpected task definition for $Setting." }
}

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$root = Join-Path $env:TEMP 'quota registration fixture'
$nodePath = Join-Path $root 'node.exe'
$codexPath = Join-Path $root 'codex.exe'
$earliest = [DateTimeOffset]::Now.AddMinutes(2).AddSeconds(-1)
$definition = New-QuotaMonitorTask -ProjectRoot $root -NodePath $nodePath -CodexPath $codexPath -User $identity.Name
$latest = [DateTimeOffset]::Now.AddMinutes(2).AddSeconds(1)
$xml = Export-ScheduledTask -InputObject $definition
$task = ([xml]$xml).Task

Assert-Equal $task.Triggers.ChildNodes.Count 2 'trigger count'
foreach ($account in $task.Triggers.LogonTrigger.UserId, $task.Principals.Principal.UserId) {
    if ($account -notin @($identity.Name, $identity.User.Value)) { throw 'The definition must use the current user.' }
}
$retry = $task.Triggers.TimeTrigger
Assert-Equal $retry.Enabled 'true' 'retry trigger enabled'
Assert-Equal $retry.Repetition.Interval 'PT2M' 'retry interval'
Assert-Equal $retry.Repetition.Duration $null 'indefinite repetition'
Assert-Equal $retry.EndBoundary $null 'retry end boundary'
Assert-Equal $retry.Repetition.StopAtDurationEnd 'false' 'retry termination'
$startsAt = [DateTimeOffset]::Parse($retry.StartBoundary)
if ($startsAt -lt $earliest -or $startsAt -gt $latest) { throw 'The first retry must be about two minutes away.' }

Assert-Equal $task.Principals.Principal.LogonType 'InteractiveToken' 'logon type'
Assert-Equal $task.Principals.Principal.RunLevel 'LeastPrivilege' 'run level'
$settings = $task.Settings
Assert-Equal $settings.MultipleInstancesPolicy 'IgnoreNew' 'instance policy'
Assert-Equal $settings.StartWhenAvailable 'true' 'catch-up'
Assert-Equal $settings.DisallowStartIfOnBatteries 'false' 'start on batteries'
Assert-Equal $settings.StopIfGoingOnBatteries 'false' 'continue on batteries'
Assert-Equal $settings.WakeToRun 'false' 'wake policy'
Assert-Equal $settings.ExecutionTimeLimit 'PT0S' 'execution time limit'
Assert-Equal $settings.RestartOnFailure.Interval 'PT1M' 'restart interval'
Assert-Equal $settings.RestartOnFailure.Count '3' 'restart count'
Assert-Equal $task.Actions.ChildNodes.Count 1 'action count'
Assert-Equal $task.Actions.Exec.Command $nodePath 'worker executable'
Assert-Equal $task.Actions.Exec.WorkingDirectory $root 'project directory'
$entry = Join-Path $root '.project-local\quota\host\quota.mjs'
Assert-Equal $task.Actions.Exec.Arguments "`"$entry`" monitor `"$root`" `"$codexPath`"" 'worker arguments'

$service = New-Object -ComObject Schedule.Service
$service.Connect()
$folder = $service.GetFolder('\')
$validateOnly = 1
$interactiveToken = 3
$fixtureName = 'Chrovelleaf XML validation ' + [guid]::NewGuid()
$null = $folder.RegisterTask($fixtureName, $xml, $validateOnly, $identity.Name, $null, $interactiveToken, $null)
