# Collection ActionBar with Windows NVDA

## Contract and reference

Spectrum 2 keeps the same Copy button and count during the collection exit. Its
ActionBar opens a React Aria focus scope and announces availability when a
collection bar mounts. A reversal preserves keyboard focus on Copy. Removing
the bar restores the previously focused origin when it still exists. The
pinned browser fixture falls back to the document body if the origin is gone.
The native composition demonstrates its host's explicit fallback to the Items
list.

A retained Copy remains callable through its original handle while its actual
bounds are outside the clip. A redundant provider focus request for the
retained, already focused control must preserve the keyboard focus inside it.
Moving focus deliberately outside still takes effect. The disappearing
control and its held action are unavailable after final removal. The extended
runtime observes this contract together with the recorded offscreen and modal
rules. Stock Slint still omits fully clipped buttons from fresh queries.

[Spectrum 2 ActionBar](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ActionBar.tsx) · [React Aria FocusScope](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/focus/FocusScope.tsx) · [Existing provider contract](action-bar-offscreen.md)

## Reproduced before the adapter change

The browser and two native Windows clients kept actual provider and NVDA focus
on the same Copy across an exit sample and its reversal, before invoking it.
Dismissing normally returned focus to Select one. With that origin removed,
Chromium's DOM focused the body and NVDA tracked the document, while the native
host restored Items. In a separate action exit, the original held UI Automation
Invoke delivered exactly one Copy callback on all three clients. Chromium's UIA
and DOM still focused Copy at the post-Invoke sample, while NVDA moved to its
Chromium document object. Both native providers and NVDA moved to After before
removal. The native transfer also reproduced using the same isolated client
without NVDA.

A private diagnostic build recorded a UIA Focus request for the retained Copy
before Click. The pinned winit adapter handled it with the pointer-focus reason.
Slint's pointer path requires a visible focus item, so its search advanced past
the clipped target to After. The normal keyboard focus on the descendant was
still valid as a Flickable-clipped item before the request. The adapter can
preserve that existing focus when the retained ancestor is its target.

## Reproduce on Windows

Use a project-scoped portable NVDA 2026.2 installation and the locked
Playwright Chromium. The shared runner starts a fresh profile with the muted
en-US eSpeak synthesizer, waits for UIA registration, and uses a temporary
desktop. It restores the previous desktop and foreground window. The session
requires that personal NVDA and Narrator processes have exited.
[Isolated reader setup](button-pending-reader.md#reproduce)

Audit the stock archive and build the external `examples/actions` consumer
against its extract. For the extended build, prepare the matching real source
bundle and build the same fixture with the generated Cargo overlay and its
verified target graph. Use Slint 1.19.1 and winit/software. The baseline and
matched candidate bundles both include the Divider placement and Windows
Unicode packet options. [External fixture staging](action-group-tab-entry.md#reproduction) · [Source bundle preparation](extended-workspace.md)

Run each command through `tools/with-desktop.ps1`, passing the options shown to
`tools/button-pending-reader/run-isolated.ps1`. Keep new session directories
under the main checkout's ignored `.project-local` directory. The driver
supplies `--reader` to the existing headed Chromium reference and
`--collection-reader` to the native example.

| Session | Runner arguments in addition to `-ActionBar -NvdaExe <portable-exe> -SessionDir <new-directory>` |
| --- | --- |
| Chromium | `-Mode browser -ReferenceDependencies <locked-reference-directory>` |
| Stock | `-Mode native -NativeExe <stock-actions-exe>` |
| Extended | `-Mode native -NativeExe <extended-actions-exe>` |
| Provider-only control | The extended command with `-ActionBarProviderOnly`. This repeats the UIA sequence without launching NVDA. |

Run `node tools/action-bar-reader/compare.mjs <browser> <stock> <extended>`.
Use `--legacy-extended` for the archived extended baseline. The strict
comparison rejects the baseline's shift to After, a replaced Copy identity on
reversal, and a focus or synth receipt from a different foreground window.

The browser pauses the actual 200 ms transition at 150 ms. The native fixture
samples the live animation around the same point at 36× slowdown. Capture
focus and original handles on entry. Use separate exits for reversal, final
removal with and without the origin, and retained activation. The driver
identifies the browser window by its launched PID and unique title, scopes the
native window to the launched process, and checks the visible foreground HWND
at each command and sample. UIA measures discovery, identity, focus and action
callbacks. The reader probe records actual NVDA focus and the strings submitted
through `pre_synthSpeak`, with a separate check of the focused object's root
HWND. Chrome uses IAccessible for the NVDA observation and UIA for the provider
comparison. The native client uses UIA for both.

## Result after the adapter change

The Windows adapter now ignores a redundant Focus request for a fully clipped
retained node that already contains the keyboard focus. The existing modal
scope check still runs before handling a request. The predicate is Windows
only and applies to the existing retained ActionBar accessibility flag.

| Stage | Chromium 141 | Stock Slint | Extended candidate |
| --- | --- | --- | --- |
| Fully clipped | Fresh Copy has its original ID and is offscreen. UIA and NVDA focus Copy. | Fresh queries omit Copy. UIA focus and NVDA still identify the held Copy. | Fresh Copy has its original ID and is offscreen. UIA and NVDA focus Copy. |
| Reversed | The same Copy regains its shown state and keeps focus. | The original Copy returns to fresh queries and keeps focus. | The same Copy regains its shown state and keeps focus. |
| Final removal | The focus returns to Select one or, with the origin removed, to the document. | The host restores Select one or Items. | The host restores Select one or Items. |
| Held Invoke during another clipped exit | Copy fires once. UIA stays on Copy. NVDA moves to the document in this capture. | Copy fires once. UIA and NVDA move to After. | Copy fires once. UIA and NVDA keep Copy. Final removal restores Items in this scenario. |

The isolated provider-only control also kept Copy focused with the adapter
change and restored Items after removal. Held requests after removal delivered
zero callbacks. Chromium raised `ElementNotAvailableException` and both native
providers raised `ElementNotEnabledException`.

With NVDA 2026.2, each profile submitted Copy and button on initial focus.
Normal removal submitted Select one and button. The native fallback submitted
Items and list. Chromium separately submitted Actions available. The native
host has its own announcement policy. In the clipped Invoke phase the stock
client submitted After and button. The updated extended client submitted
nothing from that phase and submitted Items and list after removal. These
are logged synthesizer submissions at zero volume. Audible speech, physical
input, other readers, AT-SPI reader output and macOS were outside this run.
[Archive and result receipt](../research/action-bar-nvda.json)
