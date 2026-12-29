# ScrollIndicator

`ScrollIndicator` paints a passive vertical position marker over a scrollable viewport. Import it from `@chrovelleaf` and place it after the scrolling element in their shared parent so that it paints above the content. The indicator fills that parent by default. If the viewport occupies a smaller area, set the indicator's bounds to match the viewport.

```slint
import { ScrollIndicator } from "@chrovelleaf";

component TrackedViewport inherits Rectangle {
    viewport := Flickable {
        width: parent.width;
        height: parent.height;
        content-height: 400px;
    }

    indicator := ScrollIndicator {
        viewport-height: viewport.height;
        content-height: viewport.content-height;
        scroll-offset: -viewport.content-y;
    }
}
```

Bind `content-height` to the full scrollable extent, including any measured rows, loading row and scrollable insets. `viewport-height` defaults to the indicator's height. `scroll-offset` is the positive distance from the top in logical pixels and defaults to zero. `right-to-left` moves the marker to the left edge and defaults to false. `dark` follows `ChrovelleafTheme.dark` by default.

The indicator has a transparent background, no accessible node, no focus or input handling and no animation. It stays visible while the content overflows, including when the viewport is idle. Hosts keep scroll gestures, keys and accessibility on the underlying content. `ListView` and `TreeView` provide an opt-in `show-scroll-indicator` property for their own viewport.

## Geometry and tokens

The pinned React Spectrum S2 1.8.2 collection source uses browser overflow for [ListView](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ListView.tsx#L202) and [TreeView](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/TreeView.tsx#L201). The local package archive matched the SHA-512 in [the upstream lock](https://github.com/recelilious/chrovelleaf/blob/e5f785020642d396778db5b951caed50f9d9e47d/research/upstreams.json). The passive indicator is a Chrovelleaf extension and its marker geometry follows the rules below.

- The 4 px thickness and nominal 4 px end and trailing insets use the generated `bar-thickness-small-desktop` token. The insets shrink inside tight bounds to leave room for the thumb. Set `edge-inset` to fit the trailing gutter. The built-in ListView uses 1 px and TreeView uses 0 px to keep the 4 px thumb within existing padding.
- The thumb uses the fraction of all content that the viewport shows, multiplied by the available track length. Two `spacing-100` units give it a 16 px minimum, constrained by the track length. The radius uses `corner-radius-full`.
- The offset is clamped to the scrollable range. The resulting fraction positions the thumb along the remaining track so that it touches the track's end at the maximum offset, including when the content ends in a partial row.
- `thumb-x`, `thumb-y`, `thumb-width` and `thumb-height` are read-only logical-pixel bounds relative to the overlay. They are zero when content fits or the geometry is empty.
- The thumb uses `neutral-content-color-default` in the selected theme. Active forced colors use the system `canvas-text` when supplied.

## Example and verification

```powershell
cargo run --offline --locked --manifest-path examples/scroll-indicator/Cargo.toml
cargo test --offline --locked --manifest-path examples/scroll-indicator/Cargo.toml --no-default-features
```

Scroll the example's list with the wheel or drag its content. Click through the indicator to change the highlighted sample row. Pass `-- --rtl --dark` to run the example with the left-edge indicator and dark colors.

The headless test uses the Slint 1.19.1 testing backend on Windows. It checks proportional placement in a 100 px viewport, a partial final row, offsets outside the range, a changing loading extent, a shrinking and empty viewport, and click and wheel delivery behind the thumb. The winit software-rendered example builds on Windows. Native desktop rendering, platform accessibility adapters, Linux and macOS are unverified for this example.
