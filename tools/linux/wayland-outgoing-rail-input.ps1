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
    [StructLayout(LayoutKind.Sequential)] private struct Rect { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] private struct Mouse {
        public int X, Y;
        public uint Data, Flags, Time;
        public IntPtr Extra;
    }
    [StructLayout(LayoutKind.Sequential)] private struct Input { public uint Type; public Mouse Mouse; }
    [DllImport("user32.dll")] private static extern bool EnumWindows(Enumerate callback, IntPtr data);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr hwnd, StringBuilder text, int capacity);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int capacity);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint process);
    [DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int width, int height, uint flags);
    [DllImport("user32.dll")] private static extern bool ClientToScreen(IntPtr hwnd, ref Point point);
    [DllImport("user32.dll")] private static extern bool GetClientRect(IntPtr hwnd, out Rect area);
    [DllImport("user32.dll")] private static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")] private static extern IntPtr GetAncestor(IntPtr hwnd, uint flag);
    [DllImport("user32.dll")] private static extern bool GetCursorPos(out Point point);
    [DllImport("user32.dll")] private static extern int GetSystemMetrics(int id);
    [DllImport("user32.dll")] private static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern bool AttachThreadInput(uint current, uint other, bool attach);
    [DllImport("kernel32.dll")] private static extern uint GetCurrentThreadId();
    [DllImport("user32.dll", SetLastError = true)] private static extern uint SendInput(uint count, Input[] inputs, int size);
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

    public static object[] Windows() {
        var result = new List<object>();
        EnumWindows((hwnd, _) => {
            if (IsRail(hwnd)) {
                var title = new StringBuilder(256);
                GetWindowText(hwnd, title, title.Capacity);
                result.Add(new { handle = hwnd.ToInt64(), title = title.ToString() });
            }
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

    public static long Focus(long handle) {
        IntPtr hwnd = Window(handle);
        uint unused;
        uint previous = GetWindowThreadProcessId(GetForegroundWindow(), out unused);
        uint current = GetCurrentThreadId();
        bool attached = previous != 0 && current != previous && AttachThreadInput(current, previous, true);
        try {
            SetForegroundWindow(hwnd);
            Thread.Sleep(80);
            if (GetForegroundWindow() != hwnd) throw new InvalidOperationException("The projected source did not take foreground focus");
        } finally {
            if (attached) AttachThreadInput(current, previous, false);
        }
        return hwnd.ToInt64();
    }

    private static void MouseInput(uint flags, int x = 0, int y = 0) {
        var message = new Input { Mouse = new Mouse { X = x, Y = y, Flags = flags } };
        if (SendInput(1, new[] { message }, Marshal.SizeOf(typeof(Input))) != 1)
            throw new InvalidOperationException("SendInput failed with " + Marshal.GetLastWin32Error());
    }

    private static IntPtr Hit(Point point) { return GetAncestor(WindowFromPoint(point), 2); }

    public static object Move(long handle, int x, int y, int width, int height) {
        IntPtr hwnd = Window(handle);
        Rect area;
        if (!GetClientRect(hwnd, out area)) throw new InvalidOperationException("Could not measure projected client bounds");
        var point = new Point { X = x * area.Right / width, Y = y * area.Bottom / height };
        if (!ClientToScreen(hwnd, ref point) || Hit(point) != hwnd)
            throw new InvalidOperationException("The projected client point is obscured");
        int left = GetSystemMetrics(76), top = GetSystemMetrics(77);
        int spanX = GetSystemMetrics(78), spanY = GetSystemMetrics(79);
        if (spanX <= 0 || spanY <= 0) throw new InvalidOperationException("Could not measure the virtual desktop");
        int absoluteX = (int)(((point.X - left) * 65536L + 32768) / spanX);
        int absoluteY = (int)(((point.Y - top) * 65536L + 32768) / spanY);
        Point before, after;
        GetCursorPos(out before);
        const uint moveAbsoluteVirtual = 0xE001;
        MouseInput(moveAbsoluteVirtual, absoluteX, absoluteY);
        Thread.Sleep(45);
        if (!GetCursorPos(out after) || Hit(after) != hwnd || Math.Abs(after.X - point.X) > 2 || Math.Abs(after.Y - point.Y) > 2)
            throw new InvalidOperationException("SendInput did not reach the selected projected client point");
        return new { hwnd = handle, foreground = GetForegroundWindow().ToInt64(), client = new[] { area.Right, area.Bottom },
            requested = new[] { point.X, point.Y }, before = new[] { before.X, before.Y }, after = new[] { after.X, after.Y },
            desktop = new[] { left, top, spanX, spanY } };
    }

    public static object Button(bool down, long source) {
        Point point;
        GetCursorPos(out point);
        var hit = Hit(point);
        var foreground = GetForegroundWindow();
        if (down && (hit != Window(source) || foreground != hit))
            throw new InvalidOperationException("A press requires the visible source to own the hit and foreground");
        MouseInput(down ? 2u : 4u);
        return new { down, foreground = foreground.ToInt64(), hit = hit.ToInt64(), point = new[] { point.X, point.Y } };
    }

    public static void Escape(long source, long peer) {
        var foreground = GetForegroundWindow();
        if (foreground != Window(source) && foreground != Window(peer))
            throw new InvalidOperationException("Escape requires a verified test window in the foreground");
        keybd_event(0x1b, 0, 0, UIntPtr.Zero);
        Thread.Sleep(80);
        keybd_event(0x1b, 0, 2, UIntPtr.Zero);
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
                'focus' { $reply = [TransferRailInput]::Focus($message.hwnd) }
                'move' { $reply = ConvertTo-Json -InputObject ([TransferRailInput]::Move($message.hwnd, $message.x, $message.y, $message.width, $message.height)) -Compress }
                'button' {
                    $reply = ConvertTo-Json -InputObject ([TransferRailInput]::Button([bool]$message.down, $message.source)) -Compress
                    $held = [bool]$message.down
                }
                'escape' { [TransferRailInput]::Escape($message.source, $message.peer) }
                default { throw 'Unknown projected input operation' }
            }
            [Console]::WriteLine($reply)
        } catch {
            [Console]::WriteLine('error ' + $_.Exception.Message)
        }
    }
} finally {
    if ($held) { [void][TransferRailInput]::Button($false, 0) }
}
