# Selection controls

The `@chrovelleaf` entry exports `Checkbox`, `CheckboxGroup`, `Switch`, `Radio`, `RadioGroup`, `SelectionOption` and `SelectionOrientation`. These controls use logical pixels and the application owns windowing. The references are `@react-spectrum/s2` 1.8.2 at `064154814f6de5cd96968947b982431f8e6ff605`, `@adobe/spectrum-tokens` 15.9.1, and the React Aria versions in `reference/package-lock.json`.

## Public API

Inside a composite that owns keyboard input, a grouped indicator with `group-option: true` and `tab-stop: false` can use `delegated-focus` and `delegated-press` for paint. Both default to false. The press is visible only during delegated focus. These inputs leave event handling and focus traversal with the parent. [ListView example](collections.md#which-part-of-the-row-has-focus)

| Export | Selection properties and operations | Defaults |
| --- | --- | --- |
| Checkbox | In-out `checked`, independent input `mixed`, `toggled(bool)`, `focused`, `focus()` | Both false |
| Switch | In-out `checked`, `toggled(bool)`, `focused`, `focus()` | Off |
| Radio | In-out `checked`, `toggled(bool)`, `focused`, `focus()`. Activation selects the radio. Use RadioGroup for exclusivity and arrow navigation. | Unselected |
| CheckboxGroup | `options: [SelectionOption]`, in-out `checked-values: [string]`, `changed([string])` | Empty options and checked values |
| RadioGroup | `options: [SelectionOption]`, in-out `selected-value: string`, `changed(string)`, out `focused-value: string` | Empty options and selected value |

Controls have `label`, `accessible-label`, `description`, `error-message`, `enabled` (true), `read-only`, `required`, `invalid`, `emphasized`, `right-to-left` (all false), and `size: ControlSize` (m). Dark appearance, coarse input, font and reduced motion default to `ChrovelleafTheme`. Groups take `orientation: SelectionOrientation` (vertical) and propagate their settings to each item. An invalid control displays its error when provided, with description as the fallback. Consumers with a hidden visible label supply `accessible-label`.

`SelectionOption` has `key`, `label`, `accessible-label`, `description`, `disabled` and `mixed` (checkbox rows). Use unique nonempty keys in the options and checked values. Empty string means no radio selection. The groups declare their items as a model so values and focus follow keys across reordered rows. Checked values retain selection order, including checked keys outside the current model. Supply a Slint array literal or a mutable Rust model such as `VecModel<SharedString>` for `checked-values`. User edits mutate that model before emitting `changed`. A missing or disabled radio selection retains the host value and leaves the group without a Tab stop until the selection becomes available, the host clears it, or the user selects another item by pointer.

## Input and event order

- Checkbox and Switch commit on Space release, pointer release inside the activating row, or the accessibility default action. Enter leaves both values unchanged. Space repeat holds the press and commits once. Press outside, release outside, loss of focus while holding Space, and disabling or changing to read-only before commit cancel that activation. A successful action first updates the in-out value, then emits the committed value once. Host assignments emit no callback.
- The mixed Checkbox mark takes precedence over the checked mark. In the controlled Chromium trace, starting at `checked=false, mixed=true`, Enter and Space down leave both values intact. Space up changes checked to true with mixed still true. A subsequent label click changes checked to false with mixed still true. Clearing mixed explicitly changes its presentation with no selection event.
- CheckboxGroup uses individual Tab stops, skips disabled options and leaves arrow keys to the host. Check or uncheck changes the stable key in the checked values before the group callback.
- Radio accepts Space and Enter. Selection is idempotent. A selected enabled radio is the group's Tab stop. Without a selection, forward and reverse traversal enter at the first and last enabled rows respectively. While an unselected item is focused, Tab and Shift+Tab leave the group. All four arrows move and select, wrap, skip disabled items and allow repeated key-downs. Left and Right reverse in horizontal RTL. Up and Down retain their direction, and horizontal keys in a vertical group retain their LTR direction. Home and End are left to the host. Arrow movement transfers focus before the value is committed and the callback is emitted. Read-only groups still move keyboard focus on arrows.
- Pointer activation is shared by the indicator and its label. A pointer selection keeps keyboard focus on the item without a keyboard focus ring. Keyboard and programmatic focus show the ring independently of hover. Disabled options leave the focus chain. Read-only values do not commit user changes.
- Wrapped labels expand the activating row and keep the indicator aligned to the first line. Group captions, descriptions and validation messages also wrap at constrained widths. Subordinate help stays outside the activating row. [Complete-row verification](selection-rows.md)

## Visual source

| Controls | Pinned source and measured conditions |
| --- | --- |
| Checkbox | `src/Checkbox.tsx` field, wrapper, box and iconStyles. React Aria `dist/private/checkbox/useCheckbox.mjs` and `dist/private/toggle/useToggle.mjs` supply behavior. Compare all four indicator sizes and mixed with both Boolean values in the interaction trace. |
| Switch | `src/Switch.tsx` field, track, handle and transformStyle. React Aria `dist/private/switch/useSwitch.mjs` supplies behavior. Fine-pointer M uses a 26 × 16 track with an 8 px off thumb and a 10 px on thumb. Compare both directions and change the value again before the thumb settles. |
| Radio and RadioGroup | `src/RadioGroup.tsx` wrapper, circle and form context. React Aria `dist/private/radio/useRadio.mjs` and `useRadioGroup.mjs` supply behavior. Compare both orientations, reverse entry, disabled skips and RTL. Selected radio center uses a 4 px diameter at the default page baseline. |
| CheckboxGroup | `src/CheckboxGroup.tsx` field, flex layout and CheckboxContext. React Aria `dist/private/checkbox/useCheckboxGroup.mjs` and `useCheckboxGroupItem.mjs` supply behavior. Compare individual keyboard selection and test reordering against the same checked values. Group columns use a 16 px gap with vertical spacing from the field height. |
| Shared | `src/style-utils.ts` controlSize, controlFont and controlBorderRadius, `src/CenterBaseline.tsx`, `src/pressScale.ts`, `style/index.ts` focusRing, and `style/spectrum-theme.ts` interaction colors, typography and transitions. Compare S/M/L/XL in light and dark at 100%, fine input, Arial, and unforced colors. The base mark heights are 14/16/18/20 px. The ring is 2 px wide and 2 px from the mark. Press uses perspective scale, with a 24 px minimum perspective and 2 px depth. The CSS default transition is 150 ms with cubic-bezier(0.45, 0, 0.4, 1). |

Changing Switch `checked` transitions the thumb offset and perspective together. In the pinned Chromium transform timeline, the forward span is 150 ms. Returning to the prior state after 50 ms reverses in 40.934 ms, and interrupting after 100 ms gives 128.572 ms. The reversal starts from the displayed frame and applies the same curve over the shortened span. These results hold for both initial checked values, both directions and both browser motion preferences in the reference fixture. Native reduced motion snaps to the new endpoint. The Chromium values were measured by seeking the actual CSS transition timeline. [Pinned Switch transform](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Switch.tsx) · [Recorded timeline](https://github.com/recelilious/chrovelleaf/blob/9223d7fcf963c1ef3c0d41fcfa8d554efe77ebf3/reference/selection-motion.tsv)

The thumb also scales during a press. Dragging out of the activating row while the pointer is held reverses the scale from its current frame. Re-entering resumes the press from the displayed width. Releasing outside preserves `checked`, and turning on native reduced motion snaps to the current interaction endpoint. [Live press verification](https://github.com/recelilious/chrovelleaf/blob/9223d7fcf963c1ef3c0d41fcfa8d554efe77ebf3/docs/switch-live-reversal.md)

`tools/generate-selection-tokens.mjs` verifies both npm archive digests before reading them. The generated neutral, disabled and surface colors use gray-800, gray-900, gray-400 and gray-25 from `src/color-palette.json`. Emphasis uses accent-900/1000 from `src/semantic-color-palette.json`. Error and focus colors resolve through `src/color-aliases.json`. Typography uses desktop `font-size-{50,75,100,200,300}` from `src/typography.json`, and coarse density comes from `page.css`. The geometry, help icon sizes, press depth and transition rows are read from the S2 files in the table and `src/Field.tsx`.

Checkbox checks and dashes, required group markers and alert triangles use the shared artwork paths. Their original source pins, modifications and Apache-2.0 redistribution notices are recorded in the artwork contract. [Artwork contract](artwork-contract.md) · [Sources](https://github.com/recelilious/chrovelleaf/blob/9223d7fcf963c1ef3c0d41fcfa8d554efe77ebf3/research/artwork-sources.json) · [Notices](../ui/generated/licenses/spectrum-artwork.NOTICE)

## System palette

Follow the effective `ChrovelleafTheme` roles described in [host preferences](preferences.md). Check the pinned S2 source files below against Chromium's computed styles **and pixels**. Several shape layers use `forced-color-adjust: none`, while text and outlines can inherit browser adjustments. Two roles with identical RGB in the browser still need separate tests with distinct injected colors.

| Layer | Pinned source and expected paint |
| --- | --- |
| Checkbox and CheckboxGroup | `src/Checkbox.tsx` and `src/CheckboxGroup.tsx`. An empty box has a Background fill (Canvas in the host palette) and ButtonBorder edge. Checked and mixed boxes share a selected fill and a transparent border. Use Highlight for selection, Mark for invalid paint and GrayText for disabled paint in the affected layer. Check the tick and mixed dash against HighlightText. |
| Radio and RadioGroup | `src/RadioGroup.tsx`. Compare the unselected ButtonBorder and selected Highlight ring, including Mark for invalid and GrayText for disabled. The source retains a gray-25 center. Preserve the selected border width. |
| Switch | `src/Switch.tsx`. Check the off-state border against ButtonBorder and the on-state fill against Highlight. Verify disabled GrayText separately. Sample the gray-25 track or thumb and the off-state handle independently. Keep the measured press scale and travel. |
| Labels, focus and help | Inspect each row with `src/Field.tsx` and the shared focus styles. Check group captions, visible labels, disabled text, validation messages, focus outlines and wrapped lines on both schemes. |

For each state, apply a complete system palette ahead of the regular styles. A required role with zero alpha is unavailable. Keep a visible ordinary control when data is missing. Exercise no palette, single missing roles, restoration and deactivation during a transition. Keep selection, focus, bounds, motion phase, accessible descriptions and callback counts stable through palette changes.

The [comparison task](https://github.com/recelilious/chrovelleaf/issues/369) covers fine and coarse input, all sizes, both directions, emphasis, invalid and disabled combinations, read-only controls, pointer and keyboard input, reduced motion and an ordinary-mode regression. Report emulated and injected colors separately from operating-system observations.

See [system palette verification](https://github.com/recelilious/chrovelleaf/blob/9223d7fcf963c1ef3c0d41fcfa8d554efe77ebf3/docs/selection-system-palette.md) for the browser and native fixtures and missing-role behavior.

## Accessibility

Each input owns one accessible Checkbox, Switch or RadioButton. A group owns a named Groupbox or RadioGroup, with named inputs as children. The visual labels and shapes do not create additional interactive nodes. The semantic node conveys enabled, checked and read-only states and a description when supplied. Slint 1.19.1 exposes Boolean checked state only. A mixed checkbox publishes its Boolean value with “Mixed” added to its accessible description. Required and invalid information is represented in accessible description text because the Slint component API cannot set dedicated native states for them. The accessibility default action uses the same commit guard as keyboard and pointer.

A checkbox or radio group exposes its visible help or error through the group description. Each option exposes that text after its own description when both are present. The full host-supplied group label remains its accessible name.

The isolated Chromium fixture uses the existing reference lock. It records actual focus, changes, accessibility snapshots and computed geometry. Its Playwright input remains inside Chromium. See the commands and results in the [selection verification record](https://github.com/recelilious/chrovelleaf/blob/9223d7fcf963c1ef3c0d41fcfa8d554efe77ebf3/docs/selection-verification.md).
