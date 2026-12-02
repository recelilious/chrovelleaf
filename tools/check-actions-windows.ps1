param(
    [Parameter(Mandatory)][string]$Fixture,
    [Parameter(Mandatory)][string]$OutputDirectory
)

$ErrorActionPreference = 'Stop'
$env:SLINT_BACKEND = 'winit-software'
$env:SLINT_SCALE_FACTOR = '2'
$env:SLINT_DEBUG_PERFORMANCE = 'refresh_lazy,console'
$executable = (Resolve-Path -LiteralPath $Fixture).Path
foreach ($theme in @('light', 'dark')) {
    $destination = Join-Path $OutputDirectory $theme
    $null = New-Item -ItemType Directory -Path $destination -Force
    $log = Join-Path $destination 'run.log'
    & $executable --verify $theme $destination 2>&1 | Tee-Object -FilePath $log
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    $contents = Get-Content -LiteralPath $log -Raw
    if ($contents -notmatch 'Backend: software' -or $contents -notmatch 'verified action callbacks') {
        throw "Missing Windows software renderer or action behavior evidence for $theme."
    }
}
