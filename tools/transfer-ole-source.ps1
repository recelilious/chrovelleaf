[CmdletBinding()]
param([Parameter(Mandatory)][string]$Directory)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class OleFixtureWindow {
    [DllImport("user32.dll")]
    public static extern bool ShowWindow(IntPtr hwnd, int command);
}

'@
$form = [System.Windows.Forms.Form]::new()
$form.Text = 'Chrovelleaf OLE Source'
$form.ClientSize = [Drawing.Size]::new(240, 100)
$form.StartPosition = 'Manual'
$form.TopMost = $true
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
$lastFeedback = @{}
$surface.Add_GiveFeedback({
    param($sender, $eventArgs)
    $point = [System.Windows.Forms.Cursor]::Position
    $line = "ole-source-feedback:$($eventArgs.Effect):$($point.X),$($point.Y)"
    if ($lastFeedback.line -cne $line) {
        [Console]::WriteLine($line)
        $lastFeedback.line = $line
    }
})
$surface.Add_MouseDown({
    param($sender, $eventArgs)
    if ($eventArgs.Button -ne 'Left') { return }
    [Console]::WriteLine('ole-source-mousedown')
    $payload = [System.Windows.Forms.DataObject]::new()
    $payload.SetData([System.Windows.Forms.DataFormats]::FileDrop, $paths)
    $lastFeedback.Clear()
    $effect = $sender.DoDragDrop($payload, [System.Windows.Forms.DragDropEffects]::Copy)
    [Console]::WriteLine("ole-source-result:$effect")
})
$show = [System.Windows.Forms.Timer]::new()
$show.Interval = 200
$show.Add_Tick({
    $show.Stop()
    [void][OleFixtureWindow]::ShowWindow($form.Handle, 4)
    [Console]::WriteLine('ole-source-ready')
})
$show.Start()
try { [System.Windows.Forms.Application]::Run($form) }
finally { $show.Dispose() }
