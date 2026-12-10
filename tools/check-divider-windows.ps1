[CmdletBinding()]
param([switch]$VerifyPlacement)

$ErrorActionPreference = 'Stop'
$target = if ($env:CARGO_TARGET_DIR) { $env:CARGO_TARGET_DIR } else { Join-Path $PWD 'target' }
$gitDir = git rev-parse --path-format=absolute --git-common-dir
if ($LASTEXITCODE) { exit $LASTEXITCODE }
$evidence = Join-Path (Split-Path -Parent $gitDir) ('.project-local/ci/divider-' + [guid]::NewGuid())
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
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
} finally {
    Remove-Item -LiteralPath $snapshot
}

if ($VerifyPlacement) {
    & node reference/capture.mjs --verify --divider-placement (Join-Path $evidence 'browser')
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    & cargo run --locked --manifest-path examples/consumer/Cargo.toml --target-dir $target --features divider-caps --example divider-caps -- --placement (Join-Path $evidence 'native')
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    & node tools/compare-divider-placement.mjs (Join-Path $evidence 'browser') (Join-Path $evidence 'native') (Join-Path $evidence 'placement.json') --stock
    exit $LASTEXITCODE
}
