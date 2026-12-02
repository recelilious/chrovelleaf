using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Text;
using System.Windows.Forms;
using IDataObject = System.Runtime.InteropServices.ComTypes.IDataObject;

[StructLayout(LayoutKind.Sequential)]
public struct DropPoint { public int X, Y; }

[ComVisible(true), Guid("00000122-0000-0000-C000-000000000046")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface INativeDropTarget {
    [PreserveSig] int DragEnter(IDataObject data, uint keys, DropPoint point, ref uint effect);
    [PreserveSig] int DragOver(uint keys, DropPoint point, ref uint effect);
    [PreserveSig] int DragLeave();
    [PreserveSig] int Drop(IDataObject data, uint keys, DropPoint point, ref uint effect);
}

[ComImport, Guid("4657278B-411B-11D2-839A-00C04FD918D0")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IShellDropTargetHelper {
    [PreserveSig] int DragEnter(IntPtr window, IDataObject data, ref DropPoint point, uint effect);
    [PreserveSig] int DragLeave();
    [PreserveSig] int DragOver(ref DropPoint point, uint effect);
    [PreserveSig] int Drop(IDataObject data, ref DropPoint point, uint effect);
}

[ComVisible(true), ClassInterface(ClassInterfaceType.None)]
public sealed class NativeDragTarget : INativeDropTarget {
    [DllImport("ole32.dll")]
    private static extern int RegisterDragDrop(IntPtr window, INativeDropTarget target);
    [DllImport("ole32.dll")]
    private static extern int RevokeDragDrop(IntPtr window);
    [DllImport("ole32.dll")]
    private static extern void ReleaseStgMedium(ref STGMEDIUM medium);
    [DllImport("kernel32.dll")]
    private static extern IntPtr GlobalLock(IntPtr memory);
    [DllImport("kernel32.dll")]
    private static extern bool GlobalUnlock(IntPtr memory);
    [DllImport("kernel32.dll")]
    private static extern UIntPtr GlobalSize(IntPtr memory);
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    private static extern uint DragQueryFile(IntPtr drop, uint index, StringBuilder path, uint size);
    [DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr window, int command);

    private const short UnicodeText = 13, FileDrop = 15;
    private const uint Copy = 1, Link = 4, ShiftControl = 12;
    private readonly Form window;
    private readonly IShellDropTargetHelper image;
    private bool compatible;
    private uint offered;
    private uint current;

    private NativeDragTarget(Form window) {
        this.window = window;
        var helperClass = Type.GetTypeFromCLSID(new Guid("4657278A-411B-11D2-839A-00C04FD918D0"));
        image = (IShellDropTargetHelper)Activator.CreateInstance(helperClass);
    }

    public static void Run() {
        using (var form = new Form())
        using (var show = new Timer()) {
            form.Text = "Chrovelleaf Native Drop Target";
            form.ClientSize = new Size(480, 180);
            form.StartPosition = FormStartPosition.Manual;
            form.Location = new Point(120, 240);
            form.TopMost = true;
            form.BackColor = Color.FromArgb(32, 56, 71);
            form.Paint += delegate(object sender, PaintEventArgs args) {
                int boundary = form.ClientSize.Width * 3 / 4;
                args.Graphics.FillRectangle(Brushes.Firebrick, boundary, 0, form.ClientSize.Width - boundary, form.ClientSize.Height);
                args.Graphics.DrawString("Drop text and paths here", form.Font, Brushes.White, 16, 16);
                args.Graphics.DrawString("Reject", form.Font, Brushes.White, boundary + 16, 16);
                if (form.Tag != null)
                    args.Graphics.DrawString((string)form.Tag, form.Font, Brushes.White, 16, 45);
            };
            Application.OleRequired();
            var target = new NativeDragTarget(form);
            IntPtr handle = form.Handle;
            Marshal.ThrowExceptionForHR(RegisterDragDrop(handle, target));
            show.Interval = 200;
            show.Tick += delegate {
                show.Stop();
                ShowWindow(handle, 4);
                Console.WriteLine("native-target-ready");
            };
            show.Start();
            try { Application.Run(form); }
            finally { RevokeDragDrop(handle); }
        }
    }

    private static FORMATETC Format(short type) {
        return new FORMATETC { cfFormat = type, dwAspect = DVASPECT.DVASPECT_CONTENT,
            lindex = -1, tymed = TYMED.TYMED_HGLOBAL };
    }

    private static bool Supports(IDataObject data, short type) {
        var format = Format(type);
        return data.QueryGetData(ref format) == 0;
    }

    private uint Choose(uint keys, DropPoint point) {
        if (!compatible || window.PointToClient(new Point(point.X, point.Y)).X >= window.ClientSize.Width * 3 / 4)
            return 0;
        return (keys & ShiftControl) == ShiftControl ? (offered & Link) : (offered & Copy);
    }

    private void Report(uint next) {
        if (current == next) return;
        current = next;
        Console.WriteLine("native-target-effect:" + next);
    }

    public int DragEnter(IDataObject data, uint keys, DropPoint point, ref uint effect) {
        compatible = Supports(data, UnicodeText) && Supports(data, FileDrop);
        offered = effect;
        current = uint.MaxValue;
        effect = Choose(keys, point);
        Marshal.ThrowExceptionForHR(image.DragEnter(window.Handle, data, ref point, effect));
        Report(effect);
        return 0;
    }

    public int DragOver(uint keys, DropPoint point, ref uint effect) {
        effect = Choose(keys, point);
        image.DragOver(ref point, effect);
        Report(effect);
        return 0;
    }

    public int DragLeave() {
        image.DragLeave();
        Console.WriteLine("native-target-leave");
        return 0;
    }

    public int Drop(IDataObject data, uint keys, DropPoint point, ref uint effect) {
        effect = Choose(keys, point);
        image.Drop(data, ref point, effect);
        if (effect == 0) return 0;
        try {
            string text = ReadText(data);
            string[] paths = ReadPaths(data);
            Console.WriteLine("native-target-drop:" + effect + ":" + text + ":" + string.Join("|", paths));
            window.Tag = "Received Unicode text and " + paths.Length + " paths";
            window.Invalidate();
        } catch (Exception error) {
            Console.WriteLine("native-target-error:" + error.Message);
            effect = 0;
        }
        return 0;
    }

    private static string ReadText(IDataObject data) {
        var format = Format(UnicodeText);
        STGMEDIUM medium;
        data.GetData(ref format, out medium);
        try {
            IntPtr locked = GlobalLock(medium.unionmember);
            if (locked == IntPtr.Zero) throw new InvalidOperationException("Could not lock drop text");
            try {
                int bytes = checked((int)GlobalSize(medium.unionmember).ToUInt64());
                for (int offset = 0; offset + 1 < bytes; offset += 2)
                    if (Marshal.ReadInt16(locked, offset) == 0)
                        return Marshal.PtrToStringUni(locked, offset / 2);
                throw new InvalidOperationException("Drop text has no terminator");
            }
            finally { GlobalUnlock(medium.unionmember); }
        } finally { ReleaseStgMedium(ref medium); }
    }

    private static string[] ReadPaths(IDataObject data) {
        var format = Format(FileDrop);
        STGMEDIUM medium;
        data.GetData(ref format, out medium);
        try {
            uint count = DragQueryFile(medium.unionmember, uint.MaxValue, null, 0);
            var paths = new string[count];
            for (uint index = 0; index < count; index++) {
                uint length = DragQueryFile(medium.unionmember, index, null, 0) + 1;
                var path = new StringBuilder((int)length);
                DragQueryFile(medium.unionmember, index, path, length);
                paths[index] = path.ToString();
            }
            return paths;
        } finally { ReleaseStgMedium(ref medium); }
    }
}
