// SPDX-License-Identifier: Apache-2.0
using System;
using System.Runtime.InteropServices;

namespace Chrovelleaf
{
    public static class MenuCaptureWindow
    {
        [StructLayout(LayoutKind.Sequential)]
        public struct Rect { public int Left, Top, Right, Bottom; }

        [DllImport("user32.dll")]
        private static extern bool SystemParametersInfo(uint action, uint value, out Rect rect, uint flags);

        [DllImport("user32.dll")]
        private static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y,
            int width, int height, uint flags);

        [DllImport("user32.dll")]
        public static extern bool GetWindowRect(IntPtr window, out Rect rect);

        [DllImport("user32.dll")]
        private static extern IntPtr GetAncestor(IntPtr window, uint flags);

        [DllImport("user32.dll")]
        private static extern IntPtr WindowFromPoint(LinkPointerInput.Point point);

        public static IntPtr RootAt(LinkPointerInput.Point point) =>
            GetAncestor(WindowFromPoint(point), 2);

        [StructLayout(LayoutKind.Sequential)]
        public struct GuiThreadInfo
        {
            public uint Size;
            public uint Flags;
            public IntPtr Active, Focus, Capture, MenuOwner, MoveSize, Caret;
            public Rect CaretBounds;
        }

        [DllImport("user32.dll")]
        private static extern bool GetGUIThreadInfo(uint thread, ref GuiThreadInfo info);

        public static GuiThreadInfo ReadThread(uint thread)
        {
            GuiThreadInfo info = new GuiThreadInfo { Size = (uint)Marshal.SizeOf<GuiThreadInfo>() };
            if (thread == 0 || !GetGUIThreadInfo(thread, ref info))
                throw new InvalidOperationException("Could not inspect the fixture GUI thread.");
            return info;
        }

        public static bool PlaceNeighbors(IntPtr menu, IntPtr peer)
        {
            const uint WorkArea = 0x0030;
            const uint MoveTopmostWithoutActivation = 0x0001 | 0x0010;
            if (!SystemParametersInfo(WorkArea, 0, out var area, 0) ||
                !GetWindowRect(menu, out var main) || !GetWindowRect(peer, out var neighbor))
                return false;
            const int margin = 24;
            const int gap = 36;
            int width = main.Right - main.Left;
            int required = width + gap + neighbor.Right - neighbor.Left + 2 * margin;
            if (required > area.Right - area.Left || main.Bottom - main.Top + 2 * margin > area.Bottom - area.Top)
                return false;
            int x = area.Left + margin;
            int y = area.Top + margin;
            return SetWindowPos(menu, new IntPtr(-1), x, y, 0, 0, MoveTopmostWithoutActivation)
                && SetWindowPos(peer, new IntPtr(-1), x + width + gap, y, 0, 0, MoveTopmostWithoutActivation);
        }
    }
}
