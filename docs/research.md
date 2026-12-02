# Native Spectrum 2 feasibility and acceptance baseline

## Public surface

Reproduce the inventory from the repository root with `node tools/fetch-upstreams.mjs` and `node tools/inventory.mjs`. The lock records the npm tarball digest and repository commit separately. S2 supplies gitHead. The tokens revision is the peeled commit of the annotated release tag. The export inventory covers both the barrel and public component subpaths, including type aliases and externally re-exported behavior. Contexts, hooks and TypeScript-only declarations inform the native API. The style entry, page stylesheet, and icon and illustration wildcard entries supply supporting material. Component names include parts such as Cell and TabPanel. Some modules export multiple distinct controls. Counting module files would miss these. [S2 sources](https://github.com/adobe/react-spectrum/tree/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2) · [Token sources](https://github.com/adobe/spectrum-design-data/tree/a7c33c00c13b543ab75f71e0bd0360a1fed394a3)

## Geometry, rendering and behavior

S2 page.css selects 1× scale and a 14px base for a fine hovering pointer. The coarse-input rule uses 1.25× and 17px. This scale and the display scale factor are independent. Divider uses fixed 1/2/4 CSS px thickness, a full corner radius, gray-200 for S/M and gray-800 for L. The deprecated divider thickness tokens point to replacement bar thicknesses. Button adds six variants, two fill styles, four sizes, static colors and pending presentation. Its pressScale perspective transform yields a front-facing scale of d/(d+2), with d=max(height,width/3,24). Compare the rendered transform during an interrupted press. Check pending indicator delay and its announcement independently.

Focus-visible depends on the input modality. Capture the Tab destination and semantics before and after a press, menu dismissal and nested dialog close. Pointer capture and release outside, key auto-repeat and a disabled transition during press need individual event traces. A line editor needs marked-text ranges, surrounding text, cursor rectangle and composition cancellation. A segmented date field also needs locale-aware order and segment navigation. Virtualized collections need stable item identity when the window of realized rows moves. Compare range selection, drag feedback, accessible position and off-screen focus.

## Platform evidence

| Execution path | Key observations required |
| --- | --- |
| Windows / winit | Per-monitor scale change, UI Automation actions and focus, native IME candidates, present timing |
| Fedora WSLg / Wayland | Prove advertised client protocol, renderer and client scale. Check popup positioning, clipboard and input-method protocol |
| Fedora WSLg / XWayland | Prove X11 client selection, window creation and focus. Record XWayland compositor and host display |
| Native Linux / Wayland and X11 | Measure actual presentation, refresh rate, compositor and input latency on each session |
| macOS / winit | Retina backing scale, Command shortcuts, marked text, VoiceOver, system motion preference and window focus |

Use versioned, deterministic input sequences against the locked React reference and a clean consumer. Record font identity, fallback per script, locale, theme, pointer type, window size, device scale, renderer, OS, timing source and expected states. Capture pixels at rest and frame samples around press, release and reversal. Compare solid regions exactly. Record edge and glyph deltas separately with pixel counts and an identified cause. Compare accessible roles, names, actions and state transitions separately from pixels. Use one desktop-input owner at a time. Record p50/p95/p99 frame intervals, missed refresh deadlines, end-to-end input measurement method, instance count, list length, viewport and idle CPU/memory. WSLg adds a presentation boundary. A compositor timestamp and a photodiode measurement answer different questions.

## Distribution

Project-owned source uses Apache-2.0. Both npm packages ship Apache-2.0 LICENSE files. Preserve relevant upstream notices and identify derived generated files. Inspect icon collections, illustrations and embedded images at their origin before bringing them into a package. S2 Fonts.tsx selects Typekit-hosted Adobe Clean Spectrum VF and locale-specific kits. Adobe's web-font terms do not grant desktop app embedding rights. Expose a host font-family override and record the exact typeface for comparisons. Use separate evidence for an installed licensed reference face and a fallback. The crate can distribute declarative UI and build helpers. Applications linking Slint must select applicable Slint terms, including GPLv3 for the open-source route. Audit the resolved runtime and renderer dependencies before distributing binaries. [Adobe web font licensing](https://helpx.adobe.com/fonts/web/font-licensing/webfont-licensing.html) · [Slint licensing options](https://slint.dev/pricing)
