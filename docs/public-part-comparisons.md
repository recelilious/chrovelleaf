# Public part reference comparisons

This record follows [issue #108](https://github.com/recelilious/chrovelleaf/issues/108) and the source pinned in [upstreams.json](../research/upstreams.json). Each row identifies the public part observed, the property measured and the matching native observation. Supporting composition and model entries are compared through a controlled child or ordered keys.

## Menus and options

Reuse the existing menu consumer and its 640 × 470 CSS/logical px profiles at scale 1, in both themes and both density modes. The browser uses pinned S2, en-US and Arial. The native consumer uses Slint 1.19.1, Arial and the software renderer. Input consists of Playwright page events and directed Slint WindowEvents. Reduced motion keeps the observations at rest. [Menu fixture setup and transport commands](menus-verification.md#reproduce)

| Public part | Observable comparison |
| --- | --- |
| MenuItem | Compare the enabled Edit row's bounds and sampled surface. The observed action key is `edit`. |
| MenuSection | Compare the Tools heading's height and paint sample with the standalone native delegate. |
| PickerItem | Compare the re-opened, selected Maple option with the selected native delegate. Confirm the committed key. |
| PickerSection | Compare the Wood heading and its sample in the two-section Picker. |
| ComboBoxItem | Compare the Maple option while virtually focused after entering `apl` and pressing Down. Confirm the committed key. |
| ComboBoxSection | Compare the Wood heading after filtering to Maple. |
| MenuTrigger | Compare opening at Edit and returning focus to Actions. |
| SubmenuTrigger | Compare the two child destinations and each Escape restoration. |
| ActionMenu | Compare opening the icon trigger, committing Edit and restoring trigger focus. |
| UnavailableMenuItemTrigger | Compare opening the explanation without activating Export. Record the distinct child presentation and dismissal path. |
| Autocomplete | Compare the search field retaining focus while Down highlights Granite and Enter emits its key. |

The native samples render the named item and section exports, including the delegates for Move to and Export. The two contextual trigger traces drive the corresponding active rows through the native menu model. Browser row widths follow their collections, and the part comparison uses the measured row heights. The item probe samples sRGB 4 px inside the leading edge at midheight. Section probes sample the backing pixel 3 px below the top and require more than eight pixels in the center band with a red-channel difference of at least 20. This verifies painted heading content while allowing font rasterization to vary. The raw bounds and separate captures retain geometry and state information. [Menu](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Menu.tsx) · [Picker](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Picker.tsx) · [ComboBox](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ComboBox.tsx) · [ActionMenu](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ActionMenu.tsx) · [Autocomplete](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/exports/Autocomplete.ts)

### Menu results

Run the browser and native capture commands from the menu fixture guide with a fresh output directory. Compare the resulting artifacts against the committed heights and RGBA values with the command below. Expected route states are checked exactly. [Menu capture commands](menus-verification.md#reproduce) · [Height and pixel baseline](../research/menu-parts-comparison.json)

```powershell
node tools/compare-menu-parts.mjs "$artifacts/reference" "$artifacts/windows"
```

Compare each WSLg capture by passing that native output directory as the second argument. Unavailable Export opens the browser help dialog and the native explanatory child menu, emits no command, and dismisses from an outside click at (620, 440). ActionMenu emits `edit` and restores the trigger. Picker and ComboBox each commit `maple`, and the Autocomplete option emits `granite`. The browser reports virtual focus on the option while keeping DOM focus in the input. The native trace compares the corresponding logical option and editor focus.

Chromium 141.0.7390.37 and the native fixtures measured 32 px at fine density and 40 px at coarse density for all sampled rows and headings. The sampled focused-row fill is gray 225 in Chromium and 233 in native light mode, and gray 50 in Chromium and 44 in native dark mode. Selected Picker and heading backing samples matched at gray 255 in light mode and 34 in dark mode. The scoped results passed on Windows 11 build 26200 and Fedora 44 in WSLg Wayland and XWayland with winit/software. Touch input, native accessibility for these parts, macOS and native Linux sessions remain unverified. [WSLg host and compositor measurements](linux-wslg.md#local-evidence)

## Compositions and Collection

Use the existing content consumer and `tools/compare-content.mjs` for the four scheme and density combinations at 640 × 820 logical/CSS px and scale 1. The comparator reads the slot's actual descendants in Chromium and the native slot text and geometry. It compares the exact child strings, requires nonzero height while shown, and compares the hidden state to zero native height. Native `Content` places its children vertically, so its measured height differs from the inline browser children. No platform accessibility status is derived from this probe. [Content fixture and compare commands](content-verification.md#reference-and-windows-comparison) · [Pinned S2 Content, Header, Footer and Keyboard](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Content.tsx)

| Part | Exact visible outcome | Hidden outcome |
| --- | --- | --- |
| Header | Child text is `Content and typography`. | Browser removes the wrapper. Native height is 0 px. |
| Content | Slot is `body`. First child precedes Second child. | Browser removes the wrapper. Native height is 0 px. |
| Footer | Child text is `Read-only summary`. | Browser removes the wrapper. Native height is 0 px. |
| Keyboard | Text is `Ctrl + S`. | The separate hidden shortcut is absent from the browser DOM and has zero native height. |

The height pairs for Header, Content, Footer and Keyboard in order were 24/25, 16/34, 16/17 and 16/17 px in fine profiles and 24/25, 16/40, 16/20 and 16/20 px in coarse profiles. Pairs give Chromium first and native second. The text, order and hidden-state assertions passed on Windows and both WSLg protocols. The native fixture requests Arial and Georgia on Windows and DejaVu Sans and DejaVu Serif on Fedora. [Content platform profiles](content-verification.md#differences-and-platform-evidence)

Use the collection consumer and `reference/collections-compare.mjs` to check the same six-row model in both themes at scale 1. The comparator reads Chromium's realized key/index pairs from children produced by the public `Collection` and checks every one against the native model bound through `Collection.rows`. It also compares child focus and selection keys. This measures model and child outcomes. [Collection fixture and compare commands](collections.md#comparison) · [Pinned S2 Collection re-export](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/exports/ActionMenu.ts#L11)

| Mutation | Ordered keys | Focus | Selected keys |
| --- | --- | --- | --- |
| Select Alpha and Charlie | a, b, c, d, e, f | c | a, c |
| Move Charlie to the first position | c, a, b, d, e, f | c | a, c |
| Remove Charlie | a, b, d, e, f | a | a |

The collection key, focus and selection checks passed in both themes on Windows and on both WSLg protocols. The Fedora smoke command confirmed the Wayland socket and a committed shared-memory frame, and an IsViewable window on the XWayland server. The comparison exercised a six-row model through the fixture's ListView consumer. [Collection platform profiles](collections.md#wslg-evidence)

## Action and selection groups

Run the action family capture and use `tools/compare-action-parts.mjs` with its `browser.json` and the native output directories. The pinned Chromium fixture uses a 1000 × 680 CSS px viewport, DPR 2, Arial, fine input and both themes. The native fixtures use directed WindowEvents and the same keyed sample children. The existing pixel comparator also passed all 132 probes across the three native targets. [Action capture commands and platform profiles](actions.md#external-example-and-verification)

| Part | Compared result |
| --- | --- |
| ActionButtonGroup | Tab enters First. Two Right events leave focus on Last, skipping the disabled middle item. Tab exits and Shift+Tab returns to Last. In horizontal RTL, Left from First reaches Last. |
| ToggleButtonGroup | The three clicks produce selected keys One, One and Two, then Two. |
| SegmentedControlItem | Space on More items commits `many` and emits one selection event. The existing segment indicator probe covers the selected item. |

Capture selection behavior with `node reference/selection.mjs --behavior-only --output=<browser-directory>`. Build the selection example and run `--verify <native-tsv>` in each protocol with scale 1. Pass the browser directory and each TSV to `node tools/compare-selection-parts.mjs`. The browser uses its 1600 × 1040, DPR 1 and Arial profile. The standard sequences use LTR with the horizontal CheckboxGroup and vertical RadioGroup. The separate read-only RadioGroup sequence crosses LTR and RTL with both orientations. [Selection capture and platform profiles](selection-verification.md#observed-on-2026-12-02) · [Pinned CheckboxGroup](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/CheckboxGroup.tsx) · [Pinned RadioGroup](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/RadioGroup.tsx)

| Part | Compared result |
| --- | --- |
| CheckboxGroup | Tab and Space activate A then C across disabled B, producing `[a]` then `[a,c]`. |
| RadioGroup | Entry focuses A. Right, Down, Up, Left and Up focus C, D, C, A and D. Returning with a selection or entering backwards without one focuses D. With D initially selected and focused, Down in read-only mode shifts focus to A and keeps D selected in all four direction and orientation combinations. |

The five parts passed on Windows and both WSLg protocols. This evidence covers the listed states and inputs.

## Color field

The color family comparator requires each named ColorField transition in the enabled light, dark and RTL profiles. Hex carry yields `#000100`. Enter expands shorthand to `#AA33FF`, and blurring the incomplete edit restores `#AA33FF`. The saturation edit commits `72 %` with a nonbreaking space. The verifier uses the pinned browser manifest and compares the native values exactly. The disabled profile omits these edit sequences. The comparison used a fresh Chromium capture and the existing Windows, Wayland and XWayland native captures. [Color capture commands and profiles](colors-verification.md#reproduce) · [Pinned S2 ColorField](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ColorField.tsx)

## Form

Run the existing text-fields browser and native capture at 800 × 680 logical px, scale 2, Arial and en-US in both themes. For the native WSLg Wayland profile append `--frameless` after the output directory. Use `node tools/compare-form.mjs <browser-directory> <native-directory> [...]` to compare the Form traces independently of the text-field pixel checks. The browser uses a dedicated Playwright page, and the native fixture directs WindowEvents to its own window. [Text-field capture commands](text-fields-verification.md) · [Pinned S2 Form](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Form.tsx)

Enter with an empty title marks the field invalid, retains focus on it and prevents submission. After a title is entered, Enter and one repeated keydown emit two payloads with identical ordering. The four entries are `title` = `Alpha Beta Beta`, `notes` = `First line\nSecond line`, `query` = `maps` and another `title` = `original`. Reset clears the title and restores `maps`. The paired assertions passed on Windows and both WSLg protocols.

## Side navigation, table and tree parts

Use the existing navigation capture and `tools/compare-navigation.mjs`. The narrow fine-input comparison uses 640 × 560 logical px, scale 1, Arial, en-US and the light scheme. In the named SideNavSection, the heading and children appear in the order Standalone parts, Content, Activity, Auxiliary item. One click on SideNavItemLink produces the callback sequence `["#activity"]` in both renderers. The native report records each invocation at the link's `navigate` handler. A Windows run with a second directed click recorded two invocations, and the comparison rejected the trace against the one-click reference. Each link is 32 px high. [Navigation capture and platform profiles](navigation-verification.md) · [Pinned S2 SideNav parts](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/SideNav.tsx)

Run the table and tree captures and `reference/tables-compare.mjs`. The part probes use a 740 × 470 logical px viewport, scale 1, Arial, en-US, fine input and the light scheme. The browser table footer and standalone native TableFooter each contain a 40 px-high cell with the Summary label. The browser reports the cell's rendered text, and the native sample reports the cell's bound text. Each renderer captures the cell with and without that label at fixed bounds. The verifier requires at least eight cell pixels to change by 32 or more in an RGB channel. Substituting the empty screenshot for the labelled screenshot caused the comparison to fail. [Table and tree fixture commands](tables-verification.md) · [Pinned S2 TableFooter](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/TableView.tsx#L2309)

The TreeViewLoadMoreItem check captures the pending spinner or loading text, accepts zero work while pending, then accepts one request and observes a replacement child named Loaded item. The browser sentinel still calls its host while pending, and the fixture's host declines it. The native model suppresses the pending callback. The side navigation, table footer and tree loader comparisons passed on Windows and both WSLg protocols. [Pinned S2 TreeViewLoadMoreItem](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/TreeView.tsx#L722)

## Skeleton collection

Run `node reference/identity-capture.mjs <browser-directory> --collection-only` and the native identity capture at 740 × 550 logical px, scale 2, en-US and reduced motion. Compare the browser directory and one or more native directories with `node tools/compare-skeleton-collection.mjs`. The pending visual samples represent the public SkeletonCollection through a host CardView in Chromium and a host-supplied placeholder model in Slint. The corresponding host child is an action labelled Loaded action. [Identity capture and platform profiles](identity-verification.md#windows-native-captures-and-ui-automation) · [Pinned S2 SkeletonCollection](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/SkeletonCollection.tsx)

While pending, the child is excluded from keyboard traversal and a pointer click emits zero activations. Chromium focuses the surrounding grid and the native fixture reaches the next control. After replacement, Tab enters the action and one pointer click emits one activation. The controlled child outcome matched on Windows and both WSLg protocols. The screenshots preserve the different placeholder geometry.
