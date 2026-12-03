# SPDX-License-Identifier: Apache-2.0
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string] $Client,
    [Parameter(Mandatory)][string] $Probe,
    [Parameter(Mandatory)][ValidateSet('stock','extended')][string] $Mode,
    [switch] $ColumnsOnly
)

$ErrorActionPreference = 'Stop'
$env:SLINT_BACKEND = 'winit-software'
$env:SLINT_SCALE_FACTOR = '1'
$commandFile = Join-Path ([IO.Path]::GetTempPath()) ('chrovelleaf-table-' + [Guid]::NewGuid() + '.txt')
$start = [Diagnostics.ProcessStartInfo]::new((Resolve-Path -LiteralPath $Client).Path)
$start.UseShellExecute = $false
$start.ArgumentList.Add('--accessibility')
$start.ArgumentList.Add($commandFile)
$fixture = [Diagnostics.Process]::Start($start)
try {
    $probeArgs = @($fixture.Id, $Mode, $commandFile)
    if ($ColumnsOnly) { $probeArgs += '--columns-only' }
    & (Resolve-Path -LiteralPath $Probe).Path @probeArgs
    exit $LASTEXITCODE
} finally {
    if (!$fixture.HasExited) {
        $null = $fixture.CloseMainWindow()
        if (!$fixture.WaitForExit(3000)) { Stop-Process -Id $fixture.Id }
    }
    $fixture.Dispose()
    Remove-Item -LiteralPath $commandFile, "$commandFile.new" -Force -ErrorAction SilentlyContinue
}
