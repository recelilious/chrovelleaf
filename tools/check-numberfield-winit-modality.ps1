# SPDX-License-Identifier: Apache-2.0
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Executable, [Parameter(Mandatory)][string]$Output)

$ErrorActionPreference = 'Stop'
Add-Type -Name ModalityWindow -Namespace Chrovelleaf -MemberDefinition @'
[DllImport("user32.dll", SetLastError = true)]
public static extern bool PostMessage(IntPtr window, uint message, IntPtr wparam, IntPtr lparam);
'@

if (Test-Path -LiteralPath $Output) { throw 'Pass a fresh output directory.' }
$Output = [IO.Path]::GetFullPath($Output)
$log = Join-Path $Output 'winit-modality.log'
$commands = Join-Path $Output 'command.txt'
$env:SLINT_SCALE_FACTOR = '1'
$child = Start-Process -FilePath $Executable -ArgumentList @('--mixed-focus-winit', ('"{0}"' -f $Output)) -WindowStyle Hidden -PassThru

function Wait-Log([string]$Line, [int]$Skip = 0) {
    $deadline = [DateTime]::UtcNow.AddSeconds(5)
    do {
        $lines = @(Get-Content -LiteralPath $log -ErrorAction SilentlyContinue | Select-Object -Skip $Skip)
        if ($lines -contains $Line) { return }
        if ($child.HasExited) { throw "Winit modality probe exited with $($child.ExitCode)." }
        Start-Sleep -Milliseconds 15
    } while ([DateTime]::UtcNow -lt $deadline)
    Get-Content -LiteralPath $log -ErrorAction SilentlyContinue | Out-Host
    throw "Missing winit modality event '$Line'."
}

function Send-WindowMessage([uint32]$Message, [int]$Parameter, [long]$Flags) {
    if (-not [Chrovelleaf.ModalityWindow]::PostMessage($window, $Message, [IntPtr]$Parameter, [IntPtr]$Flags)) {
        throw 'Could not send input to the owned winit window.'
    }
}

function Send-Escape {
    Send-WindowMessage 0x0100 0x1b 0x00010001
    Send-WindowMessage 0x0101 0x1b 0xC0010001L
}

function Invoke-Sample([int]$Id, [string]$Action, [string]$Expected) {
    [IO.File]::WriteAllText($commands, "$Id $Action")
    Wait-Log "sample $Id $Expected"
}

try {
    Wait-Log 'ready'
    $window = [IntPtr]::Zero
    for ($attempt = 0; $attempt -lt 80 -and $window -eq [IntPtr]::Zero; $attempt++) {
        $child.Refresh()
        if ($child.MainWindowTitle -eq 'Chrovelleaf numeric behavior fixture') {
            $window = $child.MainWindowHandle
        }
        if ($window -eq [IntPtr]::Zero) { Start-Sleep -Milliseconds 50 }
    }
    if ($window -eq [IntPtr]::Zero) { throw 'Missing owned winit fixture window.' }

    # Establish keyboard modality with Escape while the unmodified sibling owns focus.
    [IO.File]::WriteAllText($commands, '1 sibling')
    $deadline = [DateTime]::UtcNow.AddSeconds(5)
    while (!(Select-String -LiteralPath $log -Pattern '^sample 1 \w+ false true 0$' -Quiet)) {
        if ($child.HasExited -or [DateTime]::UtcNow -ge $deadline) { throw 'The sibling did not take focus.' }
        Start-Sleep -Milliseconds 15
    }
    Send-Escape
    Invoke-Sample 2 sample 'Keyboard false true 0'
    Invoke-Sample 3 editor 'Keyboard true false 2'

    $skip = @(Get-Content -LiteralPath $log).Count
    Send-WindowMessage 0x0200 0 ((160 -shl 16) -bor 450)
    Wait-Log 'modality Pointer' $skip
    Invoke-Sample 4 sample 'Pointer true false 2'
    Invoke-Sample 5 sibling 'Pointer false true 0'
    Send-WindowMessage 0x0200 0 ((160 -shl 16) -bor 465)
    Invoke-Sample 6 editor 'Pointer true false 0'

    Invoke-Sample 7 sibling 'Pointer false true 0'
    $skip = @(Get-Content -LiteralPath $log).Count
    Send-Escape
    Wait-Log 'modality Keyboard' $skip
    Invoke-Sample 8 sample 'Keyboard false true 0'
    Invoke-Sample 9 editor 'Keyboard true false 2'
    Get-Content -LiteralPath $log
} finally {
    if (!$child.HasExited) { $child.Kill(); $child.WaitForExit() }
    $child.Dispose()
}
