// SPDX-License-Identifier: Apache-2.0
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;

public static class PacketInput
{
    [StructLayout(LayoutKind.Explicit, Size = 40)]
    private struct Input
    {
        [FieldOffset(0)] public uint Type;
        [FieldOffset(8)] public ushort Key;
        [FieldOffset(10)] public ushort Scan;
        [FieldOffset(12)] public uint Flags;
    }

    [DllImport("user32.dll", SetLastError = true)] private static extern uint SendInput(uint count, Input[] inputs, int size);
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
    [DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber();

    public static uint Owner(IntPtr window)
    {
        uint pid;
        return GetWindowThreadProcessId(window, out pid) == 0 ? 0 : pid;
    }

    private static void Send(IntPtr window, uint owner, Input[] inputs)
    {
        uint pid;
        if (IntPtr.Size != 8 || window == IntPtr.Zero || GetForegroundWindow() != window ||
            GetWindowThreadProcessId(window, out pid) == 0 || pid != owner)
            throw new InvalidOperationException("The owned x64 fixture is no longer foreground.");
        if (SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(Input))) != inputs.Length)
            throw new Win32Exception(Marshal.GetLastWin32Error(), "Send input to the owned fixture");
    }

    public static void Key(IntPtr window, uint owner, ushort key)
    {
        Send(window, owner, new [] { new Input { Type = 1, Key = key }, new Input { Type = 1, Key = key, Flags = 2 } });
    }

    public static void KeyEdge(IntPtr window, uint owner, ushort key, bool down)
    {
        Send(window, owner, new [] { new Input { Type = 1, Key = key, Flags = down ? 0u : 2u } });
    }

    public static void ShiftKey(IntPtr window, uint owner, ushort key)
    {
        Send(window, owner, new [] {
            new Input { Type = 1, Key = 0x10 }, new Input { Type = 1, Key = key },
            new Input { Type = 1, Key = key, Flags = 2 }, new Input { Type = 1, Key = 0x10, Flags = 2 }
        });
    }

    public static void Text(IntPtr window, uint owner, string text)
    {
        var units = new int[text.Length];
        for (int i = 0; i < units.Length; ++i) units[i] = text[i];
        Units(window, owner, units);
    }

    public static void Units(IntPtr window, uint owner, int[] units)
    {
        var inputs = new Input[2 * units.Length];
        for (int i = 0; i < units.Length; ++i)
        {
            ushort unit = checked((ushort)units[i]);
            inputs[i * 2] = new Input { Type = 1, Scan = unit, Flags = 4 };
            inputs[i * 2 + 1] = new Input { Type = 1, Scan = unit, Flags = 6 };
        }
        Send(window, owner, inputs);
    }
}
