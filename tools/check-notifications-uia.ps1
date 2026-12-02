[CmdletBinding()]
param([Parameter(Mandatory)][string]$Executable)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
# Read the newer native property through UIAutomationCore. The managed schema omits LiveSetting.
$automation = [System.Windows.Automation.AutomationElement]
$handleField = $automation.GetField('_hnode', [Reflection.BindingFlags]'Instance, NonPublic')
$native = $automation.Assembly.GetType('MS.Internal.Automation.UiaCoreApi')
$getProperty = $native.GetMethod('UiaGetPropertyValue', [Reflection.BindingFlags]'Static, Public, NonPublic')
$env:SLINT_BACKEND = 'winit-software'

function Read-NotificationTree([string]$Mode) {
    $fixture = Start-Process -FilePath $Executable -WindowStyle Hidden -PassThru -ArgumentList @('--accessibility', $Mode)
    $deadline = [DateTime]::UtcNow.AddSeconds(10)
    try {
        do {
            $fixture.Refresh()
            if ($fixture.HasExited) { throw "Notification fixture exited with code $($fixture.ExitCode)." }
            if ($fixture.MainWindowHandle -ne 0) {
                $root = [System.Windows.Automation.AutomationElement]::FromHandle($fixture.MainWindowHandle)
                $tree = @($root.FindAll(
                    [System.Windows.Automation.TreeScope]::Descendants,
                    [System.Windows.Automation.Condition]::TrueCondition
                ) | ForEach-Object {
                    $params = [object[]]@($handleField.GetValue($_), 30135, $null)
                    [void]$getProperty.Invoke($null, $params)
                    $live = if ($params[2] -is [int]) { $params[2] } else { 0 }
                    [PSCustomObject]@{
                        name = $_.Current.Name
                        role = $_.Current.ControlType.ProgrammaticName
                        live = [int]$live
                    }
                })
                if ($tree.name -ccontains 'Undo') { return $tree }
            }
            Start-Sleep -Milliseconds 100
        } while ([DateTime]::UtcNow -lt $deadline)
        throw 'Notification actions did not appear in the Windows UI Automation tree.'
    } finally {
        if (!$fixture.HasExited) { $fixture.Kill(); $fixture.WaitForExit() }
        $fixture.Dispose()
    }
}

$result = @{}
foreach ($mode in 'assertive', 'polite') {
    $tree = @(Read-NotificationTree $mode)
    $expected = if ($mode -eq 'assertive') { 2 } else { 1 }
    $message = @($tree | Where-Object { $_.name -ceq 'Document archived' })
    $announcement = @($message | Where-Object { $_.role -ceq 'ControlType.Text' })
    if ($announcement.Count -ne 1 -or $announcement[0].live -ne $expected) {
        throw "Unexpected toast liveness in $mode mode: $($announcement | ConvertTo-Json -Compress)."
    }
    if (!($message.role -ccontains 'ControlType.Group')) { throw 'Missing named toast group.' }
    $alert = @($tree | Where-Object { $_.name -ceq 'Changes saved. Your document is ready.' })
    if (!$alert.Count -or @($alert | Where-Object { $_.role -cne 'ControlType.Group' -or $_.live -ne 2 }).Count) {
        throw 'Missing assertive InlineAlert group.'
    }
    foreach ($name in 'Undo', 'Close') {
        $controls = @($tree | Where-Object { $_.name -ceq $name -and $_.role -ceq 'ControlType.Button' })
        if ($controls.Count -ne 1) { throw "Expected one named button for '$name'." }
    }
    $result[$mode] = @($message) + @($alert | Select-Object -First 1) +
        @($tree | Where-Object { $_.name -in '1 notification', 'Undo', 'Close' })
}
# The managed UIA schema predates LiveRegionChanged. Register the native event ID.
$eventType = [System.Windows.Automation.AutomationEvent]
$liveChanged = $eventType::LookupById(20024)
if (!$liveChanged) {
    $register = $eventType.GetMethod('Register', [Reflection.BindingFlags]'Static, NonPublic')
    $nativeId = [Enum]::ToObject($register.GetParameters()[0].ParameterType, 20024)
    $liveChanged = $register.Invoke($null, @($nativeId, 'LiveRegionChanged'))
}

Add-Type -ReferencedAssemblies @(
    [System.Windows.Automation.AutomationElement].Assembly.Location,
    [System.Windows.Automation.AutomationEvent].Assembly.Location,
    'System.Runtime',
    'System.Threading'
) -TypeDefinition @"
using System;
using System.Windows.Automation;

public sealed class ToastLiveEvents : IDisposable {
    readonly AutomationElement root;
    readonly AutomationEvent liveChanged;
    readonly AutomationEventHandler handler;
    readonly object gate = new object();
    string first = "";
    string second = "";
    int count;

    public ToastLiveEvents(AutomationElement root, AutomationEvent liveChanged) {
        this.root = root;
        this.liveChanged = liveChanged;
        handler = Record;
        Automation.AddAutomationEventHandler(liveChanged, root, TreeScope.Subtree, handler);
    }

    void Record(object sender, AutomationEventArgs signal) {
        if (!(sender is AutomationElement element)) return;
        try {
            if (element.Current.ControlType != ControlType.Text || element.Current.Name != "Document archived") return;
            var runtimeId = string.Join(",", element.GetRuntimeId());
            lock (gate) {
                if (count == 0) first = runtimeId;
                if (count == 1) second = runtimeId;
                ++count;
            }
        } catch (ElementNotAvailableException) {}
    }

    public int Count { get { lock (gate) return count; } }
    public string First { get { lock (gate) return first; } }
    public string Second { get { lock (gate) return second; } }

    public void Dispose() {
        Automation.RemoveAutomationEventHandler(liveChanged, root, handler);
    }
}
"@

function Read-RepeatedAnnouncements {
    $fixture = Start-Process -FilePath $Executable -WindowStyle Hidden -PassThru
    $listener = $null
    try {
        $condition = [System.Windows.Automation.PropertyCondition]::new(
            $automation::NameProperty, 'Post actionable')
        $deadline = [DateTime]::UtcNow.AddSeconds(10)
        $button = $null
        do {
            $fixture.Refresh()
            if ($fixture.HasExited) { throw "Notification fixture exited with code $($fixture.ExitCode)." }
            if ($fixture.MainWindowHandle -ne 0) {
                $root = $automation::FromHandle($fixture.MainWindowHandle)
                $button = $root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $condition)
            }
            if (!$button) { Start-Sleep -Milliseconds 100 }
        } until ($button -or [DateTime]::UtcNow -ge $deadline)
        if (!$button) { throw 'Missing the Post actionable button.' }

        $invoke = $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
        $listener = [ToastLiveEvents]::new($root, $liveChanged)
        foreach ($expected in 1, 2) {
            $invoke.Invoke()
            $deadline = [DateTime]::UtcNow.AddSeconds(6)
            while ($listener.Count -lt $expected -and [DateTime]::UtcNow -lt $deadline) {
                Start-Sleep -Milliseconds 50
            }
            if ($listener.Count -ne $expected) { throw "Expected $expected toast live-region events, got $($listener.Count)." }
        }
        if ($listener.First -eq $listener.Second) { throw 'Equal message text reused its live node.' }
        @{ count = $listener.Count; distinctRuntimeIds = $true; message = 'Document archived' }
    } finally {
        if ($listener) { $listener.Dispose() }
        if (!$fixture.HasExited) { $fixture.Kill(); $fixture.WaitForExit() }
        $fixture.Dispose()
    }
}

$result.repeated = Read-RepeatedAnnouncements
$result | ConvertTo-Json -Depth 5
