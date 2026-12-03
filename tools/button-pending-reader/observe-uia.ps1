[CmdletBinding()]
param(
    [Parameter(Mandatory)][long]$Window,
    [Parameter(Mandatory)][string]$SessionDir
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$eventType = [System.Windows.Automation.AutomationEvent]
$liveChanged = $eventType::LookupById(20024)
if (!$liveChanged) {
    $register = $eventType.GetMethod('Register', [Reflection.BindingFlags]'Static, NonPublic')
    $nativeId = [Enum]::ToObject($register.GetParameters()[0].ParameterType, 20024)
    $liveChanged = $register.Invoke($null, @($nativeId, 'LiveRegionChanged'))
}

Add-Type -ReferencedAssemblies @(
    [System.Windows.Automation.AutomationElement].Assembly.Location,
    $eventType.Assembly.Location,
    'System.Runtime', 'System.IO.FileSystem', 'System.IO', 'System.Threading'
) -TypeDefinition @'
using System;
using System.IO;
using System.Windows.Automation;

public sealed class ButtonLiveEvents : IDisposable {
    readonly AutomationElement root;
    readonly AutomationEvent liveChanged;
    readonly AutomationEventHandler handler;
    readonly string output;
    readonly object gate = new object();

    public ButtonLiveEvents(AutomationElement root, AutomationEvent liveChanged, string output) {
        this.root = root;
        this.liveChanged = liveChanged;
        this.output = output;
        handler = Record;
        Automation.AddAutomationEventHandler(liveChanged, root, TreeScope.Subtree, handler);
    }

    void Record(object sender, AutomationEventArgs signal) {
        if (!(sender is AutomationElement element)) return;
        var timestamp = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        try {
            if (element.Current.ControlType != ControlType.Button) return;
            var name = element.Current.Name;
            lock (gate) File.AppendAllText(output, timestamp + ",ControlType.Button," + name + Environment.NewLine);
        } catch (ElementNotAvailableException) {}
    }

    public void Dispose() {
        Automation.RemoveAutomationEventHandler(liveChanged, root, handler);
    }
}
'@

$root = [System.Windows.Automation.AutomationElement]::FromHandle([IntPtr]$Window)
$listener = [ButtonLiveEvents]::new($root, $liveChanged, (Join-Path $SessionDir 'native-uia.csv'))
try {
    [IO.File]::WriteAllText((Join-Path $SessionDir 'native-uia-ready'), '')
    $stop = Join-Path $SessionDir 'native-uia-stop'
    $deadline = [DateTime]::UtcNow.AddSeconds(35)
    while (!(Test-Path -LiteralPath $stop) -and [DateTime]::UtcNow -lt $deadline) {
        Start-Sleep -Milliseconds 100
    }
} finally {
    $listener.Dispose()
}
