// SPDX-License-Identifier: Apache-2.0
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;

internal static class ClipboardStation {
    private const string FixtureText = "Private transfer clipboard";
    private const uint CreateOnly = 1;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct StartupInfo {
        internal int Size;
        internal string Reserved, Desktop, Title;
        internal int X, Y, Width, Height, XCount, YCount, Fill, Flags;
        internal short Show, ReservedLength;
        internal IntPtr ReservedData, Input, Output, Error;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct ProcessInfo {
        internal IntPtr Process, Thread;
        internal int ProcessId, ThreadId;
    }

    [DllImport("kernel32")] private static extern void SetLastError(uint code);
    [DllImport("kernel32")] private static extern IntPtr GetStdHandle(int id);
    [DllImport("kernel32")] private static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32")] private static extern uint WaitForSingleObject(IntPtr handle, uint timeout);
    [DllImport("kernel32")] private static extern bool TerminateProcess(IntPtr handle, uint code);
    [DllImport("kernel32")] private static extern bool GetExitCodeProcess(IntPtr handle, out uint code);
    [DllImport("kernel32", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool CreateProcess(string executable, StringBuilder arguments, IntPtr processSecurity,
        IntPtr threadSecurity, bool inheritHandles, uint flags, IntPtr env, string directory,
        ref StartupInfo start, out ProcessInfo process);
    [DllImport("user32", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern IntPtr CreateWindowStation(string name, uint flags, uint access, IntPtr security);
    [DllImport("user32", SetLastError = true)] private static extern bool SetProcessWindowStation(IntPtr station);
    [DllImport("user32")] private static extern IntPtr GetProcessWindowStation();
    [DllImport("user32", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool GetUserObjectInformation(IntPtr handle, int index, StringBuilder info,
        int size, out int required);
    [DllImport("user32", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern IntPtr CreateDesktop(string name, IntPtr device, IntPtr mode, uint flags, uint access,
        IntPtr security);
    [DllImport("user32", SetLastError = true)] private static extern bool SetThreadDesktop(IntPtr desktop);
    [DllImport("user32", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern IntPtr CreateWindowEx(int extendedStyle, string windowClass, string title, int style,
        int x, int y, int width, int height, IntPtr parent, IntPtr menu, IntPtr instance, IntPtr parameter);
    [DllImport("user32")] private static extern bool DestroyWindow(IntPtr window);
    [DllImport("user32", SetLastError = true)] private static extern bool OpenClipboard(IntPtr owner);
    [DllImport("user32", SetLastError = true)] private static extern bool CloseClipboard();
    [DllImport("user32", SetLastError = true)] private static extern bool EmptyClipboard();
    [DllImport("user32", SetLastError = true)] private static extern IntPtr SetClipboardData(uint format, IntPtr memory);
    [DllImport("kernel32", SetLastError = true)] private static extern IntPtr GlobalAlloc(uint flags, UIntPtr bytes);
    [DllImport("kernel32", SetLastError = true)] private static extern IntPtr GlobalLock(IntPtr memory);
    [DllImport("kernel32")] private static extern bool GlobalUnlock(IntPtr memory);
    [DllImport("kernel32")] private static extern IntPtr GlobalFree(IntPtr memory);

    private static void Require(bool condition, string step) {
        if (!condition) throw new Win32Exception(Marshal.GetLastWin32Error(), step);
    }

    private static string UserObjectName(IntPtr objectHandle) {
        var name = new StringBuilder(256);
        int required;
        Require(GetUserObjectInformation(objectHandle, 2, name, name.Capacity * 2, out required),
            "get station name");
        return name.ToString();
    }

    private static void Seed(IntPtr owner) {
        Require(OpenClipboard(owner), "open the private clipboard");
        IntPtr storage = IntPtr.Zero;
        try {
            Require(EmptyClipboard(), "clear the new private clipboard");
            byte[] utf16 = Encoding.Unicode.GetBytes(FixtureText + '\0');
            storage = GlobalAlloc(0x42, (UIntPtr)utf16.Length);
            Require(storage != IntPtr.Zero, "allocate fixture clipboard bytes");
            IntPtr pointer = GlobalLock(storage);
            Require(pointer != IntPtr.Zero, "lock fixture clipboard bytes");
            Marshal.Copy(utf16, 0, pointer, utf16.Length);
            GlobalUnlock(storage);
            Require(SetClipboardData(13, storage) != IntPtr.Zero, "write the private Unicode clipboard");
            storage = IntPtr.Zero;
        } finally {
            if (storage != IntPtr.Zero) GlobalFree(storage);
            CloseClipboard();
        }
    }

    private static void Main(string[] arguments) {
        try {
            if (arguments.Length != 1) throw new ArgumentException("pass the fixture executable");
            string original = UserObjectName(GetProcessWindowStation());
            SetLastError(0);
            IntPtr station = CreateWindowStation(null, CreateOnly, 0x37f, IntPtr.Zero);
            int creationError = Marshal.GetLastWin32Error();
            if (station == IntPtr.Zero || creationError == 183)
                throw new Win32Exception(creationError, "create a fresh noninteractive clipboard station");
            string isolated = UserObjectName(station);
            if (isolated == original || !isolated.StartsWith("Service-", StringComparison.Ordinal))
                throw new InvalidOperationException("unexpected private station identity");
            Require(SetProcessWindowStation(station), "join the private window station");
            const string name = "ClipboardFixture";
            IntPtr desktop = CreateDesktop(name, IntPtr.Zero, IntPtr.Zero, 0, 0x1ff, IntPtr.Zero);
            Require(desktop != IntPtr.Zero, "create the private desktop");
            Require(SetThreadDesktop(desktop), "join the private desktop");
            if (UserObjectName(GetProcessWindowStation()) != isolated)
                throw new InvalidOperationException("private station was not selected");

            IntPtr owner = CreateWindowEx(0, "STATIC", "", 0, 0, 0, 0, 0, new IntPtr(-3),
                IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
            Require(owner != IntPtr.Zero, "create a private clipboard owner window");
            try {
                Seed(owner);
                Console.WriteLine("windows-clipboard:fresh-noninteractive-station");
                Console.WriteLine("windows-clipboard:source-pid={0}", System.Diagnostics.Process.GetCurrentProcess().Id);
                var start = new StartupInfo {
                    Size = Marshal.SizeOf(typeof(StartupInfo)), Desktop = isolated + "\\" + name,
                    Flags = 0x100, Input = GetStdHandle(-10), Output = GetStdHandle(-11), Error = GetStdHandle(-12)
                };
                ProcessInfo child;
                string binary = System.IO.Path.GetFullPath(arguments[0]);
                Require(CreateProcess(binary, new StringBuilder("\"" + binary + "\" --clipboard-paste-probe --native-clipboard"),
                    IntPtr.Zero, IntPtr.Zero, true, 0, IntPtr.Zero, null, ref start, out child),
                    "launch the recipient on the private clipboard station");
                Console.WriteLine("windows-clipboard:recipient-pid={0}", child.ProcessId);
                try {
                    if (WaitForSingleObject(child.Process, 25000) != 0) {
                        TerminateProcess(child.Process, 99);
                        WaitForSingleObject(child.Process, 4000);
                        throw new InvalidOperationException("private clipboard recipient did not exit");
                    }
                    uint code;
                    Require(GetExitCodeProcess(child.Process, out code), "read recipient exit status");
                    if (code != 0) throw new InvalidOperationException("private clipboard recipient exited with " + code);
                } finally {
                    CloseHandle(child.Thread);
                    CloseHandle(child.Process);
                }
            } finally {
                DestroyWindow(owner);
            }
        } catch (Exception error) {
            Console.Error.WriteLine(error.Message);
            Environment.ExitCode = 1;
        }
    }
}
