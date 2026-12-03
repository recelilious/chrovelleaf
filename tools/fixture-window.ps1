# SPDX-License-Identifier: Apache-2.0
Add-Type -MemberDefinition @'
[StructLayout(LayoutKind.Sequential)]
public struct Point { public int X; public int Y; }
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
[DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);
[DllImport("user32.dll")] private static extern IntPtr WindowFromPoint(Point point);
[DllImport("user32.dll")] private static extern IntPtr GetAncestor(IntPtr window, uint flags);
[DllImport("user32.dll")] public static extern bool GetCursorPos(out Point point);
[DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
[DllImport("user32.dll")] private static extern void mouse_event(uint flags, uint x, uint y, uint data, UIntPtr extra);

public static bool SetFixtureTopmost(IntPtr window, bool topmost) {
    const uint NoSize = 0x0001, NoMove = 0x0002, NoActivate = 0x0010;
    return SetWindowPos(window, new IntPtr(topmost ? -1 : -2), 0, 0, 0, 0, NoSize | NoMove | NoActivate);
}

public static IntPtr RootWindowAtCursor() {
    Point point;
    return GetCursorPos(out point) ? GetAncestor(WindowFromPoint(point), 2) : IntPtr.Zero;
}

private static bool CursorHitsForegroundWindow(IntPtr window, int x, int y) {
    const uint RootWindow = 2;
    Point point;
    return window != IntPtr.Zero && GetForegroundWindow() == window
        && GetCursorPos(out point) && point.X == x && point.Y == y
        && GetAncestor(WindowFromPoint(point), RootWindow) == window;
}

public static bool ClickAtCursor(IntPtr window, int x, int y) {
    if (!CursorHitsForegroundWindow(window, x, y)) return false;
    mouse_event(0x0002, 0, 0, 0, UIntPtr.Zero);
    mouse_event(0x0004, 0, 0, 0, UIntPtr.Zero);
    return true;
}

public static bool WheelAtCursor(IntPtr window, int x, int y, int delta) {
    if (!CursorHitsForegroundWindow(window, x, y)) return false;
    mouse_event(0x0800, 0, 0, unchecked((uint)delta), UIntPtr.Zero);
    return true;
}

public static bool ActivateHitPoint(IntPtr window, int x, int y) {
    const uint NoSize = 0x0001, NoMove = 0x0002, NoActivate = 0x0010;
    const uint LeftDown = 0x0002, LeftUp = 0x0004;
    const uint RootWindow = 2;
    const uint RaiseFlags = NoSize | NoMove | NoActivate;
    Point target = new Point { X = x, Y = y };
    Point original;
    if (!GetCursorPos(out original)) return false;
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
        return GetForegroundWindow() == window;
    } finally {
        SetCursorPos(original.X, original.Y);
        if (raised) SetWindowPos(window, new IntPtr(-2), 0, 0, 0, 0, RaiseFlags);
    }
}
'@ -Name FixtureWindow -Namespace Chrovelleaf
