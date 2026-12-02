# Selection controls

The `@chrovelleaf` entry exports `Checkbox`, `CheckboxGroup`, `Switch`, `Radio`, `RadioGroup`, `SelectionOption` and `SelectionOrientation`. These controls use logical pixels and the application owns windowing. The references are `@react-spectrum/s2` 1.8.2 at `064154814f6de5cd96968947b982431f8e6ff605`, `@adobe/spectrum-tokens` 15.9.1, and the React Aria versions in `reference/package-lock.json`.

## Public API

| Export | Selection properties and operations | Defaults |
| --- | --- | --- |
| Checkbox | In-out `checked`, independent input `mixed`, `toggled(bool)`, `focus()` | Both false |
| Switch | In-out `checked`, `toggled(bool)`, `focus()` | Off |
| Radio | In-out `checked`, `toggled(bool)`, `focus()`. Activation requests the checked state. Use RadioGroup for exclusivity and arrow navigation. | Unselected |
| CheckboxGroup | `options: [SelectionOption]`, in-out `checked-values: [string]`, `changed([string])` | Empty options and checked values |
| RadioGroup | `options: [SelectionOption]`, in-out `selected-value: string`, `changed(string)` | Empty options and selected value |

Controls have `label`, `accessible-label`, `description`, `error-message`, `enabled` (true), `read-only`, `required`, `invalid`, `emphasized`, `right-to-left` (all false), and `size: ControlSize` (m). Dark appearance, coarse input, font and reduced motion default to `ChrovelleafTheme`. Groups take `orientation: SelectionOrientation` (vertical) and propagate their settings to each item. An invalid control displays its error when provided, with description as the fallback. Consumers with a hidden visible label supply `accessible-label`.

`SelectionOption` has `key`, `label`, `accessible-label`, `description`, `disabled` and `mixed` (checkbox rows). Use unique nonempty keys. Empty string means no radio selection. The groups declare their items as a model so values and focus follow keys across reordered rows. Checked values retain selection order, including checked keys outside the current model. A missing or disabled radio selection remains the host value and entry can fall back to an enabled item.

## Input and event order

- Checkbox and Switch commit on Space release, pointer release inside the activating row, or the accessibility default action. Enter leaves both values unchanged. Space repeat holds the press and commits once. Press outside, release outside, loss of focus while holding Space, and disabling or changing to read-only before commit cancel that activation. A successful action first updates the in-out value, then emits the committed value once. Host assignments emit no callback.
- The mixed Checkbox mark and accessibility state take precedence over its Boolean presentation. In the controlled Chromium trace, starting at `checked=false, mixed=true`, Enter and Space down leave both values intact. Space up changes checked to true with mixed still true. A subsequent label click changes checked to false with mixed still true. Clearing mixed explicitly changes its presentation with no selection event.
- CheckboxGroup uses individual Tab stops, skips disabled options and leaves arrow keys to the host. Check or uncheck changes the stable key in the checked values before the group callback.
- Radio accepts Space and Enter. Selection is idempotent. A selected enabled radio is the group's Tab stop. Without a selection, forward and reverse traversal enter at the first and last enabled rows respectively. While an unselected item is focused, Tab and Shift+Tab leave the group. All four arrows move and select, wrap, skip disabled items and allow repeated key-downs. Left and Right reverse in horizontal RTL. Up and Down retain their direction, and horizontal keys in a vertical group retain their LTR direction. Home and End are left to the host. Arrow movement transfers focus before the value is committed and the callback is emitted.
- Pointer activation is shared by the indicator and its label. A pointer selection keeps keyboard focus on the item without a keyboard focus ring. Keyboard and programmatic focus show the ring independently of hover. Disabled options leave the focus chain. Read-only values do not commit user changes.

## Visual source

| Controls | Pinned source and measured conditions |
| --- | --- |
| Checkbox | `src/Checkbox.tsx` field, wrapper, box and iconStyles; React Aria `dist/private/checkbox/useCheckbox.mjs` and `dist/private/toggle/useToggle.mjs`. Measure with and without a label, including mixed with either Boolean value. |
| Switch | `src/Switch.tsx` field, track, handle and transformStyle; React Aria `dist/private/switch/useSwitch.mjs`. Fine-pointer M uses a 26 × 16 track with an 8 px off thumb and a 10 px on thumb. Compare both directions and change the value again before the thumb settles. |
| Radio and RadioGroup | `src/RadioGroup.tsx` wrapper, circle and form context; React Aria `dist/private/radio/useRadio.mjs` and `useRadioGroup.mjs`. Compare one column and a wrapped row, reverse entry, disabled skips and RTL. Selected radio center uses a 4 px diameter at the default page baseline. |
| CheckboxGroup | `src/CheckboxGroup.tsx` field, flex layout and CheckboxContext; React Aria `dist/private/checkbox/useCheckboxGroup.mjs` and `useCheckboxGroupItem.mjs`. Compare option label clicks and keyboard selection, horizontal 16 px gap, vertical field gap, and group help and invalid propagation. |
| Shared | `src/style-utils.ts` controlSize, controlFont and controlBorderRadius; `src/CenterBaseline.tsx`; `src/pressScale.ts`; `style/index.ts` focusRing; `style/spectrum-theme.ts` interaction colors, typography and transitions. Compare S/M/L/XL in light and dark at 100%, fine input, Arial, and unforced colors. The base mark heights are 14/16/18/20 px. The ring is 2 px wide and 2 px from the mark. Press uses perspective scale, with a 24 px minimum perspective and 2 px depth. The CSS default transition is 150 ms with cubic-bezier(0.45, 0, 0.4, 1). |

## Accessibility

Each input owns one accessible Checkbox, Switch or RadioButton. A group owns a named Groupbox or RadioGroup, with named inputs as children. The visual labels and shapes do not create additional interactive nodes. The semantic node conveys enabled, checked and read-only states and a description when supplied. Slint 1.19.1 exposes Boolean checked state only. A mixed checkbox publishes its Boolean value with “Mixed” added to its accessible description. Required and invalid information is represented in accessible description text because the Slint component API cannot set dedicated native states for them. The accessibility default action uses the same commit guard as keyboard and pointer.

The isolated Chromium fixture is run with `node reference/selection.mjs` after installing `reference/package-lock.json`. It records actual focus, changes and geometry from the pinned packages; it uses Playwright events within the browser and does not control desktop input. Native verification and limitations are recorded alongside the fixture commands.
