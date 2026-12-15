$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
. (Join-Path $PSScriptRoot '../fixture-window.ps1')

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
    [StructLayout(LayoutKind.Sequential)] private struct MonitorInfo {
        public uint Size;
        public Rect Monitor, Work;
        public uint Flags;
    }
    [StructLayout(LayoutKind.Sequential)] private struct GuiThread {
        public uint Size, Flags;
        public IntPtr Active, Focus, Capture, MenuOwner, MoveSize, Caret;
        public Rect CaretBounds;
    }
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
    [DllImport("user32.dll")] private static extern bool ClientToScreen(IntPtr hwnd, ref Point point);
    [DllImport("user32.dll")] private static extern bool GetClientRect(IntPtr hwnd, out Rect area);
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr hwnd, out Rect area);
    [DllImport("user32.dll")] private static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);
    [DllImport("user32.dll")] private static extern bool GetGUIThreadInfo(uint id, ref GuiThread info);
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

    public static object Describe(long handle) {
        var hwnd = Window(handle);
        Rect bounds;
        var monitor = new MonitorInfo { Size = (uint)Marshal.SizeOf(typeof(MonitorInfo)) };
        if (!GetWindowRect(hwnd, out bounds) || !GetMonitorInfo(MonitorFromWindow(hwnd, 2), ref monitor))
            throw new InvalidOperationException("Could not measure the projected fixture and its monitor");
        return new { hwnd = handle, bounds = Coordinates(bounds), work = Coordinates(monitor.Work),
            primary = (monitor.Flags & 1) != 0 };
    }

    private static int[] Coordinates(Rect rect) { return new[] { rect.Left, rect.Top, rect.Right, rect.Bottom }; }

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

    private static Point ClientPoint(IntPtr hwnd, int x, int y, int width, int height, out Rect area) {
        if (x < 0 || y < 0 || x >= width || y >= height || !GetClientRect(hwnd, out area))
            throw new InvalidOperationException("Could not measure projected client bounds");
        var point = new Point { X = x * area.Right / width, Y = y * area.Bottom / height };
        if (!ClientToScreen(hwnd, ref point)) throw new InvalidOperationException("Could not map projected client point");
        return point;
    }

    public static object InspectPoint(long handle, int x, int y, int width, int height) {
        var hwnd = Window(handle);
        Rect area;
        var point = ClientPoint(hwnd, x, y, width, height, out area);
        var hit = Hit(point);
        var kind = new StringBuilder(128);
        GetClassName(hit, kind, kind.Capacity);
        return new { hwnd = handle, foreground = GetForegroundWindow().ToInt64(), hit = hit.ToInt64(),
            hitClass = kind.ToString(), screen = new[] { point.X, point.Y }, client = new[] { area.Right, area.Bottom } };
    }

    public static object Move(long handle, int x, int y, int width, int height) {
        IntPtr hwnd = Window(handle);
        Rect area;
        var point = ClientPoint(hwnd, x, y, width, height, out area);
        if (Hit(point) != hwnd)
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
        Thread.Sleep(40);
        uint pid;
        var gui = new GuiThread { Size = (uint)Marshal.SizeOf(typeof(GuiThread)) };
        uint thread = GetWindowThreadProcessId(foreground, out pid);
        bool guiAvailable = thread != 0 && GetGUIThreadInfo(thread, ref gui);
        return new { down, foreground = foreground.ToInt64(), hit = hit.ToInt64(), point = new[] { point.X, point.Y },
            guiAvailable, focus = gui.Focus.ToInt64(), capture = gui.Capture.ToInt64() };
    }

    public static void Escape(long source, long peer) {
        var foreground = GetForegroundWindow();
        if (foreground != Window(source) && foreground != Window(peer))
            throw new InvalidOperationException("Escape requires a verified test window in the foreground");
        keybd_event(0x1b, 0, 0, UIntPtr.Zero);
        Thread.Sleep(80);
        keybd_event(0x1b, 0, 2, UIntPtr.Zero);
    }

    public static void NavigationKey(long source, bool down, bool shift) {
        if (down && GetForegroundWindow() != Window(source))
            throw new InvalidOperationException("Navigation requires the verified test window in the foreground");
        keybd_event(shift ? (byte)0xa0 : (byte)0x09, 0, down ? 0u : 2u, UIntPtr.Zero);
    }
}
'@
[TransferRailInput]::UsePhysicalPoints()
[Console]::WriteLine('ready')
$held = $false
$tabHeld = $false
$shiftHeld = $false
$raised = [IntPtr]::Zero
try {
    while ($null -ne ($line = [Console]::ReadLine())) {
        try {
            $message = ConvertFrom-Json -InputObject $line
            $reply = 'ok'
            switch ($message.op) {
                'list' { $reply = ConvertTo-Json -InputObject @([TransferRailInput]::Windows()) -Compress }
                'describe' { $reply = ConvertTo-Json -InputObject ([TransferRailInput]::Describe($message.hwnd)) -Compress }
                'inspect' { $reply = ConvertTo-Json -InputObject ([TransferRailInput]::InspectPoint($message.hwnd, $message.x, $message.y, $message.width, $message.height)) -Compress }
                'focus' { $reply = [TransferRailInput]::Focus($message.hwnd) }
                'raise' {
                    [void][TransferRailInput]::Describe($message.hwnd)
                    $handle = [IntPtr]$message.hwnd
                    if (![Chrovelleaf.FixtureWindow]::SetFixtureTopmost($handle, [bool]$message.topmost)) {
                        throw 'Could not change the stacking order of the owned projected fixture'
                    }
                    $raised = if ($message.topmost) { $handle } else { [IntPtr]::Zero }
                }
                'move' { $reply = ConvertTo-Json -InputObject ([TransferRailInput]::Move($message.hwnd, $message.x, $message.y, $message.width, $message.height)) -Compress }
                'button' {
                    $reply = ConvertTo-Json -InputObject ([TransferRailInput]::Button([bool]$message.down, $message.source)) -Compress
                    $held = [bool]$message.down
                }
                'escape' { [TransferRailInput]::Escape($message.source, $message.peer) }
                'tab' {
                    [TransferRailInput]::NavigationKey($message.source, [bool]$message.down, $false)
                    $tabHeld = [bool]$message.down
                }
                'shift' {
                    [TransferRailInput]::NavigationKey($message.source, [bool]$message.down, $true)
                    $shiftHeld = [bool]$message.down
                }
                default { throw 'Unknown projected input operation' }
            }
            [Console]::WriteLine($reply)
        } catch {
            [Console]::WriteLine('error ' + $_.Exception.Message)
        }
    }
} finally {
    if ($held) { [void][TransferRailInput]::Button($false, 0) }
    if ($tabHeld) { [TransferRailInput]::NavigationKey(0, $false, $false) }
    if ($shiftHeld) { [TransferRailInput]::NavigationKey(0, $false, $true) }
    if ($raised -ne [IntPtr]::Zero -and ([TransferRailInput]::Windows() | Where-Object handle -eq $raised.ToInt64())) {
        [void][Chrovelleaf.FixtureWindow]::SetFixtureTopmost($raised, $false)
    }
}
