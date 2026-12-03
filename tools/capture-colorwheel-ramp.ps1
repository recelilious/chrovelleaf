[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Executable,
    [Parameter(Mandatory)][string]$Output
)

$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force -Path $Output | Out-Null
$oldScale = $env:SLINT_SCALE_FACTOR
function Get-ProcessorLoad {
    (Get-CimInstance Win32_PerfFormattedData_PerfOS_Processor -Filter "Name = '_Total'").PercentProcessorTime
}
try {
    foreach ($scale in @('1', '2')) {
        foreach ($theme in @('light', 'dark')) {
            $env:SLINT_SCALE_FACTOR = $scale
            $before = Get-ProcessorLoad
            & $Executable --wheel-ramp $Output $theme
            if ($LASTEXITCODE) { exit $LASTEXITCODE }
            [ordered]@{before=$before; after=(Get-ProcessorLoad)} | ConvertTo-Json -Compress |
                Set-Content -LiteralPath (Join-Path $Output "$theme-${scale}x-load.json")
        }
    }
} finally {
    $env:SLINT_SCALE_FACTOR = $oldScale
}
