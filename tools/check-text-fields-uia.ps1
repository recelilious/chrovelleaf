[CmdletBinding()]
param (
    [Parameter(Mandatory)]
    [string]$Fixture
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes

function Get-NamedElement($Window, [string]$Name) {
    $condition = [System.Windows.Automation.PropertyCondition]::new(
        [System.Windows.Automation.AutomationElement]::NameProperty, $Name
    )
    $Window.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $condition)
}

$start = [System.Diagnostics.ProcessStartInfo]::new((Resolve-Path -LiteralPath $Fixture).Path)
$start.UseShellExecute = $false
$start.CreateNoWindow = $true
$start.EnvironmentVariables['SLINT_BACKEND'] = 'winit-software'
$client = [System.Diagnostics.Process]::Start($start)
try {
    $deadline = [datetime]::UtcNow.AddSeconds(10)
    do {
        if ($client.HasExited) {
            throw 'The fixture exited before UI Automation found its search field.'
        }
        $client.Refresh()
        if ($client.MainWindowHandle -ne [IntPtr]::Zero) {
            $window = [System.Windows.Automation.AutomationElement]::FromHandle($client.MainWindowHandle)
            $search = Get-NamedElement $window 'Search'
            $title = Get-NamedElement $window 'Title Map'
            $notes = Get-NamedElement $window 'Notes'
            $clear = Get-NamedElement $window 'Clear search'
        }
        if ($search -and $title -and $notes -and $clear) { break }
        Start-Sleep -Milliseconds 100
    } while ([datetime]::UtcNow -lt $deadline)

    if (!$search -or !$title -or !$notes -or !$clear) {
        throw 'UI Automation did not expose all three fields and the clear button.'
    }
    foreach ($field in @($search, $title, $notes)) {
        if ($field.Current.ControlType -ne [System.Windows.Automation.ControlType]::Edit) {
            throw "Expected an Edit control for $($field.Current.Name)."
        }
    }
    if ($clear.Current.ControlType -ne [System.Windows.Automation.ControlType]::Button) {
        throw 'Expected an accessible clear button.'
    }

    $titleHelp = $title.Current.HelpText
    if ($titleHelp -ne 'Add a title') {
        throw 'The title placeholder was missing from UI Automation help text.'
    }
    $query = $search.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
    if ($query.Current.Value -ne 'maps' -or $query.Current.IsReadOnly) {
        throw 'The editable search field did not expose its initial value.'
    }
    $clear.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
    $deadline = [datetime]::UtcNow.AddSeconds(5)
    do {
        if ($query.Current.Value -eq '' -and !(Get-NamedElement $window 'Clear search')) {
            break
        }
        Start-Sleep -Milliseconds 50
    } while ([datetime]::UtcNow -lt $deadline)
    if ($query.Current.Value -ne '' -or (Get-NamedElement $window 'Clear search')) {
        throw 'The clear action did not update the value and remove the button.'
    }

    [pscustomobject]@{
        fields = @($search.Current.Name, $title.Current.Name, $notes.Current.Name)
        titleHelp = $titleHelp
        searchValueAfterInvoke = $query.Current.Value
        clearAvailableAfterInvoke = $false
    } | ConvertTo-Json -Compress
} finally {
    if (!$client.HasExited) {
        $null = $client.CloseMainWindow()
        if (!$client.WaitForExit(2000)) { $client.Kill() }
    }
    $client.Dispose()
}
