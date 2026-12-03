param(
    [Parameter(Mandatory)][string] $Client,
    [Parameter(Mandatory)][string] $Probe,
    [Parameter(Mandatory)][ValidateSet('stock','extended')][string] $Mode,
    [switch] $Disclosure
)

$ErrorActionPreference = 'Stop'
$env:SLINT_BACKEND = 'winit-software'
$fixturePath = (Resolve-Path -LiteralPath $Client).Path
$probePath = (Resolve-Path -LiteralPath $Probe).Path
$fixture = if ($Disclosure) { Start-Process -FilePath $fixturePath -ArgumentList '--disclosure' -PassThru }
    else { Start-Process -FilePath $fixturePath -PassThru }
try {
    $probeArgs = @($fixture.Id, $Mode)
    if ($Disclosure) { $probeArgs += '--disclosure' }
    & $probePath @probeArgs
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
} finally {
    if (!$fixture.HasExited) {
        $null = $fixture.CloseMainWindow()
        if (!$fixture.WaitForExit(3000)) { Stop-Process -Id $fixture.Id }
    }
    $fixture.Dispose()
}
