Add-Type -TypeDefinition @"
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;

public static class EditorImeGeometry {
    [StructLayout(LayoutKind.Sequential)] private struct Point {
        public int X, Y;
        public Point(int x, int y) { X = x; Y = y; }
    }
    [StructLayout(LayoutKind.Sequential)] private struct Rect {
        public int Left, Top, Right, Bottom;
    }
    [StructLayout(LayoutKind.Sequential)] private struct MonitorInfo {
        public int Size;
        public Rect Monitor, Work;
        public uint Flags;
    }
    [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr window);
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr window, out Rect rectangle);
    [DllImport("user32.dll")] private static extern bool GetClientRect(IntPtr window, out Rect rectangle);
    [DllImport("user32.dll")] private static extern bool ClientToScreen(IntPtr window, ref Point point);
    [DllImport("user32.dll")] private static extern IntPtr MonitorFromWindow(IntPtr window, uint flags);
    [DllImport("user32.dll")] private static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);
    [DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int cx, int cy, uint flags);

    public static void SizeClient(IntPtr window, int width, int height) {
        if (!GetWindowRect(window, out Rect outer) || !GetClientRect(window, out Rect client) ||
            !SetWindowPos(window, IntPtr.Zero, 0, 0, width + outer.Right - outer.Left - client.Right,
                height + outer.Bottom - outer.Top - client.Bottom, 0x16)) {
            throw new InvalidOperationException("Could not size the fixture client.");
        }
    }

    public static void Place(IntPtr window, bool moved) {
        var info = new MonitorInfo { Size = Marshal.SizeOf<MonitorInfo>() };
        if (!GetMonitorInfo(MonitorFromWindow(window, 2), ref info) || !GetWindowRect(window, out Rect outer)) {
            throw new InvalidOperationException("Cannot measure the fixture monitor and outer rectangle.");
        }
        int x = info.Work.Left + (moved ? 160 : 40);
        int y = info.Work.Top + (moved ? 110 : 40);
        if (x + outer.Right - outer.Left > info.Work.Right || y + outer.Bottom - outer.Top > info.Work.Bottom) {
            throw new InvalidOperationException("The fixture does not fit at this scale and position.");
        }
        // Preserve size, z-order and activation. UIA acquires focus separately.
        if (!SetWindowPos(window, IntPtr.Zero, x, y, 0, 0, 0x15)) {
            throw new InvalidOperationException("Could not position the fixture.");
        }
    }

    public static int[] ClientBounds(IntPtr window) {
        var topLeft = new Point(0, 0);
        if (!GetClientRect(window, out Rect client) || !ClientToScreen(window, ref topLeft)) {
            throw new InvalidOperationException("Cannot read the physical client rectangle.");
        }
        return new[] { topLeft.X, topLeft.Y, topLeft.X + client.Right, topLeft.Y + client.Bottom };
    }

    public static void SetTopmost(IntPtr window, bool enabled) {
        if (!SetWindowPos(window, new IntPtr(enabled ? -1 : -2), 0, 0, 0, 0, 0x13)) {
            throw new InvalidOperationException("Cannot change the fixture's z-order.");
        }
    }
}
"@

function Capture-Client([string]$Name, [switch]$Baseline) {
    if ([FieldImeWindows]::GetForegroundWindow() -ne $testWindow) { throw 'Fixture lost the foreground before capture.' }
    $rect = [EditorImeGeometry]::ClientBounds($testWindow)
    if ($Baseline) {
        foreach ($x in ($rect[0] + 4), ($rect[2] - 4)) {
            foreach ($y in ($rect[1] + 4), ($rect[3] - 4)) {
                if (![FieldImeWindows]::OwnedPoint($testWindow, $x, $y)) {
                    throw 'The test client is obscured. No screenshot was taken.'
                }
            }
        }
        if (![FieldImeWindows]::OwnedPoint($testWindow, ($rect[0] + $rect[2]) / 2, ($rect[1] + $rect[3]) / 2)) {
            throw 'The center of the test client is obscured.'
        }
    }
    $bitmap = [Drawing.Bitmap]::new(($rect[2] - $rect[0]), ($rect[3] - $rect[1]))
    try {
        $graphics = [Drawing.Graphics]::FromImage($bitmap)
        try { $graphics.CopyFromScreen($rect[0], $rect[1], 0, 0, $bitmap.Size) }
        finally { $graphics.Dispose() }
        $bitmap.Save("$artifactBase-$Name.png", [Drawing.Imaging.ImageFormat]::Png)
    } finally {
        $bitmap.Dispose()
    }
    $rect
}

function Capture-Caret([string]$Name) {
    Start-Sleep -Milliseconds 170
    $bounds = Capture-Client $Name -Baseline
    for ($frame = 1; $frame -le 2; $frame++) {
        Start-Sleep -Milliseconds 375
        $next = Capture-Client "$Name-blink-$frame" -Baseline
        if (Compare-Object $bounds $next) { throw 'The fixture moved during the caret capture.' }
    }
    $bounds
}
