# Collection ActionBar under a modal

Issue [#272](https://github.com/recelilious/chrovelleaf/issues/272) combines the retained collection ActionBar and modal isolation in the same external Cargo workspace. The two native windows share the same process and backend. The host uses the ordinary named `@chrovelleaf` import. The workspace also contains a separate support member to exercise package selection at a virtual root.

## Reference behavior

Spectrum 2 places the collection ActionBar inside the list's clipped viewport and retains it through the exit transition. React Aria's modal overlay hides accessible nodes outside the active scope. A toolbar that is still painting can therefore disappear from provider lookup before the toolbar itself detaches. [Pinned ActionBar](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ActionBar.tsx) · [Pinned Dialog](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Dialog.tsx) · [Pinned React Aria modal overlay](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/overlays/useModalOverlay.ts)

Run the baseline after installing the locked reference dependencies and the pinned Playwright Chromium binary.

~~~sh
node reference/modal-collection-action.mjs <output-directory>
~~~

On Windows run the same command with a fresh output path and the native provider option through the [desktop guard](desktop-tests.md).

~~~powershell
& ./tools/with-desktop.ps1 -Program node -ArgumentList @(
  'reference/modal-collection-action.mjs', '<output-directory>', '--uia'
)
~~~

Pinned Chromium 141.0.7390.37 uses a light, en-US fixture at 700 × 540 CSS pixels and DPR 1 with motion enabled. Each path pauses the actual 200 ms CSS transition at 90 ms. The measured 31.16 CSS pixels of visible toolbar and the original DOM identity establish overlap while the modal has a published AX node. The headful Windows run obtains and invokes a real UIA action before exit, then retains both the open and the exiting handles. After modal activation, fresh lookup cannot see Copy and both held Invoke and SetFocus requests return `ElementNotAvailableException`. The Copy counter stays at one. A separate Chromium popup window still receives its own UIA action. The headless run and the final headful run used explicit close after the sibling action. An earlier headful run closed the modal during the window transfer and still restored the opener. The receipt preserves both observations. Both runs observe focus on the opener after close, expose Copy again only if the toolbar is still retained, and exercise a selection reversal. The headful browser run also checks an old Copy handle after removal. The held DOM pointer attempt uses trusted Chromium input.

## Native fixture

The fixture uses an archived Chrovelleaf library imported from an external application's Slint source. The two provider drivers use the same scenario and read independent Rust callback counters. Each pass invokes an open Copy, begins the real exit, acquires another Copy handle before modal activation, checks fresh lookup and requests Invoke and focus through both held handles under the modal, and invokes both the active modal control and the second window's button. The early-close path restores exposure before removal and reverses the selection back to the shown state. The late-close path lets the toolbar unmount under the modal before closing. Both try a stale action again after removal. The receipt records actual elapsed wall-clock time since the application's first observed exiting state. The fixture slows Slint animations by 128× for asynchronous provider sampling, and requests an extended-runtime sample at or after 145 ms of animation time. The stock comparison samples the covered controls early in the exit. The wait samples and software renderer are functional checks.

For the extended profile follow the [release bundle instructions](extended-workspace.md). Extract the kit and prepare its pinned sources before staging. For stock, unpack the same audited Cargo archive into a separate source directory and stage a second workspace. Pass the directory that contains the unpacked or prepared Chrovelleaf directory as the last argument.

~~~sh
node tools/modal-collection-action/stage.mjs <new-workspace> <source-directory>
~~~

From the external workspace, fetch once for the platform with the overlay config in the extended profile or the ordinary Cargo configuration in the stock profile. For the extended profile, verify the chosen member with the command in the release guide, passing `--package independent-overlay-client`. Build with `cargo build --workspace --offline --locked` and match the feature flags used in verification. Windows uses the default winit backend. For Wayland or XWayland respectively use `--no-default-features --features independent-overlay-client/wayland` or `--no-default-features --features independent-overlay-client/x11`. Keep the two Fedora executables under distinct names.

Invoke the probe through the desktop guard with a new receipt directory. On Windows use `python -B tools/modal-collection-action/check-native.py windows <executable> <new-output-directory> --profile <extended|stock>`. On Fedora use `python3 -B tools/modal-collection-action/check-native.py <wayland|x11> <executable> <new-output-directory> --profile <extended|stock>` through `tools/with-linux.ps1 -Desktop`. The Fedora probe uses a private AT-SPI session and the existing title-checked WSLg foreground path.

The current isolation driver requests immediate Dialog motion in the fixture so the slowed ActionBar remains independently observable across the close. The [close-focus probe](modal-collection-close-focus.md) exercises the ordinary animated Dialog and checks the actual focus callback, foreground window and provider identity separately.

### Stock ActionBar binding

Build the fixture with Chrovelleaf from the revision under test and stock Slint 1.19.1, winit/software. From the repository checkout, run the Windows provider probe against that external executable.

~~~powershell
& ./tools/with-desktop.ps1 -Program python -ArgumentList @(
  '-B', 'tools/modal-collection-action/check-native.py', 'windows',
  '<independent-overlay-client.exe>', '<new-output-directory>', '--profile', 'stock', '--guard-actions'
)
~~~

The probe samples a shown toolbar and two retained exits at 1× with the same 128× animation slowdown. It records discoverable covered nodes and requests Invoke and focus using held Copy and Clear handles. It also tries fresh Invoke and checks both app counters after the requests. The early-close path targets 60 ms of animation time. It checks the button bounds against the collection clip before and after close, then invokes both buttons during the retained exit. The late path samples at 145 ms and keeps the modal open until the toolbar detaches. In a stock Windows run that closed the modal at about 145 ms, fresh lookup still found the retained count after close, while fully clipped Copy and Clear were already absent. Each exit exercises the modal and sibling actions independently. Omit `--guard-actions` and use a fresh output directory to reproduce the unbound stock baseline. The extended checks continue to use `--profile extended` with the prepared runtime. [Host binding](actions.md#actionbar-behind-a-modal)

#### Windows results for the guarded host

The stock Windows 11 x64 winit/software probe passed with the fixture and ActionBar in [6168dbd8](https://github.com/recelilious/chrovelleaf/commit/6168dbd8ac681cc55663b2ae5ab87ad7c3bd6dcf). The staged client used local package sources. Its ActionBar and fixture files matched the reviewed revision byte for byte. The test used UI Automation at scale 1, an instant dialog and 128× slower ActionBar animation.

All six fresh covered Copy and Clear requests returned `ElementNotEnabledException`. Requests through retained handles also left the application counters unchanged. Both modal and sibling actions succeeded in each exit order. All three dismissals restored opener focus. With the dialog closed while the commands were still visible, both commands worked again during exit. The fixed-clock Actions test separately checked pointer, keyboard and unchanged vertical placement.

An initial early-close probe at 145 ms found that stock Slint had already removed both clipped buttons from lookup, leaving the count. The corrected probe closes at 60 ms and checks both button bounds before and after dismissal. The second scenario keeps the modal open through removal. This result does not establish full provider isolation, access to clipped controls, screen-reader speech or behavior on another platform.

## Release inputs

| Input | Identity |
| --- | --- |
| Source revision | `4afdc7c9214517cb6abaaea8842981c584c1fdcb` |
| Cargo archive, 165 members | `d57d3dbb4520e15d6d9bfbecf24e449068bee079ba668a46f92c4075fc240ee7` |
| Extended bundle, 26 members | `034eec86c3afe87cfbb77808630c47e1bf802d89879562f80fb7ccb627fec34e` |
| Prepared tree | `2c06f206954844c4f65870fc09b763d3f102bd5f5f431bbae5d714a7d49bcbeb` |
| Selected Cargo member | `independent-overlay-client` |
| Slint and renderer | 1.19.1, winit/software |

## Results

The extended workspace passed Windows UI Automation and AT-SPI through both WSLg Wayland and XWayland. The provider and application state confirmed the toolbar was still exiting under the modal. The late sample still retained the toolbar under the modal at approximately 145 ms of animation time. Both acquired Copy handles stayed at the same callback count while covered, fresh lookup found none of the toolbar controls, and provider focus stayed inside the modal. The second native window and the active modal each accepted an action on both passes.

| Close order | Extended outcome |
| --- | --- |
| Before toolbar removal | Provider focus returned to the opener. Fresh lookup found both actions and the count. Copy delivered an exit callback, and reversing selection made the shown toolbar actionable again. |
| After toolbar removal | Provider focus returned to the opener, and fresh lookup still found no toolbar controls. The held requests after removal left the Copy count unchanged in both close orders. |

The stock Windows workspace exposed Copy, Clear selection, and the count while the modal was open early in the exit. Each of the two held requests produced one Copy callback. Fresh Invoke produced another. The stock comparison covers the overlap on Windows. The existing standalone result in [#220](https://github.com/recelilious/chrovelleaf/issues/220) records stock clipping separately.

The tested hosts were Windows 11 build 26200 and Fedora 44 on WSL2. The WSLg title matcher accepts the compositor's copy-mode warning prefix and still scopes focus to newly projected fixture windows. The timing is from the slowed probe. Presentation latency, physical Linux desktops, macOS, and screen-reader speech remain untested in this run. [Build and provider receipt](../research/modal-collection-action-4afdc7c.json)
