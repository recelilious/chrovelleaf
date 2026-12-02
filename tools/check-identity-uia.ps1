[CmdletBinding()]
param([Parameter(Mandatory)][string]$Executable)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes

$child = Start-Process -FilePath $Executable -ArgumentList '--probe' -WindowStyle Hidden -PassThru
$deadline = [DateTime]::UtcNow.AddSeconds(10)
try {
    do {
        $child.Refresh()
        if ($child.HasExited) { throw 'Identity fixture exited before exposing the window.' }
        if ($child.MainWindowHandle -ne 0) {
            $root = [System.Windows.Automation.AutomationElement]::FromHandle($child.MainWindowHandle)
            $nodes = @($root.FindAll(
                [System.Windows.Automation.TreeScope]::Descendants,
                [System.Windows.Automation.Condition]::TrueCondition
            ) | ForEach-Object {
                [PSCustomObject]@{
                    name = $_.Current.Name
                    role = $_.Current.ControlType.ProgrammaticName
                    focusable = $_.Current.IsKeyboardFocusable
                }
            })
            if ($nodes.name -ccontains 'Portrait') { break }
        }
        Start-Sleep -Milliseconds 100
    } while ([DateTime]::UtcNow -lt $deadline)

    foreach ($expected in @(
        @{ Name = 'Portrait'; Role = 'Image'; Count = 1 },
        @{ Name = 'Missing portrait'; Role = 'Image'; Count = 1 },
        @{ Name = 'Team'; Role = 'Group'; Count = 2 },
        @{ Name = 'Active'; Role = 'Text'; Count = 4 },
        @{ Name = 'New activity'; Role = 'Image'; Count = 1 },
        @{ Name = '99+'; Role = 'Text'; Count = 1 }
    )) {
        $actual = @($nodes | Where-Object { $_.name -ceq $expected.Name })
        if ($actual.Count -ne $expected.Count -or
            ($actual | Where-Object { $_.role -cne ('ControlType.' + $expected.Role) -or $_.focusable })) {
            throw "Unexpected UI Automation nodes for '$($expected.Name)': $($actual | ConvertTo-Json -Compress)"
        }
    }
    foreach ($name in 'Loaded action', 'Shared Text', 'Loading') {
        if ($nodes.name -ccontains $name) {
            throw "Loading content remains in the UI Automation tree: '$name'"
        }
    }
    $nodes | ConvertTo-Json -Depth 3
} finally {
    if (!$child.HasExited) { $child.Kill(); $child.WaitForExit() }
    $child.Dispose()
}
