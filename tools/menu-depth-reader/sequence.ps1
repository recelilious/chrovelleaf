# SPDX-License-Identifier: Apache-2.0
# Loaded inside the isolated reader process after selection of one fixture.

Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type @'
using System;
using System.Runtime.InteropServices;

public static class DepthReaderKeys {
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

function Read-DepthProvider([IntPtr]$Window, [int]$Owner) {
    try {
        $element = [Windows.Automation.AutomationElement]::FocusedElement
        $focused = if ($element -and $element.Current.ProcessId -eq $Owner) {
            $pattern = $null
            @{
                name = $element.Current.Name
                role = $element.Current.ControlType.ProgrammaticName
                enabled = $element.Current.IsEnabled
                runtimeId = $element.GetRuntimeId()
                expanded = if ($element.TryGetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern, [ref]$pattern)) {
                    $pattern.Current.ExpandCollapseState.ToString()
                }
            }
        }
        $root = [Windows.Automation.AutomationElement]::FromHandle($Window)
        $condition = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty, 'Off')
        $disabled = @($root.FindAll([Windows.Automation.TreeScope]::Descendants, $condition) | ForEach-Object {
            @{
                enabled = $_.Current.IsEnabled
                role = $_.Current.ControlType.ProgrammaticName
                runtimeId = $_.GetRuntimeId()
            }
        })
        $expandedProperty = [Windows.Automation.ExpandCollapsePattern]::ExpandCollapseStateProperty
        $openBranches = [Windows.Automation.PropertyCondition]::new($expandedProperty, [Windows.Automation.ExpandCollapseState]::Expanded)
        $expanded = @($root.FindAll([Windows.Automation.TreeScope]::Descendants, $openBranches) | ForEach-Object {
            if ($_.Current.Name -cmatch '^[A-F]$') { $_.Current.Name }
        })
        @{ focused = $focused; offRows = $disabled; expandedBranches = $expanded }
    } catch {
        @{ error = $_.Exception.GetType().Name }
    }
}

function Read-MenuApp([string]$Step, [string]$Stdout) {
    $request = Join-Path $SessionDir 'menu-snapshot'
    [IO.File]::WriteAllText("$request.next", $Step)
    [IO.File]::Move("$request.next", $request)
    Wait-For "the Menu state at $Step" {
        Fixture-Records $Stdout | Where-Object { $_.event -eq 'sample' -and $_.step -eq $Step } | Select-Object -Last 1
    }
}

function Get-MenuInvoke([int]$Owner) {
    $element = [Windows.Automation.AutomationElement]::FocusedElement
    if (!$element -or $element.Current.ProcessId -ne $Owner -or $element.Current.Name -cne 'Done') {
        throw 'The expected Done command does not own Windows automation focus.'
    }
    @{
        runtimeId = $element.GetRuntimeId()
        pattern = $element.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern)
    }
}

function Test-RetainedMenuInvoke($Retained, [int]$Owner, [string]$Stdout) {
    $fresh = Get-MenuInvoke $Owner
    $before = Read-MenuApp 'before-retained-invoke' $Stdout
    if (!$before.open -or $before.key -cne 'reader-peer-leaf' -or $before.actionCount -ne 0) {
        throw 'The sibling branch was not ready for a retained-reference check.'
    }
    $invokeError = try { $Retained.pattern.Invoke(); $null } catch { $_.Exception.GetBaseException().GetType().Name }
    Start-Sleep -Milliseconds 400
    $after = Read-MenuApp 'after-retained-invoke' $Stdout
    $positive = $null
    if ($after.open -and $after.actionCount -eq 0) {
        $fresh.pattern.Invoke()
        Start-Sleep -Milliseconds 400
        $positive = Read-MenuApp 'after-fresh-invoke' $Stdout
    }
    @{
        retainedId = $Retained.runtimeId; freshId = $fresh.runtimeId; invokeError = $invokeError
        before = $before; after = $after; fresh = $positive
    } | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath (Join-Path $SessionDir 'retained-uia.json')
}

