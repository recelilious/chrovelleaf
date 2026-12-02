[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$target = if ($env:CARGO_TARGET_DIR) { $env:CARGO_TARGET_DIR } else { Join-Path $PWD 'target' }
$evidence = Join-Path $PWD ('.project-local/ci/divider-' + [guid]::NewGuid())
$null = New-Item -ItemType Directory -Path $evidence
& cargo build --locked --manifest-path examples/consumer/Cargo.toml --example divider-matrix --target-dir $target
if ($LASTEXITCODE) { exit $LASTEXITCODE }
$snapshot = Join-Path $evidence 'divider-matrix.exe'
Copy-Item -LiteralPath (Join-Path $target 'debug/examples/divider-matrix.exe') -Destination $snapshot
try {
    $env:SLINT_SCALE_FACTOR = '2'
    & ./tools/with-desktop.ps1 -Program $snapshot -ArgumentList @($evidence)
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    & node tools/compare-divider.mjs reference/artifacts $evidence
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    & ./tools/with-desktop.ps1 -Program pwsh -ArgumentList @('-NoProfile', '-File', 'tools/check-divider-uia.ps1', '-Fixture', $snapshot)
    exit $LASTEXITCODE
} finally {
    Remove-Item -LiteralPath $snapshot
}
