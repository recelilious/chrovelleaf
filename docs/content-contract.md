# Content and provider contract

The public entry point exports CenterBaseline, Content, Footer, Header, Heading, Keyboard, LabeledValue, Text, and Provider. Import Text as `SpectrumText` when the file also uses Slint's built-in Text. Spectrum 2 1.8.2 and Spectrum Tokens 15.9.1 are pinned in [the upstream lock](https://github.com/recelilious/chrovelleaf/blob/main/research/upstreams.json). References to React Aria Components (RAC) use 1.22.1 from the reference lock.

| Control | Pinned source | Public native contract and acceptance case |
| --- | --- | --- |
| Content | S2 `src/Content.tsx`, Content and ContentContext | A transparent vertical layout container for child items in declaration order with `content-padding` and `spacing`. `slot` is a string for the host's composition and `hidden` defaults to false. The slot has no accessible node of its own. Place two children and toggle the slot. |
| Header | S2 `src/Content.tsx`, Header; RAC `dist/private/Header.mjs` | Same composition with a banner role. The host sets `accessible-role: none` in nested section or widget contexts where HTML has generic semantics. Verify a named banner, a nested generic header and visibility. |
| Footer | S2 `src/Content.tsx`, Footer | Same as Header with the content-info landmark for the application footer. Verify a named content-info landmark, nested generic footer and visibility. |
| Heading | S2 `src/Content.tsx`, Heading; RAC `dist/private/Heading.mjs` | Takes the same text inputs as Text plus `level` (default 3, normalized to the HTML range 1–6). Default bold typography uses the browser's unstyled heading proportions against the scoped base font. Host slots can bind their own font metrics. Native accessibility exposes the text as a label. Slint 1.19.1 has no heading role or heading-level property. Compare levels 1–6 and explicit type overrides. |
| Text | S2 `src/Content.tsx`, Text and TextContext; RAC `dist/private/Text.mjs`; S2 `src/Skeleton.tsx` | Takes text, slot, hidden, scoped settings, and font size, family, weight, italic, foreground, line-height factor, wrap, overflow and alignment. Default word wrapping preserves newline separators. Use `wrap: no-wrap; overflow: elide;` on a constrained width for a single-line truncation. The accessible label keeps the full copy. The `skeleton` state preserves text measurement and uses a static placeholder with no accessible name. Per-line placeholder cloning and the 2 s synchronized shimmer belong to the separate Skeleton family. |
| Keyboard | S2 `src/Content.tsx`, Keyboard; RAC `dist/private/Keyboard.mjs` | Takes the same text inputs as Text. The scoped or explicit font takes priority, otherwise Keyboard requests the renderer's monospace family. Render as an accessible label. It does not register hotkeys. Check an explicit font and hidden state. |
| LabeledValue | S2 `src/LabeledValue.tsx`, `src/style-utils.ts`, `src/Field.tsx`, `dist/private/LabeledValue.css`, `dist/private/Field.css` | Non-editable label and value with `size: ControlSize` (m), `label-position` (top) and `label-align` (start). Leading and trailing placement follow the scoped direction. A top label adds the source field gap, which collapses when the label is empty. `in-form` supplies the reference minimum control height. Render the label and value separately in reading order, with no editable node. `value` accepts a host-formatted string including an empty string. Select `value-format: number` to display `number-value` through the pure `format-number(locale, value)` callback. Its built-in fallback is Slint's invariant scalar formatting. Bind a host locale formatter or preformat date/time, lists, ranges, and custom Intl-equivalent options before supplying `value`. Check all sizes/densities, both placements, direction, empty label, locale callback and formatted strings. Shared Form column alignment is owned by the Form host. |
| CenterBaseline | S2 `src/CenterBaseline.tsx`, CenterBaseline and centerBaselineBefore | A vertical centering wrapper for a graphic or a child layout. Supply the adjacent first line's height as `line-height`. The child is centered within a row at least that tall. The host may supply `baseline-offset` (ascent from the top of the reference line) and place siblings using the output `baseline`. Slint has no public first-baseline metric or baseline layout alignment. Compare centered graphics in two font metrics and a graphic taller than the line. |
| Provider | S2 `src/Provider.tsx`, Provider and ProviderInner; `page.css`; `src/Fonts.tsx`; React Aria 3.53.1 `I18nProvider` and `openLink` | A vertical child layout with `settings` output. Override `dark`, `locale`, `direction`, `coarse-input`, `reduced-motion`, and `font-family`, and bind `parent-settings` on a nested Provider. Default values use ChrovelleafTheme for scheme, font, density and motion, and en-US/LTR as a host-overridable locale fallback. `surface` defaults to transparent and preserves the supplied parent backdrop. Base, layer-1 and layer-2 resolve against its own scheme. Bind a child's settings to this provider or pass `settings.backdrop` to a static-color control. `navigate(path)` invokes the host's `navigation-requested(path)` callback. A nested scope forwards to the parent when the host wires that callback. Navigation, link rewriting, modifiers and OS opening remain host responsibilities. Check two siblings with nested scheme and locale, every surface, live setting changes and callback routing. |

