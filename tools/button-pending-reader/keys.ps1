# SPDX-License-Identifier: Apache-2.0
Add-Type @'
using System;
using System.Runtime.InteropServices;

public static class ReaderKeys {
    [DllImport("user32.dll")]
    private static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);

    public static void Press(byte key, bool extended) {
        uint flags = extended ? 1u : 0u;
        keybd_event(key, 0, flags, UIntPtr.Zero);
        keybd_event(key, 0, flags | 2u, UIntPtr.Zero);
    }

    public static void ToggleReaderMode() {
        const byte insert = 0x2d, space = 0x20;
        const uint extended = 1, release = 2;
        keybd_event(insert, 0, extended, UIntPtr.Zero);
        keybd_event(space, 0, 0, UIntPtr.Zero);
        keybd_event(space, 0, release, UIntPtr.Zero);
        keybd_event(insert, 0, extended | release, UIntPtr.Zero);
    }
}
'@
