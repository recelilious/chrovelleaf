$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)

Add-Type @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class TransferRailInput {
    private delegate bool Enumerate(IntPtr hwnd, IntPtr data);
    [StructLayout(LayoutKind.Sequential)] private struct Point { public int X, Y; }
    [DllImport("user32.dll")] private static extern bool EnumWindows(Enumerate callback, IntPtr data);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr hwnd, StringBuilder text, int capacity);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint process);
    [DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int width, int height, uint flags);
    [DllImport("user32.dll")] private static extern bool ClientToScreen(IntPtr hwnd, ref Point point);
    [DllImport("user32.dll")] private static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")] private static extern IntPtr GetAncestor(IntPtr hwnd, uint flag);
    [DllImport("user32.dll")] private static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] private static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern bool AttachThreadInput(uint current, uint target, bool attach);
    [DllImport("kernel32.dll")] private static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] private static extern void mouse_event(uint flags, uint x, uint y, uint data, UIntPtr extra);
    [DllImport("user32.dll")] private static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);

    public static void UsePhysicalPoints() { SetThreadDpiAwarenessContext(new IntPtr(-4)); }

    private static bool IsRail(IntPtr hwnd) {
        if (!IsWindowVisible(hwnd)) return false;
        var name = new StringBuilder(128);
        if (GetClassName(hwnd, name, name.Capacity) == 0 || name.ToString() != "RAIL_WINDOW") return false;
        uint pid;
        GetWindowThreadProcessId(hwnd, out pid);
        if (pid == 0) return false;
        try { using (var process = Process.GetProcessById((int)pid)) return process.ProcessName == "msrdc"; }
        catch (ArgumentException) { return false; }
    }

    public static long[] Windows() {
        var result = new List<long>();
        EnumWindows((hwnd, _) => {
            if (IsRail(hwnd)) result.Add(hwnd.ToInt64());
            return true;
        }, IntPtr.Zero);
        return result.ToArray();
    }

    private static IntPtr Window(long handle) {
        var hwnd = new IntPtr(handle);
        if (!IsRail(hwnd)) throw new InvalidOperationException("Expected the live RAIL test window");
        return hwnd;
    }

    public static void Place(long handle, int x, int y) {
        if (!SetWindowPos(Window(handle), new IntPtr(-1), x, y, 0, 0, 0x11))
            throw new InvalidOperationException("Could not position the projected window");
    }

    public static void Move(long handle, int x, int y) {
        IntPtr hwnd = Window(handle);
        var point = new Point { X = x, Y = y };
        if (!ClientToScreen(hwnd, ref point) || GetAncestor(WindowFromPoint(point), 2) != hwnd
            || !SetCursorPos(point.X, point.Y))
            throw new InvalidOperationException("The projected client point is obscured");
    }

    public static void Button(bool down) { mouse_event(down ? 2u : 4u, 0, 0, 0, UIntPtr.Zero); }

    public static void Escape(long handle) {
        IntPtr hwnd = Window(handle);
        uint ignored;
        uint oldThread = GetWindowThreadProcessId(GetForegroundWindow(), out ignored);
        uint ownThread = GetCurrentThreadId();
        bool attached = oldThread != 0 && oldThread != ownThread && AttachThreadInput(ownThread, oldThread, true);
        try {
            SetForegroundWindow(hwnd);
            Thread.Sleep(80);
            if (GetForegroundWindow() != hwnd) throw new InvalidOperationException("Expected source foreground focus");
            keybd_event(0x1b, 0, 0, UIntPtr.Zero);
            Thread.Sleep(80);
            keybd_event(0x1b, 0, 2, UIntPtr.Zero);
        } finally {
            if (attached) AttachThreadInput(ownThread, oldThread, false);
        }
    }
}
'@
[TransferRailInput]::UsePhysicalPoints()
[Console]::WriteLine('ready')
$held = $false
try {
    while ($null -ne ($line = [Console]::ReadLine())) {
        try {
            $message = ConvertFrom-Json -InputObject $line
            $reply = 'ok'
            switch ($message.op) {
                'list' { $reply = ConvertTo-Json -InputObject @([TransferRailInput]::Windows()) -Compress }
                'place' { [TransferRailInput]::Place($message.hwnd, $message.x, $message.y) }
                'move' { [TransferRailInput]::Move($message.hwnd, $message.x, $message.y) }
                'button' { $held = [bool]$message.down; [TransferRailInput]::Button($held) }
                'escape' { [TransferRailInput]::Escape($message.hwnd) }
                default { throw 'Unknown projected input operation' }
            }
            [Console]::WriteLine($reply)
        } catch {
            [Console]::WriteLine('error ' + $_.Exception.Message)
        }
    }
} finally {
    if ($held) { [TransferRailInput]::Button($false) }
}
