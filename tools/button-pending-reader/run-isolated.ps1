[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$NvdaExe,
    [string]$NativeExe,
    [Parameter(Mandatory)][string]$SessionDir,
    [ValidateSet('both','browser','native')][string]$Mode = 'both',
    [switch]$ObserveUia,
    [switch]$DeepMenu,
    [switch]$ActionBar,
    [switch]$ActionBarProviderOnly,
    [switch]$MenuBrowseMode,
    [switch]$MenuRetainedUia,
    [switch]$FormValidation,
    [switch]$FormEvents,
    [switch]$TabPanel,
    [ValidateSet('stock','extended')][string]$FormMode = 'stock',
    [string]$UiaProbe,
    [string]$ReferenceDependencies
)
$ErrorActionPreference = 'Stop'
Add-Type @"
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
public static class CleanReaderDesktop {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct Startup {
        public int size;
        public string reserved, desktop, title;
        public int x, y, width, height, cols, rows, fill, flags;
        public ushort show, reservedSize;
        public IntPtr reserved2, stdIn, stdOut, stdErr;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct ProcessInfo { public IntPtr process, thread; public int id, tid; }
    [DllImport("user32.dll", SetLastError = true)]
    static extern IntPtr OpenInputDesktop(int flags, bool inherit, int access);
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr CreateDesktop(string name, string device, IntPtr mode, int flags, int access, IntPtr attributes);
    [DllImport("user32.dll", SetLastError = true)] static extern bool SwitchDesktop(IntPtr desktop);
    [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr desktop);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr window);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool CreateProcess(string application, StringBuilder command, IntPtr pa, IntPtr ta,
        bool handles, uint flags, IntPtr environment, string cwd, ref Startup startup, out ProcessInfo info);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);
    [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr handle, out int exitCode);
    [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr handle, int exitCode);

    static void Require(bool ok) { if (!ok) throw new Win32Exception(Marshal.GetLastWin32Error()); }
    public static int Run(string executable, string command, string cwd) {
        const int desktopSwitch = 0x100;
        IntPtr original = OpenInputDesktop(0, false, desktopSwitch);
        Require(original != IntPtr.Zero);
        IntPtr foreground = GetForegroundWindow();
        var name = "ChrovelleafReader" + Guid.NewGuid().ToString("N");
        IntPtr alternate = IntPtr.Zero;
        ProcessInfo child = new ProcessInfo();
        bool switched = false;
        try {
            alternate = CreateDesktop(name, null, IntPtr.Zero, 0, 0x1ff, IntPtr.Zero);
            Require(alternate != IntPtr.Zero);
            Require(SwitchDesktop(alternate));
            switched = true;
            var startup = new Startup { size = Marshal.SizeOf<Startup>(), desktop = "WinSta0\\" + name };
            Require(CreateProcess(executable, new StringBuilder(command), IntPtr.Zero, IntPtr.Zero,
                false, 0x08000000, IntPtr.Zero, cwd, ref startup, out child));
            if (WaitForSingleObject(child.process, 95000) != 0) {
                TerminateProcess(child.process, 124);
                return 124;
            }
            int code;
            Require(GetExitCodeProcess(child.process, out code));
            return code;
        } finally {
            try {
                if (switched) Require(SwitchDesktop(original));
                if (foreground != IntPtr.Zero && IsWindow(foreground)) {
                    for (int i = 0; i < 20 && GetForegroundWindow() != foreground; ++i) {
                        SetForegroundWindow(foreground);
                        Thread.Sleep(50);
                    }
                    if (GetForegroundWindow() != foreground)
                        throw new InvalidOperationException("Could not restore the original foreground window.");
                }
            } finally {
                if (child.thread != IntPtr.Zero) CloseHandle(child.thread);
                if (child.process != IntPtr.Zero) CloseHandle(child.process);
                if (alternate != IntPtr.Zero) CloseDesktop(alternate);
                CloseDesktop(original);
            }
        }
    }
}
"@
$checkout = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$executable = (Get-Process -Id $PID).Path
$script = Join-Path $PSScriptRoot 'run.ps1'
$nvda = (Resolve-Path -LiteralPath $NvdaExe).Path
$session = [IO.Path]::GetFullPath($SessionDir)
$command = '"{0}" -NoProfile -File "{1}" -NvdaExe "{2}" -SessionDir "{3}" -Mode {4}' -f $executable, $script, $nvda, $session, $Mode
if ($Mode -ne 'browser') {
    $native = (Resolve-Path -LiteralPath $NativeExe).Path
    $command += ' -NativeExe "{0}"' -f $native
}
if ($ObserveUia) { $command += ' -ObserveUia' }
if ($FormValidation) {
    if ($Mode -eq 'both' -or $ObserveUia) { throw 'Select one Form fixture per reader session.' }
    $probe = (Resolve-Path -LiteralPath $UiaProbe).Path
    $command += ' -FormValidation -FormMode {0} -UiaProbe "{1}"' -f $FormMode, $probe
    if ($FormEvents) { $command += ' -FormEvents' }
    if ($Mode -eq 'browser') {
        $dependencies = (Resolve-Path -LiteralPath $ReferenceDependencies).Path
        $command += ' -ReferenceDependencies "{0}"' -f $dependencies
    }
}
if ($ActionBarProviderOnly -and (!$ActionBar -or $Mode -ne 'native')) {
    throw 'Provider-only mode requires a native ActionBar fixture.'
}
if ($ActionBar) {
    if ($Mode -eq 'both' -or $ObserveUia -or $FormValidation -or $DeepMenu -or $TabPanel) {
        throw 'Select one ActionBar fixture per reader session.'
    }
    $command += ' -ActionBar'
    if ($ActionBarProviderOnly) { $command += ' -ActionBarProviderOnly' }
    if ($Mode -eq 'browser') {
        $dependencies = (Resolve-Path -LiteralPath $ReferenceDependencies).Path
        $command += ' -ReferenceDependencies "{0}"' -f $dependencies
    }
}
if ($DeepMenu) {
    if ($Mode -eq 'both' -or $ObserveUia -or $FormValidation) { throw 'Select one deep Menu fixture per reader session.' }
    $command += ' -DeepMenu'
    if ($MenuBrowseMode) { $command += ' -MenuBrowseMode' }
    if ($MenuRetainedUia) {
        if ($Mode -ne 'native') { throw 'Retained UIA invokes require a native Menu fixture.' }
        $command += ' -MenuRetainedUia'
    }
    if ($Mode -eq 'browser') {
        $dependencies = (Resolve-Path -LiteralPath $ReferenceDependencies).Path
        $command += ' -ReferenceDependencies "{0}"' -f $dependencies
    }
}
if ($TabPanel) {
    if ($Mode -eq 'both' -or $ObserveUia -or $FormValidation -or $DeepMenu -or $ActionBar) {
        throw 'Select one TabPanel fixture per reader session.'
    }
    $command += ' -TabPanel'
}
$code = [CleanReaderDesktop]::Run($executable, $command, $checkout)
Write-Output 'Restored the original desktop and any original foreground window that is still open.'
if ($code) { throw "The fixture runner exited with code $code. Review the private session directory." }
