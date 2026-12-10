param(
    [Parameter(Mandatory)][string] $Client,
    [Parameter(Mandatory)][string] $Probe,
    [Parameter(Mandatory)][ValidateSet('stock','extended')][string] $Mode,
    [switch] $Disclosure,
    [switch] $FormValidation,
    [switch] $SelectionRows,
    [switch] $SystemPalette
)

$ErrorActionPreference = 'Stop'
$env:SLINT_BACKEND = 'winit-software'
$fixturePath = (Resolve-Path -LiteralPath $Client).Path
$probePath = (Resolve-Path -LiteralPath $Probe).Path
if (@($Disclosure, $FormValidation, $SelectionRows).Where({ $_ }).Count -gt 1) { throw 'Select one fixture.' }
if ($SystemPalette -and !$SelectionRows) { throw 'Use -SystemPalette with -SelectionRows.' }
$modeArgument = if ($Disclosure) { '--disclosure' } elseif ($FormValidation) { '--form-validation' }
    elseif ($SelectionRows) { '--row-provider' }
$startup = [Diagnostics.ProcessStartInfo]::new($fixturePath)
$startup.UseShellExecute = $false
$startup.CreateNoWindow = $true
if ($modeArgument) { $startup.Arguments = $modeArgument }
if ($SystemPalette) { $startup.Arguments += ' --system-palette' }
$fixture = [Diagnostics.Process]::Start($startup)
try {
    $probeArgs = @($fixture.Id, $Mode)
    if ($modeArgument) { $probeArgs += $modeArgument }
    & $probePath @probeArgs
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
} finally {
    if (!$fixture.HasExited) {
        $null = $fixture.CloseMainWindow()
        if (!$fixture.WaitForExit(3000)) { Stop-Process -Id $fixture.Id }
    }
    $fixture.Dispose()
}