function Invoke-MenuDepthSequence([string]$Name, [IntPtr]$Window, [int]$Owner, [string]$Stdout) {
    $plans = Get-Content -Raw -LiteralPath (Join-Path $checkout 'examples/menus-consumer/src/menu-depth-reader-cases.json') | ConvertFrom-Json
    $keys = @{ ArrowDown=0x28; ArrowUp=0x26; ArrowLeft=0x25; ArrowRight=0x27; Enter=0x0d; Escape=0x1b }
    $trace = Join-Path $SessionDir 'steps.jsonl'
    foreach ($step in $plans) {
        $target = @{ phase = $Name; window = $Window.ToInt64(); process = $Owner; step = $step.id } | ConvertTo-Json -Compress
        [IO.File]::WriteAllText("$targetFile.next", $target)
        # The NVDA poll may briefly hold target.json open without delete sharing.
        [void](Wait-For 'the NVDA step marker' {
            try {
                [IO.File]::Move("$targetFile.next", $targetFile, $true)
                $true
            } catch {
                $cause = $_.Exception.GetBaseException()
                if ($cause -isnot [IO.IOException] -and $cause -isnot [UnauthorizedAccessException]) { throw }
            }
        } 800)
        $inputMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        if ($step.key) {
            if ([ReaderWindow]::GetForegroundWindow() -ne $Window) { throw 'The Menu fixture lost foreground before input.' }
            # Dedicated cursor keys use extended scans. NVDA can treat keypad arrows as review commands.
            [DepthReaderKeys]::Press($keys[$step.key], $step.key.StartsWith('Arrow'))
        } else {
            [IO.File]::WriteAllText((Join-Path $SessionDir 'menu-focus'), '')
            [void](Wait-For 'the Menu trigger setup' { Test-Path -LiteralPath (Join-Path $SessionDir 'menu-focus-ready') })
            [void](Wait-For 'the Nested trigger in NVDA' {
                Fixture-Records $speechFile | Where-Object { $_.event -eq 'focus' -and $_.step -eq $step.id -and $_.name -eq 'Nested' } |
                    Select-Object -Last 1
            })
            if ($Name -eq 'browser' -and !$MenuBrowseMode) {
                if ([ReaderWindow]::GetForegroundWindow() -ne $Window) { throw 'Chromium lost foreground before the NVDA mode command.' }
                [DepthReaderKeys]::ToggleReaderMode()
                [void](Wait-For 'NVDA focus mode on the Chromium trigger' {
                    Fixture-Records $speechFile | Where-Object {
                        $_.event -eq 'focus' -and $_.step -eq $step.id -and $_.name -eq 'Nested' -and $_.focusMode -eq $true
                    } | Select-Object -Last 1
                })
            }
        }
        Start-Sleep -Milliseconds 520
        if ([ReaderWindow]::GetForegroundWindow() -ne $Window) { throw 'The Menu fixture lost foreground after input.' }
        $app = Read-MenuApp $step.id $Stdout
        $uia = if ($Name -eq 'native') { Read-DepthProvider $Window $Owner }
        $sampleMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        $readerFocus = Fixture-Records $speechFile |
            Where-Object { $_.event -eq 'focus' -and $_.step -eq $step.id -and $_.ms -ge $inputMs } |
            Select-Object -Last 1
        @{
            step = $step.id; key = $step.key; app = $app; reader = $readerFocus; uia = $uia
            inputMs = $inputMs; sampleMs = $sampleMs
        } | ConvertTo-Json -Compress -Depth 10 | Add-Content -LiteralPath $trace
        if ($MenuRetainedUia -and $step.id -eq 'primary') { $retained = Get-MenuInvoke $Owner }
        if ($MenuRetainedUia -and $step.id -eq 'alternate') {
            Test-RetainedMenuInvoke $retained $Owner $Stdout
            return
        }
    }
}
