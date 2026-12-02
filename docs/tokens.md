# Spectrum tokens

The internal Slint global `SpectrumTokens` is exported by
[`ui/generated/tokens.slint`](../ui/generated/tokens.slint). The
[generated mapping](token-mapping.md) records each member's value, source
and context through its alias chain. The shared primitives cover
container backgrounds, neutral text, borders, radius, spacing, bar
thickness, base font sizes and density factors.

## Divider bindings

| Divider input | `SpectrumTokens` members |
| --- | --- |
| Size S, M, L | `divider-thickness-s`, `divider-thickness-m`, `divider-thickness-l` |
| Shape | `corner-radius-full` multiplied by the smaller of the rendered width and height |
| Regular color for S and M | `gray-200-light` or `gray-200-dark` |
| Regular color for L | `gray-800-light` or `gray-800-dark` |
| Static white or black for S and M | `static-overlay-white-200` or `static-overlay-black-200` |
| Static white or black for L | `static-overlay-white-800` or `static-overlay-black-800` |
| Static auto | `static-overlay-prefers-white(backdrop)` selects the white or black member for the same size |

S2 uses the white token's alpha for both static polarities. Explicit
white and black use opposite synthetic backgrounds to force their
polarity. Auto derives polarity from the effective container color in
CIE LCH under D50. Pass the opaque sRGB container color to the helper.
Use `background-base-color-light` or `background-base-color-dark` for
the matching theme's default container. Layered containers can use
their corresponding `background-layer-1-color-*` or
`background-layer-2-color-*` member. For a custom translucent
container, pass its composited color.

Divider's 1, 2 and 4 logical-pixel thicknesses apply at both densities.
The legacy Divider size tokens refer to shared bars. The shared
`bar-thickness-small-mobile` is 5px, while the S2 Divider uses a fixed
4 CSS px. The archive radius alias resolves to a 0.5 multiplier, which
gives the semicircular ends produced by the browser's clamped full
radius. The application handles platform-specific forced colors.

## Regenerate and verify

Run with Node.js and `tar` from the repository root.

```sh
node tools/fetch-upstreams.mjs
node tools/generate-tokens.mjs
node tools/generate-tokens.mjs --check
```

An optional directory argument selects an existing archive cache,
such as a shared cache in a linked worktree. It must hold the
`tokens/` and `s2/` archive subdirectories. Both inputs are
SHA-512 verified against [the upstream lock](../research/upstreams.json)
before any output is written. The generator reads the archives directly.
Generation writes LF text. The check compares all four outputs and
accepts LF and CRLF checkouts. It exits nonzero on missing or changed
output or invalid input.

## Redistribution

The generated global incorporates Apache-2.0 Spectrum token values
and React Spectrum S2 style rules. The crate includes both npm
license texts and the Spectrum design data repository's copyright
notice. The notice is copied from the pinned source revision.
[Spectrum tokens license](../ui/generated/licenses/spectrum-tokens.LICENSE) ·
[React Spectrum S2 license](../ui/generated/licenses/react-spectrum-s2.LICENSE) ·
[Packaged copyright notice](../ui/generated/licenses/spectrum-tokens.COPYRIGHT) ·
[Pinned upstream copyright notice](https://github.com/adobe/spectrum-design-data/blob/a7c33c00c13b543ab75f71e0bd0360a1fed394a3/COPYRIGHT)

The outputs are Slint declarations and source mappings. The generator
requires no npm dependencies. The generated UI has no JavaScript
runtime dependency.
