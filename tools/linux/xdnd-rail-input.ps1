param([string]$Operation,[long]$Window,[string]$Title = '',[int]$X,[int]$Y,[int]$Width,[int]$Height)
$ErrorActionPreference='Stop'
Add-Type @"
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
public static class RailProbe {
    private delegate bool WinCallback(IntPtr hwnd, IntPtr data);
    [StructLayout(LayoutKind.Sequential)] private struct Point { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] private struct Rect { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] private static extern bool EnumWindows(WinCallback f, IntPtr data);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern int GetClassName(IntPtr hwnd, StringBuilder text, int length);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int length);
    [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] private static extern bool GetClientRect(IntPtr hwnd, out Rect bounds);
    [DllImport("user32.dll")] private static extern bool ClientToScreen(IntPtr hwnd, ref Point point);
    [DllImport("user32.dll")] private static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")] private static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);
    [DllImport("user32.dll")] private static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] private static extern bool GetCursorPos(out Point point);
    [DllImport("user32.dll")] private static extern bool AttachThreadInput(uint current, uint target, bool attach);
    [DllImport("kernel32.dll")] private static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] private static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
    private static bool IsRail(IntPtr hwnd) {
        uint pid;
        GetWindowThreadProcessId(hwnd, out pid);
        if (!IsWindowVisible(hwnd) || pid == 0) return false;
        var text = new StringBuilder(128);
        GetClassName(hwnd, text, text.Capacity);
        if (text.ToString() != "RAIL_WINDOW") return false;
        try { using (var process=Process.GetProcessById((int)pid)) return process.ProcessName == "msrdc"; }
        catch (ArgumentException) { return false; }
    }
    public static void List(string title) {
        EnumWindows((hwnd, extra) => {
            if (IsRail(hwnd)) {
                var text = new StringBuilder(256);
                GetWindowText(hwnd, text, text.Capacity);
                if (text.ToString().StartsWith(title, StringComparison.Ordinal)) Console.WriteLine(hwnd.ToInt64());
            }
            return true;
        }, IntPtr.Zero);
    }
    public static void PointAtSource(long handle, int x, int y, int width, int height) {
        var hwnd = new IntPtr(handle);
        Rect bounds;
        if (x < 0 || y < 0 || x >= width || y >= height || !IsRail(hwnd) || GetForegroundWindow() != hwnd
            || !GetClientRect(hwnd, out bounds) || bounds.Right <= 0 || bounds.Bottom <= 0)
            throw new InvalidOperationException("Expected a point inside the focused fixture projection");
        var point = new Point { X = x * bounds.Right / width, Y = y * bounds.Bottom / height };
        if (!ClientToScreen(hwnd, ref point) || GetAncestor(WindowFromPoint(point), 2) != hwnd)
            throw new InvalidOperationException("The fixture projection is obscured at the drag origin");
        if (!SetCursorPos(point.X, point.Y)) throw new InvalidOperationException("Could not move the host cursor");
        Thread.Sleep(80);
        Point actual;
        if (!GetCursorPos(out actual) || GetAncestor(WindowFromPoint(actual), 2) != hwnd
            || actual.X != point.X || actual.Y != point.Y)
            throw new InvalidOperationException("The host cursor did not reach the drag origin");
        Console.WriteLine("Win32 cursor at ({0}, {1}) inside RAIL window {2}", actual.X, actual.Y, handle);
    }
    public static void Act(long handle, bool sendEscape) {
        IntPtr hwnd = new IntPtr(handle);
        if (!IsRail(hwnd)) throw new InvalidOperationException("Expected the fixture RAIL projection");
        uint foregroundPid;
        uint foregroundThread = GetWindowThreadProcessId(GetForegroundWindow(), out foregroundPid);
        uint ownThread = GetCurrentThreadId();
        bool attached = foregroundThread != 0 && foregroundThread != ownThread && AttachThreadInput(ownThread, foregroundThread, true);
        try {
            SetForegroundWindow(hwnd);
            Thread.Sleep(80);
            if (!sendEscape) {
                if (GetForegroundWindow() != hwnd) throw new InvalidOperationException("The fixture projection did not take foreground focus");
                return;
            }
            if (GetForegroundWindow() == hwnd) {
                keybd_event(0x1b, 0, 0, UIntPtr.Zero);
                Thread.Sleep(90);
                keybd_event(0x1b, 0, 2, UIntPtr.Zero);
                Console.WriteLine("Win32 Escape to foreground fixture");
            } else { throw new InvalidOperationException("The fixture lost foreground focus before Escape");
            }
        } finally {
            if (attached) AttachThreadInput(ownThread, foregroundThread, false);
        }
    }
}
"@
if ($Operation -eq 'list') { [RailProbe]::List($Title) }
elseif ($Operation -eq 'escape') { [RailProbe]::Act($Window,$true) }
elseif ($Operation -eq 'focus') { [RailProbe]::Act($Window,$false) }
elseif ($Operation -eq 'point') { [RailProbe]::PointAtSource($Window,$X,$Y,$Width,$Height) }
else { throw 'Unknown operation' }
