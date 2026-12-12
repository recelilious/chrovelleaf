// SPDX-License-Identifier: Apache-2.0
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;

namespace Chrovelleaf
{
    public static class LinkPointerInput
    {
        public const uint LeftDown = 0x0002, LeftUp = 0x0004;
        public const uint RightDown = 0x0008, RightUp = 0x0010;
        public const uint MiddleDown = 0x0020, MiddleUp = 0x0040;

        [StructLayout(LayoutKind.Sequential)]
        public struct Point { public int X, Y; }

        [StructLayout(LayoutKind.Sequential)]
        public struct Rect { public int Left, Top, Right, Bottom; }

        [StructLayout(LayoutKind.Sequential)]
        private struct MouseInput { public int X, Y; public uint Data, Flags, Time; public UIntPtr Extra; }

        [StructLayout(LayoutKind.Sequential)]
        private struct KeyboardInput { public ushort Key, Scan; public uint Flags, Time; public UIntPtr Extra; }

        [StructLayout(LayoutKind.Explicit)]
        private struct InputData
        {
            [FieldOffset(0)] public MouseInput Mouse;
            [FieldOffset(0)] public KeyboardInput Keyboard;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct Input { public uint Type; public InputData Data; }

        [DllImport("user32.dll", SetLastError = true)]
        private static extern uint SendInput(uint count, Input[] inputs, int size);

        [DllImport("user32.dll")]
        private static extern int GetSystemMetrics(int index);

        [DllImport("user32.dll")]
        private static extern IntPtr WindowFromPoint(Point point);

        [DllImport("user32.dll")]
        private static extern IntPtr GetAncestor(IntPtr window, uint flags);

        [DllImport("user32.dll")]
        private static extern bool ClientToScreen(IntPtr window, ref Point point);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool SetCursorPos(int x, int y);

        [DllImport("user32.dll")]
        private static extern void mouse_event(uint flags, uint x, uint y, uint data, UIntPtr extra);

        [DllImport("user32.dll")]
        public static extern bool GetClientRect(IntPtr window, out Rect rect);

        [DllImport("user32.dll")]
        public static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);

        [DllImport("user32.dll")]
        public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr mode);

        [DllImport("user32.dll")]
        public static extern short GetAsyncKeyState(int key);

        [DllImport("user32.dll")]
        public static extern bool IsWindow(IntPtr window);

        public static Point CheckedScreenPoint(IntPtr window, int x, int y)
        {
            var point = new Point { X = x, Y = y };
            const uint RootWindow = 2;
            if (!ClientToScreen(window, ref point) || GetAncestor(WindowFromPoint(point), RootWindow) != window)
                throw new InvalidOperationException("The proposed input point does not hit the fixture window.");
            return point;
        }

        public static void QueueMove(Point point, uint release = 0)
        {
            const uint MoveAbsolute = 0x0001 | 0x4000 | 0x8000;
            const int VirtualLeft = 76, VirtualTop = 77, VirtualWidth = 78, VirtualHeight = 79;
            var move = new Input {
                Data = new InputData { Mouse = new MouseInput {
                    X = Normalize(point.X, VirtualLeft, VirtualWidth),
                    Y = Normalize(point.Y, VirtualTop, VirtualHeight),
                    Flags = MoveAbsolute
                } }
            };
            if (release == 0) Queue(move);
            else Queue(move, MouseButton(release));
        }

        public static void QueueButton(uint flags) => Queue(MouseButton(flags));

        public static void QueueKey(ushort key, bool release) => Queue(new Input {
            Type = 1,
            Data = new InputData { Keyboard = new KeyboardInput { Key = key, Flags = release ? 2u : 0u } }
        });

        public static void RepositionAndRelease(Point point)
        {
            if (!SetCursorPos(point.X, point.Y)) throw new Win32Exception(Marshal.GetLastWin32Error());
            mouse_event(LeftUp, 0, 0, 0, UIntPtr.Zero);
        }

        private static Input MouseButton(uint flags) =>
            new Input { Data = new InputData { Mouse = new MouseInput { Flags = flags } } };

        private static int Normalize(int coordinate, int startMetric, int extentMetric)
        {
            int offset = coordinate - GetSystemMetrics(startMetric);
            int extent = GetSystemMetrics(extentMetric);
            if (offset < 0 || offset >= extent)
                throw new InvalidOperationException("The intended point lies outside the virtual desktop.");
            return (int)(((long)offset * 65536 + 32768) / extent);
        }

        private static void Queue(params Input[] inputs)
        {
            uint queued = SendInput((uint)inputs.Length, inputs, Marshal.SizeOf<Input>());
            if (queued != inputs.Length)
                throw new InvalidOperationException(
                    $"Windows queued {queued} of {inputs.Length} input events (error {Marshal.GetLastWin32Error()}).");
        }
    }
}
