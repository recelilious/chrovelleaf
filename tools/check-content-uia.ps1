[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Executable
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes

function Read-ContentTree([string[]]$Arguments, [string]$ExpectedText) {
    $launch = @{
        FilePath = $Executable
        WindowStyle = 'Hidden'
        PassThru = $true
    }
    if ($Arguments.Count) { $launch.ArgumentList = $Arguments }
    $child = Start-Process @launch
    $deadline = [DateTime]::UtcNow.AddSeconds(12)
    try {
        do {
            $child.Refresh()
            if ($child.HasExited) { throw "The content example exited with code $($child.ExitCode)." }
            if ($child.MainWindowHandle -ne 0) {
                $root = [System.Windows.Automation.AutomationElement]::FromHandle($child.MainWindowHandle)
                $all = $root.FindAll(
                    [System.Windows.Automation.TreeScope]::Descendants,
                    [System.Windows.Automation.Condition]::TrueCondition
                )
                $tree = @($all | ForEach-Object {
                    [PSCustomObject]@{
                        name = $_.Current.Name
                        type = $_.Current.ControlType.ProgrammaticName
                        focusable = $_.Current.IsKeyboardFocusable
                        left = $_.Current.BoundingRectangle.Left
                    }
                })
                if ($tree.name -ccontains $ExpectedText) { return $tree }
            }
            Start-Sleep -Milliseconds 100
        } while ([DateTime]::UtcNow -lt $deadline)
        throw "Content example did not expose the name '$ExpectedText' through Windows UI Automation."
    } finally {
        if (!$child.HasExited) { $child.Kill(); $child.WaitForExit() }
        $child.Dispose()
    }
}

$visible = @(Read-ContentTree -Arguments @() -ExpectedText 'Document header')
$hidden = @(Read-ContentTree -Arguments @('--hidden') -ExpectedText 'Ctrl + S')

foreach ($name in 'Document header', 'Document footer') {
    $match = @($visible | Where-Object { $_.name -ceq $name })
    if ($match.Count -ne 1 -or $match[0].type -cne 'ControlType.Group') {
        throw "Unexpected landmark for $($name): $($match | ConvertTo-Json -Compress)"
    }
    if ($hidden.name -ccontains $name) { throw "Hidden landmark survived: $($name)" }
}

foreach ($text in 'Content and typography', 'Default heading', 'Ctrl + S', 'Section header', 'Section footer',
    'A narrow text column shows a single-line ellipsis.', 'First child', 'Second child') {
    $match = @($visible | Where-Object { $_.name -ceq $text })
    if ($match.Count -ne 1 -or $match[0].type -cne 'ControlType.Text' -or $match[0].focusable) {
        throw "Expected one passive text node for '$text': $($match | ConvertTo-Json -Compress)"
    }
}

$names = [string[]]$visible.name
foreach ($side in @{ name = '$1,234.50'; rtl = $false }, @{ name = '12'; rtl = $true }) {
    $index = [Array]::IndexOf($names, $side.name)
    if ($index -lt 1 -or $names[$index - 1] -cne 'Total') {
        throw "Expected label before value in the accessibility tree for $($side.name)."
    }
    $label = $visible[$index - 1]
    $value = $visible[$index]
    if ($label.type -cne 'ControlType.Text' -or $value.type -cne 'ControlType.Text' -or
        $label.focusable -or $value.focusable -or $label.left -eq $value.left -or
        ($label.left -gt $value.left) -ne $side.rtl) {
        throw "Unexpected side label arrangement for $($side.name)."
    }
}

foreach ($text in 'A pending message', 'Hidden body copy', 'Hidden heading', 'Hidden shortcut') {
    if ($visible.name -ccontains $text) { throw "Hidden or inert text survived: $text" }
}
foreach ($text in 'First child', 'Second child', 'Content and typography', 'Read-only summary') {
    if ($hidden.name -ccontains $text) { throw "Child of a hidden slot survived: $text" }
}

$pending = @(Read-ContentTree -Arguments @('--skeleton-lines-a11y', 'loading') -ExpectedText 'Text skeleton probe')
$settled = @(Read-ContentTree -Arguments @('--skeleton-lines-a11y', 'settled') -ExpectedText 'Text skeleton probe')
$copy = 'Bright red leaves drift past the garden gate.'
if (@($pending | Where-Object { $_.name -ceq $copy -or $_.type -ceq 'ControlType.Edit' -or $_.focusable }).Count) {
    throw 'Loading Text exposes an accessible name, editor or tab stop.'
}
$realized = @($settled | Where-Object { $_.name -ceq $copy })
if ($realized.Count -ne 1 -or $realized[0].type -cne 'ControlType.Text' -or $realized[0].focusable) {
    throw 'Settled Text must expose one passive text node with the full copy.'
}
@{ visible = $visible; hidden = $hidden; pending = $pending; settled = $settled } | ConvertTo-Json -Depth 4
