# SPDX-License-Identifier: Apache-2.0
[CmdletBinding()]
param([Parameter(Mandatory)][string] $FixturePath)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -MemberDefinition @'
[StructLayout(LayoutKind.Sequential)]
public struct Point { public int X; public int Y; }
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
[DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);
[DllImport("user32.dll")] private static extern IntPtr WindowFromPoint(Point point);
[DllImport("user32.dll")] private static extern IntPtr GetAncestor(IntPtr window, uint flags);
[DllImport("user32.dll")] private static extern bool GetCursorPos(out Point point);
[DllImport("user32.dll")] private static extern bool SetCursorPos(int x, int y);
[DllImport("user32.dll")] private static extern void mouse_event(uint flags, uint x, uint y, uint data, UIntPtr extra);

public static bool ActivateTitleBar(IntPtr window, int x, int y) {
    const uint NoSize = 0x0001, NoMove = 0x0002, NoActivate = 0x0010;
    const uint LeftDown = 0x0002, LeftUp = 0x0004;
    const uint RootWindow = 2;
    const uint RaiseFlags = NoSize | NoMove | NoActivate;
    Point target = new Point { X = x, Y = y };
    if (!GetCursorPos(out Point original)) return false;
    SetWindowPos(window, IntPtr.Zero, 0, 0, 0, 0, RaiseFlags);
    // A covering window can stay ahead of the fixture in ordinary z-order.
    bool raised = GetAncestor(WindowFromPoint(target), RootWindow) != window
        && SetWindowPos(window, new IntPtr(-1), 0, 0, 0, 0, RaiseFlags);
    try {
        if (GetAncestor(WindowFromPoint(target), RootWindow) != window) return false;
        if (!SetCursorPos(x, y) || GetAncestor(WindowFromPoint(target), RootWindow) != window) return false;
        mouse_event(LeftDown, 0, 0, 0, UIntPtr.Zero);
        mouse_event(LeftUp, 0, 0, 0, UIntPtr.Zero);
        // Keep the hit point and window on top until the input queue releases the click.
        for (int attempt = 0; attempt < 25 && GetForegroundWindow() != window; ++attempt) {
            System.Threading.Thread.Sleep(20);
        }
        return true;
    } finally {
        SetCursorPos(original.X, original.Y);
        if (raised) SetWindowPos(window, new IntPtr(-2), 0, 0, 0, 0, RaiseFlags);
    }
}
'@ -Name TabsProbeWindow -Namespace Chrovelleaf
$env:SLINT_BACKEND = 'winit-software'
$automation = [System.Windows.Automation.AutomationElement]
$control = [System.Windows.Automation.ControlType]
$selection = [System.Windows.Automation.SelectionItemPattern]::Pattern
$descendants = [System.Windows.Automation.TreeScope]::Descendants

function Find-Node($root, [string] $name, $type) {
    $byName = [System.Windows.Automation.PropertyCondition]::new($automation::NameProperty, $name)
    $byType = [System.Windows.Automation.PropertyCondition]::new($automation::ControlTypeProperty, $type)
    $root.FindFirst($descendants, [System.Windows.Automation.AndCondition]::new($byName, $byType))
}

function Wait-For([string] $label, [scriptblock] $condition) {
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        if ($app.HasExited) { throw "Fixture exited while waiting for $label with $($app.ExitCode)." }
        try {
            $result = & $condition
            if ($result) { return $result }
        } catch [System.Windows.Automation.ElementNotAvailableException] {}
        Start-Sleep -Milliseconds 100
    }
    if ($window) {
        foreach ($node in $window.FindAll($descendants, [System.Windows.Automation.Condition]::TrueCondition)) {
            Write-Host "$($node.Current.ControlType.ProgrammaticName) $($node.Current.Name) enabled=$($node.Current.IsEnabled) focus=$($node.Current.HasKeyboardFocus)"
        }
    }
    throw "Timed out waiting for $label."
}

function Send-Command([string] $command) {
    "$command" | Set-Content -Encoding ascii -LiteralPath $pending
    Move-Item -LiteralPath $pending -Destination $commands
}

function Test-Panel([string] $name, $type, [string] $child) {
    $panel = Find-Node $window $name $type
    $panel -and (Find-Node $panel $child $control::Text)
}

