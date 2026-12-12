[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Executable,
    [Parameter(Mandatory)][string]$OutputDirectory,
    [ValidateRange(1, 10)][int]$Repetitions = 2
)
$ErrorActionPreference = 'Stop'
$program = (Resolve-Path -LiteralPath $Executable).Path
$output = (New-Item -ItemType Directory -Path $OutputDirectory).FullName
$desktop = Join-Path $PSScriptRoot '../with-desktop.ps1'
$env:SLINT_SCALE_FACTOR = '1'
foreach ($repeat in 1..$Repetitions) {
    foreach ($layout in @('grid','waterfall')) {
        $arms = if ($repeat % 2 -eq 1) { @('stock','sparse') } else { @('sparse','stock') }
        foreach ($arm in $arms) {
            foreach ($cycles in @(4,0)) {
                $stem = Join-Path $output "$layout-$arm-$cycles-$repeat"
                Get-CimInstance Win32_Processor |
                    Select-Object LoadPercentage,NumberOfLogicalProcessors |
                    ConvertTo-Json | Set-Content -LiteralPath "$stem.host.json"
                & $desktop -Program $program -ArgumentList @('card-view',$layout,$arm,'100000',"$cycles") |
                    Set-Content -LiteralPath "$stem.json"
                if ($LASTEXITCODE) { exit $LASTEXITCODE }
                $r = Get-Content -Raw -LiteralPath "$stem.json" | ConvertFrom-Json
                if ($r.protocol -ne 'Windows' -or !$r.exact_final_geometry -or $r.actions.Count -ne 15*$cycles) {
                    throw "Unexpected CardView result in $stem.json"
                }
                if ($cycles -and !($r.desktop.markers | Where-Object sequence -gt 0)) {
                    throw "No desktop image marker in $stem.json"
                }
                Write-Output "$layout $arm, $cycles cycles, repetition $repeat"
            }
        }
    }
}
