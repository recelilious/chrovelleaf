# SPDX-License-Identifier: Apache-2.0
# Loaded by the shared isolated Windows reader runner.

Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$ActionBarSlowdown = 36

function Get-BarElement($Root, [string]$Name, [int]$Owner) {
    $ae = [Windows.Automation.AutomationElement]
    $condition = [Windows.Automation.PropertyCondition]::new($ae::NameProperty, $Name)
    $matches = @($Root.FindAll([Windows.Automation.TreeScope]::Descendants, $condition) |
        Where-Object { $_.Current.ProcessId -eq $Owner })
    if ($matches.Count -gt 1) { throw "Multiple ActionBar fixture nodes named $Name." }
    if ($matches.Count) { $matches[0] }
}

function Read-BarElement($Node) {
    if (!$Node) { return }
    $invoke = $null
    $bounds = $Node.Current.BoundingRectangle
    [ordered]@{
        name = $Node.Current.Name
        role = $Node.Current.ControlType.ProgrammaticName
        id = $Node.GetRuntimeId()
        focused = $Node.Current.HasKeyboardFocus
        offscreen = $Node.Current.IsOffscreen
        enabled = $Node.Current.IsEnabled
        invoke = $Node.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern, [ref]$invoke)
        top = $bounds.Top
        height = $bounds.Height
    }
}

function Invoke-BarHeld($Pattern) {
    try { $Pattern.Invoke(); 'returned' } catch { $_.Exception.GetBaseException().GetType().Name }
}

function Set-BarReaderStep([string]$Step) {
    if ([ReaderWindow]::GetForegroundWindow() -ne $window) { throw 'ActionBar fixture lost foreground.' }
    $target = @{
        phase = $name; step = $Step; window = $window.ToInt64(); process = $owner; strictWindow = $true
    } | ConvertTo-Json -Compress
    [IO.File]::WriteAllText("$targetFile.next", $target)
    [void](Wait-For 'the ActionBar reader marker' {
        try { [IO.File]::Move("$targetFile.next", $targetFile, $true); $true }
        catch {
            if ($_.Exception.GetBaseException() -isnot [IO.IOException]) { throw }
        }
    } 800)
}

function Send-BarCommand([string]$Command) {
    if ([ReaderWindow]::GetForegroundWindow() -ne $window) { throw 'ActionBar fixture lost foreground before a command.' }
    $index = $commands.Count
    $commands.Add($Command)
    $request = Join-Path $SessionDir "actionbar-command-$index"
    [IO.File]::WriteAllText("$request.next", $Command)
    [IO.File]::Move("$request.next", $request)
    if ($Command -ne 'quit') {
        $reply = Join-Path $SessionDir "actionbar-reply-$index"
        Wait-For "the ActionBar $Command reply" {
            if (Test-Path -LiteralPath $reply) { Get-Content -LiteralPath $reply -Raw | ConvertFrom-Json }
        }
    }
}

function Read-BarSample([string]$Step, $App) {
    if ([ReaderWindow]::GetForegroundWindow() -ne $window) { throw 'ActionBar fixture lost foreground before a sample.' }
    $providerFocus = [Windows.Automation.AutomationElement]::FocusedElement
    $receipt = [ordered]@{
        phase = $Step; window = $window.ToInt64(); owner = $owner
        ms = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); app = $App
        copy = Read-BarElement (Get-BarElement $root 'Copy' $owner)
        clear = Read-BarElement (Get-BarElement $root 'Clear selection' $owner)
        count = Read-BarElement (Get-BarElement $root '1 selected' $owner)
        focus = if ($providerFocus -and $providerFocus.Current.ProcessId -eq $owner) {
            Read-BarElement $providerFocus
        }
    }
    $receipt
}

function Confirm-BarCopy([string]$Step) {
    $null = Wait-For 'Copy in the fixture provider tree' { Get-BarElement $root 'Copy' $owner }
    Set-BarReaderStep $Step
    if ($name -eq 'browser') { $null = Send-BarCommand 'focus-copy' }
    else { (Get-BarElement $root 'Copy' $owner).SetFocus() }
    if ($ActionBarProviderOnly) {
        $null = Wait-For 'Copy with provider focus' { (Get-BarElement $root 'Copy' $owner).Current.HasKeyboardFocus }
        return
    }
    $null = Wait-For 'Copy in NVDA focus' {
        Fixture-Records $speechFile | Where-Object {
            $_.event -eq 'focus' -and $_.step -eq $Step -and $_.name -eq 'Copy' -and $_.role -eq 'BUTTON'
        } | Select-Object -Last 1
    }
}

