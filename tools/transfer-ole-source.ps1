[CmdletBinding()]
param([Parameter(Mandatory)][string]$Directory)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$form = [System.Windows.Forms.Form]::new()
$form.Text = 'Chrovelleaf OLE Source'
$form.ClientSize = [Drawing.Size]::new(240, 100)
$form.StartPosition = 'Manual'
$area = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$form.Location = [Drawing.Point]::new($area.Right - 310, $area.Top + 100)
$surface = [System.Windows.Forms.Label]::new()
$surface.Text = 'Drag the fixture files'
$surface.TextAlign = 'MiddleCenter'
$surface.Dock = 'Fill'
$form.Controls.Add($surface)
$file = 'Sample ' + [char]0x6587 + '.txt'
$paths = [string[]]@((Join-Path $Directory $file), (Join-Path $Directory 'Second.txt'))
foreach ($path in $paths) {
    if (!(Test-Path -LiteralPath $path -PathType Leaf)) { throw "Fixture file is missing: $path" }
}
$surface.Add_MouseDown({
    param($sender, $eventArgs)
    if ($eventArgs.Button -ne 'Left') { return }
    $payload = [System.Windows.Forms.DataObject]::new()
    $payload.SetData([System.Windows.Forms.DataFormats]::FileDrop, $paths)
    [void]$sender.DoDragDrop($payload, [System.Windows.Forms.DragDropEffects]::Copy)
})
[System.Windows.Forms.Application]::Run($form)
