# SPDX-License-Identifier: Apache-2.0
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Client, [Parameter(Mandatory)][string]$Probe,
      [Parameter(Mandatory)][string]$OutputDirectory,
      [string]$Profiles = 'en-GB.range.native',
      [switch]$Coarse)
$ErrorActionPreference = 'Stop'
foreach ($profile in $Profiles.Split(',')) {
    $directory = Join-Path $OutputDirectory $profile
    New-Item -ItemType Directory -Path $directory | Out-Null
    $info = [System.Diagnostics.ProcessStartInfo]::new((Resolve-Path -LiteralPath $Client).Path)
    $info.UseShellExecute = $false
    $info.EnvironmentVariables['SLINT_BACKEND'] = 'winit-software'
    $info.EnvironmentVariables['SLINT_SCALE_FACTOR'] = '1'
    $info.EnvironmentVariables['SLINT_WINIT_ACCESSIBILITY'] = '1'
    if ($Coarse) {
        $info.EnvironmentVariables['CHROVELLEAF_CLOCK_FEEDBACK_COARSE'] = '1'
    } else {
        [void]$info.EnvironmentVariables.Remove('CHROVELLEAF_CLOCK_FEEDBACK_COARSE')
    }
    foreach ($argument in @('--picker-clock-feedback', $directory, $profile)) { $info.ArgumentList.Add($argument) }
    $fixture = [System.Diagnostics.Process]::Start($info)
    try {
        & $Probe --picker-clock-feedback $fixture.Id $directory $profile
        if ($LASTEXITCODE) { throw "UI Automation probe failed in $profile ($LASTEXITCODE)" }
    } finally {
        if (!$fixture.HasExited) {
            $null = $fixture.CloseMainWindow()
            if (!$fixture.WaitForExit(1500)) { $fixture.Kill() }
        }
        $fixture.Dispose()
    }
}
