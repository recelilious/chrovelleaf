param(
    [Parameter(Mandatory)][string] $Client,
    [Parameter(Mandatory)][string] $Probe,
    [Parameter(Mandatory)][ValidateSet('stock','extended')][string] $Mode,
    [switch] $Disclosure,
    [switch] $FormValidation
)

$ErrorActionPreference = 'Stop'
$env:SLINT_BACKEND = 'winit-software'
$fixturePath = (Resolve-Path -LiteralPath $Client).Path
$probePath = (Resolve-Path -LiteralPath $Probe).Path
if ($Disclosure -and $FormValidation) { throw 'Select one fixture.' }
$modeArgument = if ($Disclosure) { '--disclosure' } elseif ($FormValidation) { '--form-validation' }
$fixture = if ($modeArgument) { Start-Process -FilePath $fixturePath -ArgumentList $modeArgument -PassThru }
    else { Start-Process -FilePath $fixturePath -PassThru }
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
