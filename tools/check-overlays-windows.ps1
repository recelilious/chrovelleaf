param(
    [Parameter(Mandatory)][string]$Executable,
    [Parameter(Mandatory)][string]$Output
)

$ErrorActionPreference = 'Stop'
& $Executable --verify
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

foreach ($scale in 1, 2) {
    $env:SLINT_SCALE_FACTOR = $scale
    & $Executable --capture $Output
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
