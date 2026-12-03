# SPDX-License-Identifier: Apache-2.0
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

public static bool ActivateHitPoint(IntPtr window, int x, int y) {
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
'@ -Name FixtureWindow -Namespace Chrovelleaf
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
