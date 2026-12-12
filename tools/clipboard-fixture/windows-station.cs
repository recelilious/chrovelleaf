// SPDX-License-Identifier: Apache-2.0
using System;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

internal static class ClipboardStation {
    private const string FixtureText = "Private transfer clipboard";
    private const string UnicodeFixtureText = "A\u6f22\u0661\U0001d7cf\U0001e951\U00011067\U0001f600";
    private const uint CreateOnly = 1;
    private const uint LocalTestLogon = 2;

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

    [StructLayout(LayoutKind.Sequential)]
    private struct SecurityAttributes {
        internal int Size;
        internal IntPtr Descriptor;
        internal int Inherit;
    }

    [DllImport("kernel32")] private static extern IntPtr GetStdHandle(int id);
    [DllImport("kernel32")] private static extern uint GetCurrentThreadId();
    [DllImport("kernel32")] private static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32")] private static extern uint WaitForSingleObject(IntPtr handle, uint timeout);
    [DllImport("kernel32")] private static extern bool TerminateProcess(IntPtr handle, uint code);
    [DllImport("kernel32")] private static extern bool GetExitCodeProcess(IntPtr handle, out uint code);
    [DllImport("kernel32", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool CreateProcess(string executable, StringBuilder arguments, IntPtr processSecurity,
        IntPtr threadSecurity, bool inheritHandles, uint flags, IntPtr env, string directory,
        ref StartupInfo start, out ProcessInfo process);
    [DllImport("advapi32", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool CreateProcessWithLogonW(string user, string domain, string password, uint logon,
        string executable, StringBuilder arguments, uint flags, IntPtr env, string directory,
        ref StartupInfo start, out ProcessInfo process);
    [DllImport("kernel32", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern IntPtr CreateFile(string path, uint access, uint share, ref SecurityAttributes security,
        uint disposition, uint flags, IntPtr template);
    [DllImport("user32", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern IntPtr CreateWindowStation(string name, uint flags, uint access, IntPtr security);
    [DllImport("user32", SetLastError = true)] private static extern bool SetProcessWindowStation(IntPtr station);
    [DllImport("user32")] private static extern IntPtr GetProcessWindowStation();
    [DllImport("user32")] private static extern bool CloseWindowStation(IntPtr station);
    [DllImport("user32")] private static extern IntPtr GetThreadDesktop(uint thread);
    [DllImport("user32", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool GetUserObjectInformation(IntPtr handle, int index, StringBuilder info,
        int size, out int required);
    [DllImport("user32", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern IntPtr CreateDesktop(string name, IntPtr device, IntPtr mode, uint flags, uint access,
        IntPtr security);
    [DllImport("user32", SetLastError = true)] private static extern bool SetThreadDesktop(IntPtr desktop);
    [DllImport("user32")] private static extern bool CloseDesktop(IntPtr desktop);
    [DllImport("user32", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern IntPtr CreateWindowEx(int extendedStyle, string windowClass, string title, int style,
        int x, int y, int width, int height, IntPtr parent, IntPtr menu, IntPtr instance, IntPtr parameter);
    [DllImport("user32")] private static extern bool DestroyWindow(IntPtr window);
    [DllImport("user32", SetLastError = true)] private static extern bool OpenClipboard(IntPtr owner);
    [DllImport("user32", SetLastError = true)] private static extern bool CloseClipboard();
    [DllImport("user32", SetLastError = true)] private static extern bool EmptyClipboard();
    [DllImport("user32")] private static extern IntPtr GetClipboardOwner();
    [DllImport("user32")] private static extern int CountClipboardFormats();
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

    private static void Seed(IntPtr owner, string text) {
        Require(OpenClipboard(owner), "open the private clipboard");
        IntPtr storage = IntPtr.Zero;
        try {
            if (GetClipboardOwner() != IntPtr.Zero || CountClipboardFormats() != 0)
                throw new InvalidOperationException("the noninteractive fixture clipboard already has an owner or data");
            Require(EmptyClipboard(), "prepare the empty private clipboard");
            byte[] utf16 = Encoding.Unicode.GetBytes(text + '\0');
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

    private static void WaitForExit(ProcessInfo process, uint timeout, string role) {
        try {
            if (WaitForSingleObject(process.Process, timeout) != 0) {
                TerminateProcess(process.Process, 99);
                WaitForSingleObject(process.Process, 4000);
                throw new InvalidOperationException(role + " did not exit");
            }
            uint code;
            Require(GetExitCodeProcess(process.Process, out code), "read " + role + " exit status");
            if (code != 0) throw new InvalidOperationException(role + " exited with " + code);
        } finally {
            CloseHandle(process.Thread);
            CloseHandle(process.Process);
        }
    }

    private static string LocalPath(string value) {
        string path = Path.GetFullPath(value);
        if (path.StartsWith("\\\\", StringComparison.Ordinal))
            throw new ArgumentException("the clipboard fixture needs local executable and log paths");
        return path;
    }

    private static void StartStationProcess(string executable, string log, bool unicodePackets) {
        string self = LocalPath(System.Reflection.Assembly.GetExecutingAssembly().Location);
        var start = new StartupInfo { Size = Marshal.SizeOf(typeof(StartupInfo)) };
        ProcessInfo child;
        var arguments = new StringBuilder("\"" + self + "\" --station-child \"" + executable + "\" \"" + log + "\"");
        if (unicodePackets) arguments.Append(" --unicode-packets");
        // Ask LSA for a fresh logon ID while retaining the current local token.
        // The child runs only local tools and uses no network credentials.
        Require(CreateProcessWithLogonW(Environment.UserName, ".", "", LocalTestLogon, self, arguments, 0x08000000,
            IntPtr.Zero, Path.GetDirectoryName(self), ref start, out child), "start an isolated local logon");
        WaitForExit(child, 40000, "clipboard source");
    }

    private static void RunStation(string executable, string log, bool unicodePackets) {
        var security = new SecurityAttributes { Size = Marshal.SizeOf(typeof(SecurityAttributes)), Inherit = 1 };
        IntPtr output = CreateFile(log, 0x40000000, 1, ref security, 1, 0x80, IntPtr.Zero);
        Require(output != new IntPtr(-1), "open a new fixture log");
        using (var stream = new FileStream(new SafeFileHandle(output, true), FileAccess.Write))
        using (var writer = new StreamWriter(stream) { AutoFlush = true }) {
            Console.SetOut(writer);
            Console.SetError(writer);
            try { ServeClipboard(executable, output, unicodePackets); }
            catch (Exception error) { WriteError(error); }
        }
    }

    private static void ServeClipboard(string executable, IntPtr output, bool unicodePackets) {
        IntPtr originalStation = GetProcessWindowStation();
        IntPtr originalDesktop = GetThreadDesktop(GetCurrentThreadId());
        string original = UserObjectName(originalStation);
        IntPtr station = CreateWindowStation(null, CreateOnly, 0x37f, IntPtr.Zero);
        Require(station != IntPtr.Zero, "create a new noninteractive fixture station");
        string isolated = UserObjectName(station);
        if (isolated == original || !isolated.StartsWith("Service-", StringComparison.Ordinal))
            throw new InvalidOperationException("unexpected private station identity");
        Require(SetProcessWindowStation(station), "join the private window station");
        string name = "ClipboardFixture-" + Guid.NewGuid().ToString("N");
        IntPtr desktop = CreateDesktop(name, IntPtr.Zero, IntPtr.Zero, 0, 0x1ff, IntPtr.Zero);
        Require(desktop != IntPtr.Zero, "create the private desktop");
        Require(SetThreadDesktop(desktop), "join the private desktop");
        if (UserObjectName(GetProcessWindowStation()) != isolated)
            throw new InvalidOperationException("private station was not selected");

        IntPtr owner = CreateWindowEx(0, "STATIC", "", 0, 0, 0, 0, 0, new IntPtr(-3),
            IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
        Require(owner != IntPtr.Zero, "create a private clipboard owner window");
        bool seeded = false;
        try {
            Seed(owner, unicodePackets ? UnicodeFixtureText : FixtureText);
            seeded = true;
            Console.WriteLine("windows-clipboard:empty-noninteractive-selection");
            Console.WriteLine("windows-clipboard:source-pid={0}", System.Diagnostics.Process.GetCurrentProcess().Id);
            var start = new StartupInfo {
                Size = Marshal.SizeOf(typeof(StartupInfo)), Desktop = isolated + "\\" + name,
                Flags = 0x100, Input = GetStdHandle(-10), Output = output, Error = output
            };
            ProcessInfo child;
            string mode = unicodePackets ? " --unicode-packet-paste" : " --clipboard-paste-probe --native-clipboard";
            Require(CreateProcess(executable, new StringBuilder("\"" + executable + "\"" + mode),
                IntPtr.Zero, IntPtr.Zero, true, 0, IntPtr.Zero, null, ref start, out child),
                "launch the recipient on the private clipboard station");
            Console.WriteLine("windows-clipboard:recipient-pid={0}", child.ProcessId);
            WaitForExit(child, 25000, "private clipboard recipient");
        } finally {
            try {
                if (seeded) {
                    Require(OpenClipboard(owner), "open the owned fixture clipboard for cleanup");
                    try {
                        if (GetClipboardOwner() != owner)
                            throw new InvalidOperationException("fixture clipboard ownership changed");
                        Require(EmptyClipboard(), "clear the owned fixture clipboard");
                    } finally {
                        CloseClipboard();
                    }
                }
            } finally {
                DestroyWindow(owner);
                SetProcessWindowStation(originalStation);
                SetThreadDesktop(originalDesktop);
                CloseDesktop(desktop);
                CloseWindowStation(station);
            }
        }
    }

    private static void WriteError(Exception error) {
        Console.Error.WriteLine(error.Message);
        var nativeError = error as Win32Exception;
        if (nativeError != null) Console.Error.WriteLine("win32-error={0}", nativeError.NativeErrorCode);
        Environment.ExitCode = 1;
    }

    private static void Main(string[] arguments) {
        try {
            bool unicodePackets = arguments.Length >= 3 && arguments[arguments.Length - 1] == "--unicode-packets";
            int count = arguments.Length - (unicodePackets ? 1 : 0);
            if (count == 3 && arguments[0] == "--station-child") {
                RunStation(LocalPath(arguments[1]), LocalPath(arguments[2]), unicodePackets);
            } else if (count == 2) {
                StartStationProcess(LocalPath(arguments[0]), LocalPath(arguments[1]), unicodePackets);
            } else {
                throw new ArgumentException("pass the fixture executable and a new local log path");
            }
        } catch (Exception error) {
            WriteError(error);
        }
    }
}
