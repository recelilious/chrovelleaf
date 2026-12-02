[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$target = if ($env:CARGO_TARGET_DIR) { $env:CARGO_TARGET_DIR } else { Join-Path $PWD 'target' }
$env:SLINT_SCALE_FACTOR = '2'
$evidence = Join-Path $PWD ".project-local/ci/divider-$PID"
& cargo run --locked --manifest-path examples/consumer/Cargo.toml --example divider-matrix --target-dir $target -- $evidence
if ($LASTEXITCODE) { exit $LASTEXITCODE }
& node tools/compare-divider.mjs reference/artifacts $evidence
if ($LASTEXITCODE) { exit $LASTEXITCODE }
& ./tools/check-divider-uia.ps1 -Fixture (Join-Path $target 'debug/examples/divider-matrix.exe')
