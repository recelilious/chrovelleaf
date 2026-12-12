# Picker clock validation feedback verification

The single popup clock and each range clock render their own bound error below the labeled editor. The text follows the clock's existing default-deferred or explicit ARIA validation mode. The picker anchor retains the host's `error-message` override, which also remains available as the popover's `validation-message` for its calendar. A deferred repair keeps its message and segment description until the changed blur. Closing discards the popup's deferred state. [Public contract](dates-contract.md#picker-clock-validation-feedback)

## Pinned reference

The mounted reference uses S2 1.8.2 at `064154814f6de5cd96968947b982431f8e6ff605`, React Aria 3.53.1 and React Aria Components 1.22.1 at `740c6c5c4a717ca8c82fc4d15d199f6166cd42dc`, and React Stately 3.51.0 at `1abc52dd5ad238143f168912963ff3ad932547a4`. Chromium 141.0.7390.37 runs at 720 × 650, DPR 1, light appearance and reduced motion with February 28, 2024 fixed in America/New_York. The two dates remain selectable on the calendar. The tests cross their full clock bounds by one second.

The comparator requires all eight locale, picker and validation-mode profiles and all twelve phases of each profile. It checks minimum and maximum, correction while focused, changed blur, the range sibling, Escape, reopening, the host error and callback payloads and order. Chromium DOM and its accessibility tree establish role, name, invalidity and the shared visible error target on every segment. The native capture checks painted focus and error pixels with exact controlled values. UI Automation and AT-SPI check the external segment's role, name, description and the provider's validity and relationship properties. The comparator rejects removed phases, premature text, stale text and an extended relation to the wrong endpoint.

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

The profiles are the combinations of `en-GB` or `fr-FR`, `single` or `range`, and `native` or `aria`, joined with periods. Compare each set with `node reference/compare-picker-clock-feedback.mjs <browser-dir>/picker-clock-feedback.json <provider-dir> uia|atspi stock|extended <report.json>`.

Run the same stock binary with `--picker-validation-timing`, `--picker-bounds` and `--picker-clock-viewport` and their previous Chromium comparators. The viewport fixture now crosses each clock's bound under the existing 68, 163 and 190 px limits and checks that error and repair leave the active segment pointer-reachable. The independent host also calls the archived Rust formatter for 36 locale and zone holdouts. Compare their initial, invalid and repaired zoned values and exact messages with `node reference/compare-picker-clock-feedback.mjs --format <browser-dir>/picker-clock-feedback.json <viewport-dir>/picker-clock-format.json <report.json>`. [Timing](picker-validation-timing-verification.md#reproduction) · [Bounds](picker-date-time-bounds-verification.md#reproduction) · [Viewport](picker-clock-viewport-verification.md#reproduction)

For the error typography check, run `node reference/compare-picker-clock-feedback.mjs --typography <browser-dir>/picker-clock-feedback.json <provider-dir> <report.json>`. The visual comparison checks all 32 lower-bound, upper-bound and post-repair samples in both timing modes, including 16 painted error states. It compares the text and field dimensions, line count, row advances, and the extents of the red ink bands rather than absolute screen coordinates. Screenshot and DOM metrics come from the same mounted capture. The viewport fixture also accepts an optional profile name after its output directory so a compositor can run each profile in a fresh process. Pass the additional directories after the viewport comparison's report path.

## Clock error typography

Pinned S2 `src/Field.tsx` applies `controlFont()` and `--field-gap` to `helpTextStyles`. In the 1× medium-size Arial fixture, Chromium measured a 14 px regular font, an 18 px line height and a 7 px gap above the error text. The single and range error widths were 208 px and 128 px respectively in default mode. The French range minimum used three lines in a 54 px text block with a 119 px complete field. Its ink advanced 19 and 17 px between rows in Chromium and 18 px between both rows in native. The French single minimum used two lines in a 36 px text block. The native popup uses the same line-box and field sizes. Standard date-field help keeps its existing style.

The mounted explicit-ARIA fixture shrank the clock error width to 32 px after validation. Its computed font and spacing stayed the same. The native ARIA clock retains its usual width so that the resize does not displace its editor. The comparator checks its computed browser type and uses the same-width default browser capture for the line and ink comparison.

## Observed scope and differences

The 185-member runtime-tested package from `1122acd4f7137b4fef8a79f12f0f5433b643ca5c` measured 976,019 bytes with SHA-256 `1f115ecca567b28ce8e1deccb7f48bb32625ea20844597f10ced14ca3490dc04`. The Windows external baseline from `480d3c91e2db7b769faccbbc3a66310ccf9ccb3e` used archive SHA-256 `0e651342875d956b5c455dad7ef9de923df834977ce806049c69617ca889a068` and showed a generic accessible description. UI Automation reported an unsupported validity property and no visible error node or relation. Both candidate configurations paint the bound error and expose it as text and a segment description. The optional provider relates the segments to the visible error and exposes UIA's `IsDataValidForForm` or AT-SPI's `invalid-entry`.

| External client | Stock / extended feedback | Stock / extended typography | Stock timing / bounds / viewport | Locale and zone holdouts |
| --- | ---: | ---: | ---: | ---: |
| Windows winit / UI Automation | 96 / 96 | 32 / 32 | 120 / 39 / 6 | 36 |
| Fedora WSLg Wayland / AT-SPI | 96 / 96 | 32 / 32 | 120 / 39 / 6 | 36 |
| Fedora WSLg XWayland / AT-SPI | 96 / 96 | 32 / 32 | 120 / 39 / 6 | 36 |

All six provider runs observed 40 focused clock phases. Wayland connected to the projected `wayland-0` socket and produced 720 × 650 shared-memory buffers. XWayland connected to the projected X11 socket and the server reported the XWAYLAND extension. Running each Fedora viewport profile in a fresh process completed the live sweep after the multi-window Wayland runner lost its compositor connection in the earlier pass.

The initial runtime pass used source `cfca2c596ab1a5fc25bb3dc194d9ecdeac11d4e0`, archive SHA-256 `9e83527c94c5ff9f21c07ef22861a7547da19dfa133aa43fdeda841a512281b0`. Integration revision `231cb1dfb9eb59df95cd359bd956f72bc890379e` added the shared browser listener and composed native preparation options. Its separate package SHA-256 was `f90238ed5d2afc46bc80058550785ef09e4447e4d4640e4bb23a46c2a1520412`. For the final runtime-tested package, combined preparation accepted `--dates --divider-placement --windows-unicode-packets` and verified the AccessKit notices.

Chromium includes a selected-time status with the field error in its accessible description. Native providers expose the bound error description and the segment value separately. The native host retains the default English Slint segment names across editor profiles. In the mixed profiles, the packaged formatter follows the separately configured validation language, as Chromium's message follows the browser language independently of the Provider locale. Short names paired in both seasons include New York's EST and EDT, London's GMT and BST, Tokyo's JST and Kolkata's IST. Havana and Adelaide use localized GMT offsets, including Adelaide's half hour. The native fallback without the Rust adapter uses the Slint translation and stored IANA identifier.

Receipts are under the main checkout's ignored `.project-local/picker-clock-validation-feedback` directory. The normal local checks run the packaged formatter's Rust unit tests and verify the generated CLDR short-zone tables. Reader speech, touch, mixed DPI and platforms outside Windows and WSLg remain untested.