Text and slots have no focus stops, pointer or keyboard action, or callback on a property update. Slint composes one insertion point per wrapper and the host places slots explicitly. Slot names are metadata, since Slint has no DOM slot lookup or automatic context. When exact removal is needed (including parent layout spacing and the focus of arbitrary descendants), use `if !hidden: Content { ... }` at the owner so the branch is unmounted. Provider settings have lexical bindings and never mutate the global defaults. Hosts set locale and direction together from their OS preferences. Font selection uses the host-installed font and native fallback, without redistributing or loading Adobe fonts.

The paired fixtures use the same text and local font where available, compare the reference DOM and accessibility tree with Slint geometry and semantics, and sample opaque surface and graphic pixels. Measurements list renderer, DPI, font and platform. Heading levels in platform accessibility, exact browser line-box metrics and OS font rasterization are tracked separately from the native text values.

## Use content in a Slint application

Register the library as shown in the [build guide](build.md). Bind the output
of a Provider to the settings of its children, and pass the same output to
`parent-settings` on nested Providers.

```slint
import { Heading, LabeledValue, Provider, Text as SpectrumText } from "@chrovelleaf";

summary := Provider {
    surface: base;
    locale: "en-AU";
    content-padding: 12px;

    Heading { text: "Order summary"; level: 2; settings: summary.settings; }
    SpectrumText { text: "Ready to review"; settings: summary.settings; }
    LabeledValue { label: "Total"; value: "$42.00"; settings: summary.settings; }
}
```

The standalone example shows nested locale and theme settings, wrapping and
elision, and host number formatting. [Standalone content example](https://github.com/recelilious/chrovelleaf/tree/main/examples/content-consumer)

The project records token derivation and the scope of each platform test.
[Generated token mapping](https://github.com/recelilious/chrovelleaf/blob/main/docs/content-tokens.md) ·
[Verification and platform differences](https://github.com/recelilious/chrovelleaf/blob/main/docs/content-verification.md)

## Inline child flow

The default Content, Header and Footer keep their vertical layout. Use the
supplemental `InlineContent` layout inside a slot when sibling boxes should
share a row and continue on the next row at the available width. Its default
spacing is zero and its rows start at the top and leading edge. Pass the
provider's direction through `direction` for RTL. The surrounding slot owns
visibility, padding and accessibility landmarks.

S2 Content renders a div with the surrounding or supplied CSS. Its Text
delegate renders a span by default, so adjacent text fragments can share a line
and can split inside a span. The native helper wraps whole child boxes and
leaves each text control's word wrapping to Slint. Use `InlineText` for a text
box whose height follows its allocated width. It uses the same theme font,
size and foreground defaults as Text. The existing Text wrapper continues
to serve block composition, including hidden and skeleton states. A single
text box gives Slint control of word breaks across the whole string.
Explicit block stacking continues to use direct children of Content. [S2 Content source](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Content.tsx) · [React Aria Text delegate](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria-components/src/Text.tsx)

```slint
import { Content, InlineContent, InlineText } from "@chrovelleaf";

Content {
    width: 110px;
    InlineContent {
        InlineText { text: "First child"; }
        InlineText { text: "Second child"; }
    }
}
```
