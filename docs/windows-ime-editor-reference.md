# Windows Pinyin in the browser reference

Issue [#285](https://github.com/recelilious/chrovelleaf/issues/285) compares the archived native editors from [#265](windows-ime-editor-placement.md) with the actual Windows input method in visible pinned Chromium. The source is S2 1.8.2 at `064154814f6de5cd96968947b982431f8e6ff605`, including `src/TextField.tsx` and its `TextAreaInput`, and React Aria's pinned text field implementation. The project lock also pins the browser toolchain in `reference/package-lock.json`. The prior CDP trace covers staged composition and a separately dispatched Enter.

The comparison uses the same text and UTF-16 selection offsets, a 290 logical-pixel editor lane, Courier New at 14 logical pixels, a constrained multiline viewport, and the installed Microsoft Pinyin profile. It checks the single line, a second explicit line, a soft-wrapped line and a scrolled last row. Run the window at both screen origins. Record the browser client, DOM viewport and independent caret position as separate coordinates.

Playwright prepares the text and observes the reference. The dedicated foreground window receives real Win32 input for phonetic keys, Escape, candidate selection and both Returns. Record trusted composition and input events, S2 callbacks, the form submit count and the Windows candidate surface. Compare candidate placement to the painted caret after corroborating the insertion with DOM selection and layout. A valid replay preserves the original focus, input layout and clipboard sequence. Only the dedicated fixture and its candidate panel appear in raw captures.

## Reproduce

Use PowerShell 7, Chromium installed by the locked Playwright dependency and a loaded Microsoft Pinyin profile. Run from the source checkout. The Chromium launcher uses a disposable local browser profile, the bundled executable and a loopback-only fixture. Browser setup writes the seed and selection directly to the controlled DOM field before recording events. During a recorded sequence, Win32 `SendInput` owns the keyboard stimulus.

```powershell
$project = 'E:/Dev/chrovelleaf'
$out = "$project/.project-local/windows-ime-editor-reference"
$private = Join-Path $env:LOCALAPPDATA 'Chrovelleaf/Private/windows-ime-editor-reference'
New-Item -ItemType Directory -Force -Path $private | Out-Null
if (!(Test-Path -LiteralPath $out)) {
    New-Item -ItemType Junction -Path $out -Target $private | Out-Null
}
foreach ($runName in 'base', 'moved') {
    $probeArgs = @('-NoProfile', '-File', 'tools/check-text-fields-ime.ps1',
        '-Fixture', (Get-Command node).Source, '-BrowserReference',
        '-ReferenceDependencies', "$project/reference", '-Output', "$out/browser-$runName.json")
    if ($runName -eq 'moved') { $probeArgs += '-Moved' }
    & "$project/tools/with-desktop.ps1" -Program (Get-Command pwsh).Source -ArgumentList $probeArgs
    if ($LASTEXITCODE) { throw "Browser profile $runName failed" }
}
$native = "$project/.project-local/windows-ime-editor-placement"
node reference/compare-windows-ime-editor-reference.mjs "$out/browser-base.json" "$out/browser-moved.json" "$native/verified-base.json" "$native/verified-moved.json" "$project/reference"
node --test reference/compare-windows-ime-editor-reference.test.mjs
```

The last two input traces are the archived native baseline and moved profiles from #265. The capture guard holds the project mutex for startup, real input, capture and cleanup. The launcher returns system focus to the prior window through Windows' foreground handoff and verifies the original input layout and clipboard sequence. Use fresh output names for repeat runs.

## Observed Windows endpoints

Chromium 141.0.7390.37 with S2 1.8.2 ran on Windows 11 25H2 build 26200.8655 with the Microsoft Pinyin `08040804` profile, desktop DPI 96 and browser scale 1. The native receipts came from the 165-member archive of `09a48a3c9283686234a0b4cb7b319ae80ecb0be7`, SHA-256 `968127146e9fbd25e64d9fbf60f0731e9dc525381ba183ad12c6dd74fe9c3fda`.

The moved and baseline runs began at 00:07:15 and 00:08:45 AEDT on December 4, 2026. In all four browser cases, trusted `compositionupdate` and `insertCompositionText` events reported the marked string at the chosen insertion point. Escape restored the seed, caret offset and focus. Candidate `1` committed `你好`. The first Return reached the browser as a trusted composing `Process` key with key code 229 and inserted `nihao` at the caret, with zero form submits and zero additional newlines. The next ordinary Return submitted the title form once or inserted one newline into Notes. Both clients produced the same committed and final editor values. The earlier CDP-only comparison dispatches Enter separately and reports an ordinary Enter action while staged text is active.

Chromium logged `compositionend` with `isTrusted = false` in these sequences. The comparator verifies the trusted `Process` key pair, composition update, committed `input` and composition end in events added after the preedit snapshot in the same editor. It verifies the trusted `Enter` key pair and the subsequent editor action in the events added after the first Return snapshot. The S2 `onChange` callback counts include transient edits. Escape gave seven callbacks including the restoration, candidate selection and IME Return gave six each, and ordinary Return gave zero additional text edits for Title or one for Notes. Native `edited` follows the committed-value contract with zero cancellation edits and one edit per successful commit. The shared behavior is the committed value and subsequent action. The intermediate callbacks remain observable browser behavior.

UIA reported the baseline Edit and caret offset. The candidate UIA lookup and cross-process IMM query returned no rectangle or point in this profile. Browser viewport origin comes from two painted calibration markers, the independent insertion coordinates come from the DOM selection and matching text layout, and the blink frames give the painted caret. The candidate comparison uses the opaque surface observed during trusted preedit, checks its proximity to the caret, and checks that it disappears on cancellation. The automated negative probes reject a detached surface, another editor's preedit, synthetic DOM composition and a form submit or extra newline on the first Return.

### Placement in the baseline profile

Rectangles are physical screen pixels in left, top, right, bottom order. The trailing edges are excluded. The table uses the first result for `nihao` and the native baseline from the archived run.

| Case and insertion offset | Chromium caret | Chromium candidate | Archived caret | Archived candidate |
| --- | --- | --- | --- | --- |
| Single line, 5 | (136, 194, 137, 210) | (137, 211, 776, 245) | (136, 140, 137, 156) | (137, 157, 776, 191) |
| Second explicit line, 17 | (144, 303, 145, 319) | (145, 320, 784, 354) | (144, 255, 145, 273) | (145, 274, 784, 308) |
| Soft wrap, 47 | (228, 303, 229, 319) | (229, 320, 868, 354) | (228, 255, 229, 273) | (229, 274, 868, 308) |
| Last line, scrolled, 211 | (203, 326, 204, 342) | (204, 343, 843, 377) | (203, 277, 204, 295) | (204, 296, 843, 330) |

From the painted caret's bottom-left, candidate placement was (+1, +1) physical pixels for both clients. This also held for the `shijie` panel before cancellation and the Chromium panel before the first Return.

The Chromium client included 83 vertical pixels of window chrome. Its measured content origin was (48, 123), and the native client origin was (48, 71). Relative to those origins, the Chromium caret top differed by +2 px for the title, −4 px for explicit and wrapped lines and −3 px for the scrolled row. Horizontal advances from the zero-offset position were 42, 50, 134 and 109 pixels in both clients. The Chromium Notes viewport scrolled 157 pixels. The native viewport scrolled 156. The moved profiles translated both clients, their painted caret rectangles, and the Chromium candidate panels by (120, 70) physical pixels and preserved the candidate offsets. Both Chromium runs restored the fixture layout and original foreground, and preserved the original window's layout and clipboard sequence.

Coverage here is the four editor positions at desktop DPI 96. Physical DPI transitions, additional input methods and desktop IME rendering on other operating systems remain open. The separate [SearchField comparison](searchfield-windows-ime.md) covers the two Windows origins and search and clear actions.
