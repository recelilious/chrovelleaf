param(
    [Parameter(Mandatory)][string] $Client,
    [Parameter(Mandatory)][string] $Probe,
    [Parameter(Mandatory)][ValidateSet('stock','extended')][string] $Mode
)

$ErrorActionPreference = 'Stop'
$env:SLINT_BACKEND = 'winit-software'
$fixturePath = (Resolve-Path -LiteralPath $Client).Path
$probePath = (Resolve-Path -LiteralPath $Probe).Path
$fixture = Start-Process -FilePath $fixturePath -PassThru
try {
    & $probePath $fixture.Id $Mode
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
} finally {
    if (!$fixture.HasExited) {
        $null = $fixture.CloseMainWindow()
        if (!$fixture.WaitForExit(3000)) { Stop-Process -Id $fixture.Id }
    }
    $fixture.Dispose()
}