$directory = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString()))
$commands = Join-Path $directory.FullName 'input'
$pending = "$commands.new"
$executable = (Resolve-Path -LiteralPath $FixturePath).Path
$originalWindow = [Chrovelleaf.TabsProbeWindow]::GetForegroundWindow()
$testWindow = [IntPtr]::Zero
$app = Start-Process -FilePath $executable -ArgumentList @('--tabs-accessibility', ('"{0}"' -f $commands)) -WindowStyle Hidden -PassThru
try {
    $byProcess = [System.Windows.Automation.PropertyCondition]::new($automation::ProcessIdProperty, $app.Id)
    $byRole = [System.Windows.Automation.PropertyCondition]::new($automation::ControlTypeProperty, $control::Window)
    $windowFilter = [System.Windows.Automation.AndCondition]::new($byProcess, $byRole)
    $window = Wait-For 'the responsive tabs window' {
        $candidate = $automation::RootElement.FindFirst([System.Windows.Automation.TreeScope]::Children, $windowFilter)
        if ($candidate -and (Find-Node $candidate 'Overview' $control::Pane)) { $candidate }
    }
    $testWindow = [IntPtr]$window.Current.NativeWindowHandle
    [void][Chrovelleaf.TabsProbeWindow]::SetForegroundWindow($testWindow)
    if ([Chrovelleaf.TabsProbeWindow]::GetForegroundWindow() -ne $testWindow) {
        $bounds = $window.Current.BoundingRectangle
        if (![Chrovelleaf.TabsProbeWindow]::ActivateTitleBar($testWindow, [int]($bounds.Left + 40), [int]($bounds.Top + 14))) {
            Write-Host 'The fixture title bar did not own the desktop hit point.'
        }
    }
    $null = Wait-For 'foreground ownership by the responsive tabs fixture' {
        [Chrovelleaf.TabsProbeWindow]::GetForegroundWindow() -eq $testWindow
    }
    $null = Wait-For 'the wide panel and disabled rows' {
        $details = Find-Node $window 'Details' $control::TabItem
        $history = Find-Node $window 'History' $control::TabItem
        (Test-Panel 'Overview' $control::Pane 'A') -and $details -and $history -and !$details.Current.IsEnabled -and !$history.Current.IsEnabled
    }
    Send-Command narrow
    $null = Wait-For 'the renamed narrow Pane and its child' {
        (Test-Panel 'Sections Overview' $control::Pane 'A') -and !(Find-Node $window 'Overview' $control::Pane)
    }
    Send-Command open
    $null = Wait-For 'the scoped list and row/key precedence' {
        $list = Find-Node $window 'Sections' $control::List
        if (!$list) { return $false }
        $overview = Find-Node $list 'Overview' $control::ListItem
        $details = Find-Node $list 'Details' $control::ListItem
        $history = Find-Node $list 'History' $control::ListItem
        $overview -and $details -and $history -and $overview.GetCurrentPattern($selection).Current.IsSelected `
            -and $overview.Current.HasKeyboardFocus -and !$details.Current.IsEnabled -and $history.Current.IsEnabled
    }
    Send-Command next
    $null = Wait-For 'unselected History to receive delegated keyboard focus' {
        $history = Find-Node $window 'History' $control::ListItem
        $history -and $history.Current.HasKeyboardFocus -and !$history.GetCurrentPattern($selection).Current.IsSelected
    }
    Send-Command disable-history
    $null = Wait-For 'History to lose focus and become disabled' {
        $history = Find-Node $window 'History' $control::ListItem
        $list = Find-Node $window 'Sections' $control::List
        $history -and $list -and !$history.Current.HasKeyboardFocus -and !$history.Current.IsEnabled -and $list.Current.HasKeyboardFocus
    }
    Send-Command enable-history
    $null = Wait-For 'History to become enabled' { (Find-Node $window 'History' $control::ListItem).Current.IsEnabled }
    Send-Command end
    $null = Wait-For 'the restored History focus' { (Find-Node $window 'History' $control::ListItem).Current.HasKeyboardFocus }
    Send-Command commit
    $null = Wait-For 'the newly selected History content' {
        (Test-Panel 'Sections History' $control::Pane 'C') -and !(Find-Node $window 'Sections' $control::List)
    }
    Send-Command wide
    $null = Wait-For 'the wide History pane and the still-selected disabled tab' {
        $history = Find-Node $window 'History' $control::TabItem
        (Test-Panel 'History' $control::Pane 'C') -and $history -and !$history.Current.IsEnabled `
            -and $history.GetCurrentPattern($selection).Current.IsSelected
    }
    Send-Command quit
    if (!$app.WaitForExit(5000) -or $app.ExitCode -ne 0) { throw 'Fixture did not exit successfully.' }
    'Windows UI Automation passed the responsive names, stock panel role, scoped descendants, disabled precedence, focus and selected content.'
} finally {
    $restoreFocus = [Chrovelleaf.TabsProbeWindow]::GetForegroundWindow() -in @($testWindow, [IntPtr]::Zero)
    if (!$app.HasExited) {
        $null = $app.CloseMainWindow()
        if (!$app.WaitForExit(3000)) { Stop-Process -Id $app.Id }
    }
    $app.Dispose()
    if ($restoreFocus -and $originalWindow -ne [IntPtr]::Zero) {
        [void][Chrovelleaf.TabsProbeWindow]::SetForegroundWindow($originalWindow)
    }
    foreach ($path in @($commands, $pending)) {
        if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path }
    }
    Remove-Item -LiteralPath $directory.FullName
}
