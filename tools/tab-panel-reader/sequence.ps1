# SPDX-License-Identifier: Apache-2.0
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
. (Join-Path $PSScriptRoot '../button-pending-reader/keys.ps1')

function Send-TabsRequest([string]$Text) {
    $request = Join-Path $SessionDir 'tabs-request'
    [IO.File]::WriteAllText("$request.next", $Text)
    [IO.File]::Move("$request.next", $request)
    [void](Wait-For "the fixture to consume $Text" { !(Test-Path -LiteralPath $request) })
}

function Find-TabsElements($Root, [string]$Name) {
    $type = [Windows.Automation.AutomationElement]
    $condition = [Windows.Automation.PropertyCondition]::new($type::NameProperty, $Name)
    $Root.FindAll([Windows.Automation.TreeScope]::Descendants, $condition)
}

function Read-TabsElement($Element) {
    $pattern = $null
    $selected = if ($Element.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern, [ref]$pattern)) {
        $pattern.Current.IsSelected
    }
    $pattern = $null
    $value = if ($Element.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern, [ref]$pattern)) {
        $pattern.Current.Value
    }
    @{
        name = $Element.Current.Name; role = $Element.Current.ControlType.ProgrammaticName
        focus = $Element.Current.HasKeyboardFocus; enabled = $Element.Current.IsEnabled
        id = @($Element.GetRuntimeId()); selected = $selected; value = $value
    }
}

function Read-TabsTree($Root, [int]$Owner) {
    $focus = [Windows.Automation.AutomationElement]::FocusedElement
    $ancestor = $focus
    $walk = [Windows.Automation.TreeWalker]::RawViewWalker
    $lineage = for ($i = 0; $i -lt 12 -and $ancestor -and $ancestor.Current.ProcessId -eq $Owner; $i++) {
        Read-TabsElement $ancestor
        $ancestor = $walk.GetParent($ancestor)
    }
    $nodes = foreach ($name in 'Overview','Summary','History','Details','Sections','Sections Overview','Sections Summary','Sections History','Draft field') {
        foreach ($element in Find-TabsElements $Root $name) {
            if ($element.Current.ProcessId -eq $Owner -and !$element.Current.IsOffscreen) { Read-TabsElement $element }
        }
    }
    @{ lineage = @($lineage); nodes = @($nodes) }
}

function Focus-TabsElement($Root, [string[]]$Roles, [string[]]$Names) {
    $element = Wait-For "the $Roles named $($Names -join ' or ')" {
        foreach ($name in $Names) {
            $match = Find-TabsElements $Root $name | Where-Object {
                $_.Current.ControlType.ProgrammaticName -in $Roles -and !$_.Current.IsOffscreen
            } | Select-Object -First 1
            if ($match) { return $match }
        }
    }
    $element.SetFocus()
}

function Invoke-TabPanelReaderSequence([string]$Name, [IntPtr]$Window, [int]$Owner, [string]$Stdout) {
    $root = [Windows.Automation.AutomationElement]::FromHandle($Window)
    $trace = Join-Path $SessionDir 'steps.jsonl'
    $plan = [ordered]@{
        'wide-tab' = 'overview'
        'wide-draft' = '{TAB}'
        'typed-draft' = 'abc'
        'draft-caret-left' = '{LEFT}'
        'narrow-resize' = 'narrow'
        'draft-wide-again' = 'wide'
        'narrow-again' = 'narrow'
        'narrow-picker' = 'picker'
        'narrow-draft' = '{TAB}'
        'narrow-name-edit' = 'rename'
        'narrow-picker-after-edit' = 'picker'
        'narrow-open-picker' = '{ENTER}'
        'narrow-history-option' = '{DOWN}'
        'narrow-history-selected' = '{ENTER}'
        'narrow-history-panel' = '{TAB}'
        'wide-history' = 'wide'
        'wide-history-tab' = 'history'
        'wide-overview-selected' = '{LEFT}'
        'wide-overview-draft' = '{TAB}'
        'wide-name-restored' = 'restore'
    }
    foreach ($step in $plan.Keys) {
        if ([ReaderWindow]::GetForegroundWindow() -ne $Window) { throw 'The TabPanel fixture lost foreground.' }
        $target = @{ phase = $Name; window = $Window.ToInt64(); process = $Owner; step = $step } | ConvertTo-Json -Compress
        [IO.File]::WriteAllText("$targetFile.next", $target)
        [void](Wait-For 'the isolated TabPanel reader step marker' {
            try { [IO.File]::Move("$targetFile.next", $targetFile, $true); $true }
            catch {
                $cause = $_.Exception.GetBaseException()
                if ($cause -isnot [IO.IOException] -and $cause -isnot [UnauthorizedAccessException]) { throw }
            }
        })
        $start = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        $input = $plan[$step]
        switch ($input) {
            'overview' { Focus-TabsElement $root 'ControlType.TabItem' @('Overview') }
            'history' { Focus-TabsElement $root 'ControlType.TabItem' @('History') }
            'picker' { Focus-TabsElement $root 'ControlType.Button' @('Overview Sections','Summary Sections','Sections') }
            '{LEFT}' { [ReaderKeys]::Press(0x25, $true) }
            '{DOWN}' { [ReaderKeys]::Press(0x28, $true) }
            { $_ -in 'narrow','wide','rename','restore' } { Send-TabsRequest $input }
            default { Send-FixtureKey $Window $input }
        }
        Start-Sleep -Milliseconds 775
        if ([ReaderWindow]::GetForegroundWindow() -ne $Window) { throw 'The TabPanel fixture lost foreground after input.' }
        Send-TabsRequest $step
        $sample = Wait-For "the TabPanel sample at $step" {
            Fixture-Records $Stdout | Where-Object { $_.event -eq 'sample' -and $_.step -ceq $step } | Select-Object -Last 1
        }
        $provider = Read-TabsTree $root $Owner
        $end = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        @{ id = $step; input = $input; start = $start; end = $end; app = $sample; provider = $provider } |
            ConvertTo-Json -Compress -Depth 14 | Add-Content -LiteralPath $trace -Encoding utf8
    }
}
