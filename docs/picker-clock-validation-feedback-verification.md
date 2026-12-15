# Picker clock validation feedback verification

The single popup clock and each range clock render their own bound error below the labeled editor. The text follows the clock's existing default-deferred or explicit ARIA validation mode. The picker anchor retains the host's `error-message` override, which also remains available as the popover's `validation-message` for its calendar. A deferred repair keeps its message and segment description until the changed blur. Closing discards the popup's deferred state. [Public contract](dates-contract.md#picker-clock-validation-feedback)

## Pinned reference

The mounted reference uses S2 1.8.2 at `064154814f6de5cd96968947b982431f8e6ff605`, React Aria 3.53.1 and React Aria Components 1.22.1 at `740c6c5c4a717ca8c82fc4d15d199f6166cd42dc`, and React Stately 3.51.0 at `1abc52dd5ad238143f168912963ff3ad932547a4`. Chromium 141.0.7390.37 runs at 720 × 650, DPR 1, light appearance and reduced motion with February 28, 2024 fixed in America/New_York. The two dates remain selectable on the calendar. The tests cross their full clock bounds by one second.

The comparator requires all twelve locale, picker and form/validation profiles and all twelve phases of each profile. It checks minimum and maximum, correction while focused, changed blur, the range sibling, Escape, reopening, the host error and callback payloads and order. Chromium DOM and its accessibility tree establish role, name, invalidity and the shared visible error target on every segment. The native capture checks painted focus, where the editor has room to paint it, and error pixels with exact controlled values. UI Automation and AT-SPI check the external segment's role, name, description and the provider's validity and relationship properties. The comparator rejects removed phases, premature text, stale text and an extended relation to the wrong endpoint.

The packaged English, French, Japanese and Arabic templates come from React Stately's `dist/private/intl/datepicker/{en-US,fr-FR,ja-JP,ar-AE}.mjs`. The npm archive SHA-256 was `705c7a204a1af495f2e4c5d9afc25bb1da8e31ecb37233064677a52a6102faf3`. Its Apache-2.0 license matches the bundled React Spectrum license. The optional Rust formatter uses short names and GMT/UTC patterns generated from the project's CLDR 48.2.0 snapshot at `bb334e8d6250c9363e957e131bf7e6d08ec72f91`. `node tools/generate-date-clock-zones.mjs --check` reproduces the 22,763-byte file with normalized SHA-256 `9070a200bc5d22c819414e6a5f1cb908edd742da0b29eab8e3d6f8d2874c0c8a`. The distribution inventory records both origins and licenses. The optional provider preparation checks the AccessKit archive identities and notices separately.

## Reproduction

Capture the pinned reference with `node reference/capture-dates.mjs <browser-dir> --picker-clock-feedback`. Install the browser and locked npm dependencies as in the [bounds guide](picker-date-time-bounds-verification.md#reproduction).

Retain one stock package with `node tools/check-consumer-package.mjs --audit --save-archive <archive-directory>`. Stage the stock dates consumer with `node tools/stage-packaged-dates.mjs <crate> <stock-stage>` and the optional one with `node tools/native-semantics/prepare.mjs extended <crate> <extended-stage> --dates`. Build their `fixture/Cargo.toml` and `consumer/Cargo.toml` with `cargo build --offline --features fixture`. Stock can use `--locked` from the first build. Extended mode first resolves pinned path overrides and then accepts `--locked`. For Fedora, build each route separately with `--no-default-features --features fixture,wayland` or `fixture,x11` and save each binary before building the next route.

On Windows, build the existing provider observer with the VS developer shell from the repository root:

```powershell
cl.exe /nologo /std:c++20 /EHsc /utf-8 tools/native-semantics/uia.cpp /Fe:<probe.exe> ole32.lib oleaut32.lib user32.lib uiautomationcore.lib
```

Run `tools/check-picker-clock-feedback-uia.ps1 -Client <client.exe> -Probe <probe.exe> -OutputDirectory <provider-dir> -Profiles <comma-separated-profiles>` through `tools/with-desktop.ps1`. The observer can click a verified blank part of its own fixture window once to activate it. The edits themselves go directly to the application window.

On WSLg, use `tools/with-linux.ps1 -Desktop` and run `python3 tools/linux/picker-clock-feedback-atspi.py wayland|x11 <client> <provider-dir>/<profile> <profile>` for each profile. The observer uses a private accessibility bus. For Wayland, set `WAYLAND_DEBUG=client` to retain frame and shared-memory buffer evidence. For XWayland, check `xdpyinfo -queryExtensions` for the XWAYLAND extension and capture the client's projected socket separately with `strace -D -ff -e trace=connect`. Tracing connections separately avoids perturbing startup of the AT-SPI observer.

The profiles are the combinations of `en-GB` or `fr-FR`, `single` or `range`, and one of `native` (default timing, no form), `aria` (immediate timing, in a form) or `form-native` (default timing, in a form), joined with periods. Compare each set with `node reference/compare-picker-clock-feedback.mjs <browser-dir>/picker-clock-feedback.json <provider-dir> uia|atspi stock|extended <report.json>`.

Run the same stock binary with `--picker-validation-timing`, `--picker-bounds` and `--picker-clock-viewport` and their previous Chromium comparators. The viewport fixture now crosses each clock's bound under the existing 68, 163 and 190 px limits and checks that error and repair leave the active segment pointer-reachable. The independent host also calls the archived Rust formatter for 36 locale and zone holdouts. Compare their initial, invalid and repaired zoned values and exact messages with `node reference/compare-picker-clock-feedback.mjs --format <browser-dir>/picker-clock-feedback.json <viewport-dir>/picker-clock-format.json <report.json>`. [Timing](picker-validation-timing-verification.md#reproduction) · [Bounds](picker-date-time-bounds-verification.md#reproduction) · [Viewport](picker-clock-viewport-verification.md#reproduction)

For the error typography check, run `node reference/compare-picker-clock-feedback.mjs --typography <browser-dir>/picker-clock-feedback.json <provider-dir> <report.json>`. It checks field, input and strip dimensions from valid opening through invalid edits, blur, repair, Escape and reopening. For an error it measures the allocated and visible text heights and the ink bands inside the popup. Screenshot and DOM metrics come from the same mounted profile and phase. The comparison rejects using deferred no-form evidence for an explicit ARIA form. The viewport fixture also accepts an optional profile name after its output directory so a compositor can run each profile in a fresh process. Pass the additional directories after the viewport comparison's report path.

For the coarse range reopen, capture `node reference/capture-dates.mjs <coarse-dir> --picker-clock-coarse-reopen`. Use the same provider runners for `fr-FR.range.aria` and `fr-FR.range.form-native` with `-Coarse` on Windows or `CHROVELLEAF_CLOCK_FEEDBACK_COARSE=1` in the WSLg runner environment. The observer requests reopening as soon as it sees the closed phase. Compare with `node reference/compare-picker-clock-feedback.mjs --coarse-reopen <coarse-dir>/picker-clock-coarse-reopen.json <provider-dir> uia|atspi <report.json>`. It requires both focused owners in the external report, control values and callback order in all twelve phases, and both clock boxes and their visible height on first open and reopen.

## Clock error typography

Pinned S2 `src/Field.tsx` applies `controlFont()` and `--field-gap` to `helpTextStyles`. In the 1× medium-size Arial fixture, Chromium measured a 14 px regular font, an 18 px line height and a 7 px gap above the error text. The single and range error widths were 208 px and 128 px respectively in default mode. The French range minimum used three lines in a 54 px text block with a 119 px complete field. Its ink advanced 19 and 17 px between rows in Chromium and 18 px between both rows in native. The French single minimum used two lines in a 36 px text block. The native popup uses the same line-box and field sizes. Standard date-field help keeps its existing style.

Mounted S2 selects the 32 px track when the clock inherits form context. Both native and ARIA timing use this allocation at opening, with or without an error, and after repair. The label can wrap independently in either range column. A wrapped help block can paint outside its clock track and below the visible popup body. In the matched fine-input fixture the French range help allocates 90 px to five lines, with about 48 px visible before the popup edge. The segment strip measures 4 px in a valid compact input and collapses when the indicator is displayed. Native preserves the logical spin buttons and limits painting and pointer hits to the segment strip. The focus check still requires the actual external provider to identify the active segment.

The coarse French range reproduction retained the out-of-bounds value after Escape. In the earlier native build, scaling the popup padding and row gaps placed the clock boxes below the scrolled viewport on reopen. Both the immediate and 350 ms delayed input failed after the closed state. The mounted S2 at the same window and popup origin keeps the fixed gaps and places both boxes at y=631, within the last seven pixels of the viewport. The current native layout uses those gaps and the measured coarse label line height. It confines the spin buttons' accessible bounds to the horizontal strip even when a segment's ink is fully clipped.

## Verification of the coarse reopen fix

All six external clients used the same 185-member runtime archive from `0c053b60ceb1f0f019f44c50f149539cb7098c6e` (977,538 bytes, SHA-256 `6cbdffd13c3e025b2ee099e334cd651bcd9c547cf3d9ac25b7dc7b28f672c485`).

| External client | Fine feedback stock / extended | Fine typography stock / extended | Coarse reopen stock / extended | Stock timing / bounds / viewport / locale |
| --- | ---: | ---: | ---: | ---: |
| Windows winit / UI Automation | 144 / 144 | 144 / 144 | 24 / 24 | 120 / 39 / 6 / 36 |
| Fedora WSLg Wayland / AT-SPI | 144 / 144 | 144 / 144 | 24 / 24 | 120 / 39 / 6 / 36 |
| Fedora WSLg XWayland / AT-SPI | 144 / 144 | 144 / 144 | 24 / 24 | 120 / 39 / 6 / 36 |

Each provider configuration reported 60 focused fine phases, 56 painted error samples and eight coarse clock boxes measured at initial open and reopen. The coarse traces confirmed across all providers that Escape restored focus to the trigger and Return opened the popup with focus on the calendar. Windows stock passed four additional coarse size holdouts. The Windows standard packaged fixture build succeeded.

The initial Fedora preflight stopped with 5.4 GiB free. The rerun applied the 8 GiB check to the actual Cargo target and temporary directories on the mounted host volume, which had about 570 GiB available. Cargo built four x86-64 Linux ELF clients offline. The extended clients used the previously resolved patched consumer lock after the package and consumer manifests were checked for equality. Wayland connected to the projected `wayland-0` socket and emitted 720 × 650 shared-memory frames. XWayland connected to `/tmp/.X11-unix/X0` and the server advertised the XWAYLAND extension. The Wayland timing trace passed on retry.

The mounted fine and coarse captures, Windows provider reports, archive audit and standard fixture build log are in the ignored `.project-local/picker-clock-validation-feedback/aria-release` directory. Its `fedora-c-receipt-location.md` locates the four ELF receipts, hashes and both AT-SPI result sets on the host build volume. The adjacent `aria-final` directory preserves the coarse reopen failure and earlier Wayland comparison from archive `0260626fc01905d0908b09534c6b6016277bed8e3b80ec2e36ecae026d90b4fa` (source `5fa61544b7ecac8192a25eb0dc2e7f1ad2ab03bd`). [Independent WSLg replay](https://github.com/recelilious/chrovelleaf/pull/513#issuecomment-7724283529)

The review branch integrates `main` at `1fd12119fefcfba1f2475240a264e11b6b4eaa48`. Its review archive is audited separately from the runtime archive above. The shipped date control, locale and Cargo files retain the measured bytes. The merge also brings in newer menu code and release documentation from `main`, outside the paired date measurements.

## Earlier archived runs

The 185-member runtime-tested package from `1122acd4f7137b4fef8a79f12f0f5433b643ca5c` measured 976,019 bytes with SHA-256 `1f115ecca567b28ce8e1deccb7f48bb32625ea20844597f10ced14ca3490dc04`. The Windows external baseline from `480d3c91e2db7b769faccbbc3a66310ccf9ccb3e` used archive SHA-256 `0e651342875d956b5c455dad7ef9de923df834977ce806049c69617ca889a068` and showed a generic accessible description. UI Automation reported an unsupported validity property and no visible error node or relation. Both candidate configurations paint the bound error and expose it as text and a segment description. The optional provider relates the segments to the visible error and exposes UIA's `IsDataValidForForm` or AT-SPI's `invalid-entry`. The earlier typography comparison used the wide, no-form Chromium capture for the compact ARIA case. Its ARIA results cannot establish form layout parity.

| External client | Stock / extended feedback | Stock / extended typography | Stock timing / bounds / viewport | Locale and zone holdouts |
| --- | ---: | ---: | ---: | ---: |
| Windows winit / UI Automation | 96 / 96 | 32 / 32 | 120 / 39 / 6 | 36 |
| Fedora WSLg Wayland / AT-SPI | 96 / 96 | 32 / 32 | 120 / 39 / 6 | 36 |
| Fedora WSLg XWayland / AT-SPI | 96 / 96 | 32 / 32 | 120 / 39 / 6 | 36 |

All six provider runs observed 40 focused clock phases. Wayland connected to the projected `wayland-0` socket and produced 720 × 650 shared-memory buffers. XWayland connected to the projected X11 socket and the server reported the XWAYLAND extension. Running each Fedora viewport profile in a fresh process completed the live sweep after the multi-window Wayland runner lost its compositor connection in the earlier pass.

The initial runtime pass used source `cfca2c596ab1a5fc25bb3dc194d9ecdeac11d4e0`, archive SHA-256 `9e83527c94c5ff9f21c07ef22861a7547da19dfa133aa43fdeda841a512281b0`. Integration revision `231cb1dfb9eb59df95cd359bd956f72bc890379e` added the shared browser listener and composed native preparation options. Its separate package SHA-256 was `f90238ed5d2afc46bc80058550785ef09e4447e4d4640e4bb23a46c2a1520412`. For the final runtime-tested package, combined preparation accepted `--dates --divider-placement --windows-unicode-packets` and verified the AccessKit notices.

## Remaining differences

Chromium includes a selected-time status with the field error in its accessible description. Native providers expose the bound error description and the segment value separately. The comparison host supplies localized clock labels and uses the default English Slint words for the units. Chromium derives both from its Provider language. A compact native label whose full text exceeds its track uses a line per space-delimited word. Chromium can group multiple short words on a line after a long word overflows. The compared English and French labels use the same allocation. Native and Chromium use their own segment metrics and horizontal offsets. Their tests check the resulting strip intersection, retained scroll and focus.

In the mixed profiles, the packaged formatter follows the separately configured validation language, as Chromium's message follows the browser language independently of the Provider locale. Short names paired in both seasons include New York's EST and EDT, London's GMT and BST, Tokyo's JST and Kolkata's IST. Havana and Adelaide use localized GMT offsets, including Adelaide's half hour. The native fallback without the Rust adapter uses the Slint translation and stored IANA identifier.

Receipts are under the main checkout's ignored `.project-local/picker-clock-validation-feedback` directory. The normal local checks run the packaged formatter's Rust unit tests and verify the generated CLDR short-zone tables. Reader speech, touch, mixed DPI and platforms outside Windows and WSLg remain untested.
