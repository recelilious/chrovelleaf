# Native API and verification contract

An application imports named Slint widgets from `@chrovelleaf`. The Cargo package exposes `chrovelleaf::library_paths()` to supply the named library path to `slint_build::CompilerConfiguration::with_library_paths`. The entry file is `ui/chrovelleaf.slint`. Keep the library independent of a top-level Window, event loop and backend selection. The first consumer pins Slint 1.19.1 and selects winit, software rendering, system fonts and accessibility. The application owns event-loop startup.

Use PascalCase component and enum names, kebab-case Slint properties and verb callbacks. Bind host-controlled values through in or in-out properties. Expose semantic changes and activation after a committed user action. Properties set by the host must update presentation without emitting a duplicate user action. Native widgets use logical pixels. The host provides theme, density, locale, font and reduced-motion settings. Respect system settings through the host integration. Make the accessible node expose the same name, role, value, disabled state and supported operations as the corresponding reference element. Document gaps in platform adapter support.

## First control

`Divider` exposes `size: DividerSize` (s, m, l), `orientation: DividerOrientation` (horizontal, vertical), `static-color: StaticColor` (none, white, black, auto) and `dark: bool` (default false). Default size is m, orientation horizontal. Stretch on the major axis. Use a 1, 2 or 4 logical-pixel minor axis with semicircular ends. Map regular S/M and L to the generated equivalents of gray-200 and gray-800. Resolve static colors against their upstream overlay palette and auto context. Compare both themes. The separator has no press, focus or animation. Verify role/orientation support at the native accessibility adapter. The tokens leaf owns `ui/generated/tokens.slint` and its mapping. The consumer leaf owns the entry point until integration.

## Control changes

For auto static color, accept an effective `container-color: color` defaulting to the theme surface. Convert sRGB to D50 Lab lightness for the upstream 49.44 threshold. This also permits a host to bind the actual painted surface under an overlay. See [platform observations](https://github.com/recelilious/chrovelleaf/blob/9223d7fcf963c1ef3c0d41fcfa8d554efe77ebf3/docs/platform-gaps.md) for the native separator role limitation and its acceptance impact.

For an absolutely positioned Divider in the prepared workspace, the omitted
major extent follows the parent and the omitted minor extent follows the size
token. Supply the minor extent explicitly when positioning the stock Divider
directly. An explicit minor extent controls the bounds and the stroke stays
centered at its size-defined thickness. In a layout, the major axis stretches
and the minor axis follows the size token unless the host gives explicit dimensions.

Before implementing a family, commit an API record with pinned source, defaults, variants and slots, key and pointer transitions, required shared parts, event ordering, focus destinations and accessibility tree. For interactive controls trace idle → hover → pointer press → release inside/outside, cancellation, keyboard activation, disabled and pending transitions. Test repeated keys, keyboard focus against pointer focus and mid-animation reversal. Overlay contracts include placement, flipping, nested dismissal and return focus. Store the upstream trigger, property, delay, easing, duration, reversal and reduced-motion response for each animated transition.

For each claimed state, attach a deterministic example and comparison to the lock in research/upstreams.json. Record environment, expected and observed output, differences, and test command. Platform cells progress from untested to compiled, launched, behavior-tested and compared only with corresponding evidence. Keep physical performance measurements distinct. Full distribution requires the exact archive to compile in an external project and every included asset to have a recorded redistribution basis.