function Invoke-ActionBarSequence([string]$Name, [IntPtr]$Window, [int]$Owner) {
    $commands = [Collections.Generic.List[string]]::new()
    $root = [Windows.Automation.AutomationElement]::FromHandle($window)
    if ($root.Current.ProcessId -ne $owner) { throw 'The scoped UI Automation root has the wrong owner.' }
    $samples = [Collections.Generic.List[object]]::new()
    $pattern = [Windows.Automation.InvokePattern]::Pattern

    Set-BarReaderStep 'initial-origin'
    $null = Send-BarCommand 'focus-origin'
    if (!$ActionBarProviderOnly) {
        $null = Wait-For 'Select one in NVDA' {
            Fixture-Records $speechFile | Where-Object {
                $_.event -eq 'focus' -and $_.step -eq 'initial-origin' -and $_.name -eq 'Select one'
            } | Select-Object -Last 1
        }
    }
    $null = Send-BarCommand 'open'
    Confirm-BarCopy 'open-copy'
    if (!$ActionBarProviderOnly) {
        [void](Wait-For 'the initial Copy synthesis submission' {
            Fixture-Records $speechFile | Where-Object {
                $_.event -eq 'synth-submit' -and $_.step -eq 'open-copy' -and @($_.text.ForEach({ $_.Trim() })) -contains 'Copy'
            } | Select-Object -First 1
        })
    }
    $held = (Get-BarElement $root 'Copy' $owner).GetCurrentPattern($pattern)
    $open = Read-BarSample 'open-copy' (Send-BarCommand 'snapshot')
    $samples.Add($open)

    Set-BarReaderStep 'clipped-exit'
    $clip = Send-BarCommand 'clip'
    if ($name -eq 'native') {
        Start-Sleep -Milliseconds (150 * $ActionBarSlowdown)
        $clip = Send-BarCommand 'snapshot'
    } else { Start-Sleep -Milliseconds 150 }
    $clipped = Read-BarSample 'clipped-exit' $clip
    $samples.Add($clipped)

    Set-BarReaderStep 'reversal'
    $null = Send-BarCommand 'reverse'
    [void](Wait-For 'the ActionBar to return to the original position' {
        $copy = Get-BarElement $root 'Copy' $owner
        $copy -and !$copy.Current.IsOffscreen -and
            [Math]::Abs($copy.Current.BoundingRectangle.Top - $open.copy.top) -le 1
    } 9000)
    Start-Sleep -Milliseconds 220
    $samples.Add((Read-BarSample 'reversal' (Send-BarCommand 'snapshot')))

    Set-BarReaderStep 'removed-origin'
    $null = Send-BarCommand 'clip'
    if ($name -eq 'native') {
        [void](Wait-For 'the closed ActionBar after reversal' { Get-BarElement $root 'Collection bar closed' $owner } 9000)
    } else { $null = Send-BarCommand 'finish' }
    Start-Sleep -Milliseconds 400
    $closed = Read-BarSample 'removed-origin' (Send-BarCommand 'snapshot')
    $closed.staleAction = Invoke-BarHeld $held
    Start-Sleep -Milliseconds 200
    $closed.afterInvoke = Send-BarCommand 'snapshot'
    $samples.Add($closed)

    $null = Send-BarCommand 'open'
    Confirm-BarCopy 'reopened-copy'
    $newHeld = (Get-BarElement $root 'Copy' $owner).GetCurrentPattern($pattern)
    $samples.Add((Read-BarSample 'reopened-copy' (Send-BarCommand 'snapshot')))
    $null = Send-BarCommand 'remove-origin'
    Set-BarReaderStep 'removed-fallback'
    $null = Send-BarCommand 'clip'
    if ($name -eq 'native') {
        [void](Wait-For 'the closed ActionBar with no origin' { Get-BarElement $root 'Collection bar closed' $owner } 9000)
    } else { $null = Send-BarCommand 'finish' }
    Start-Sleep -Milliseconds 480
    $fallback = Read-BarSample 'removed-fallback' (Send-BarCommand 'snapshot')
    $fallback.staleAction = Invoke-BarHeld $newHeld
    Start-Sleep -Milliseconds 180
    $fallback.afterInvoke = Send-BarCommand 'snapshot'
    $samples.Add($fallback)

    $null = Send-BarCommand 'open'
    Confirm-BarCopy 'action-copy'
    $actionHandle = (Get-BarElement $root 'Copy' $owner).GetCurrentPattern($pattern)
    $samples.Add((Read-BarSample 'action-copy' (Send-BarCommand 'snapshot')))
    Set-BarReaderStep 'late-action'
    $clip = Send-BarCommand 'clip'
    if ($name -eq 'native') {
        Start-Sleep -Milliseconds (150 * $ActionBarSlowdown)
        $clip = Send-BarCommand 'snapshot'
    } else { Start-Sleep -Milliseconds 150 }
    $action = Read-BarSample 'late-action' $clip
    $action.heldAction = Invoke-BarHeld $actionHandle
    Start-Sleep -Milliseconds 180
    $action.afterInvoke = Read-BarSample 'late-action' (Send-BarCommand 'snapshot')
    $samples.Add($action)

    Set-BarReaderStep 'removed-action'
    if ($name -eq 'native') {
        [void](Wait-For 'the closed ActionBar after a retained invoke' { Get-BarElement $root 'Collection bar closed' $owner } 9000)
    } else { $null = Send-BarCommand 'finish' }
    Start-Sleep -Milliseconds 280
    $samples.Add((Read-BarSample 'removed-action' (Send-BarCommand 'snapshot')))

    [ordered]@{
        fixture = $name; window = $window.ToInt64(); owner = $owner; providerOnly = [bool]$ActionBarProviderOnly
        slowdown = if ($name -eq 'native') { $ActionBarSlowdown }; samples = $samples
    } | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath (Join-Path $SessionDir 'actionbar-provider.json')
    $null = Send-BarCommand 'quit'
}
