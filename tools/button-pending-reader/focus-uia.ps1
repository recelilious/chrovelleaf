param(
    [Parameter(Mandatory)][long]$Window,
    [ValidateSet('Archive samples','Fixture anchor')][string]$Name = 'Archive samples',
    [switch]$Optional
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$automation = [System.Windows.Automation.AutomationElement]
$root = $automation::FromHandle([IntPtr]$Window)
$condition = [System.Windows.Automation.PropertyCondition]::new($automation::NameProperty, $Name)
$button = $root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $condition)
if (!$button -and $Optional) { exit 0 }
if (!$button -or $button.Current.ControlType -ne [System.Windows.Automation.ControlType]::Button) {
    throw 'The packaged fixture has no named UI Automation Button.'
}
$button.SetFocus()
for ($attempt = 0; $attempt -lt 40; $attempt++) {
    if ($automation::FocusedElement.Current.Name -eq $Name) {
        if ($Optional) { Write-Output 'focused' }
        exit 0
    }
    Start-Sleep -Milliseconds 35
}
throw 'Windows UI Automation did not report focus on the fixture Button.'
