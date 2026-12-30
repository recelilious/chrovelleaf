# Editor integration contract

These additions follow [the consumer review](editor-integration.md) and keep the ordinary controls and row models unchanged. They are development APIs, separate from the 0.1.1 candidate at `c9bba545`. Use the existing named library import.

## Search descriptions

Run `cargo run --locked --manifest-path examples/collections/Cargo.toml -- --search` in the checkout. Change the query, select a result and clear the query. [Wire up a formatter](collections.md#highlight-search-results).

The pinned S2 1.8.2 [ListView description slot](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ListView.tsx#L914) accepts formatted content. Keep one layout per description. The host owns search and maps each stable key and literal description to styled text for realized results. Range styling is a native extension. Use half-open UTF-8 byte ranges and reject boundaries inside a grapheme. Preserve literal data, punctuation and whitespace. Keep the full plain description on the existing accessible row. Test multiple matches, combining marks, CJK, bidirectional text, elision, model recycling, selection and bounded reads.

## Masked entry

Run `cargo run --locked --manifest-path examples/text-fields/Cargo.toml -- --password` to compare a masked field and an ordinary account name. [Read the field contract](text-fields-contract.md#masked-entry).

The [S2 TextField](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/TextField.tsx#L63) inherits input type from the field props. TextArea omits it. Opt into `TextField.password` for single-line native masking. The default is false. Retain labels, help, validation, normal editing, focus, theme and disabled behavior. Copy and cut must leave the clipboard and text unchanged. Keep paste available to writable fields. Exclude clear text from the accessibility value, menu and spoken metadata. The application owns the raw value, callbacks, lifetime and storage. Use synthetic values to check each route.

## Scroll position

Run `cargo run --locked --manifest-path examples/scroll-indicator/Cargo.toml` to scroll or select a row through the marker. [Inspect the thumb geometry](scroll-indicator.md).

[S2 ListView](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ListView.tsx#L202) uses browser overflow. `ScrollIndicator` is a passive native extension. Drive its vertical thumb with the real `viewport-height`, `content-height` and `scroll-offset` lengths. Hide it when content fits or geometry is empty. Clamp offset and minimum length to the available track and place the thumb at the trailing edge. Give it no focus, accessibility node, input handling or animation. `show-scroll-indicator` defaults to false on ListView and TreeView. When enabled, use existing viewport geometry including measured rows, loading and insets. Test clamping, shrinking, partial visibility, loading and pointer pass-through.

## Focused checks

Run the following from the development checkout. The desktop check reads only the example's synthetic fields.

```powershell
cargo test --locked --lib --features search-highlights search_highlights::tests
cargo test --locked --manifest-path examples/collections/Cargo.toml --features fixture search_rows_and_scroll_hints
cargo test --locked --manifest-path examples/scroll-indicator/Cargo.toml --no-default-features
cargo test --locked --manifest-path examples/tables/Cargo.toml --features fixture tree_decorations
cargo run --locked --manifest-path examples/text-fields/Cargo.toml --no-default-features --features fixture -- --password-isolated
cargo build --locked --manifest-path examples/text-fields/Cargo.toml
$target = if ($env:CARGO_TARGET_DIR) { $env:CARGO_TARGET_DIR } else { 'examples/text-fields/target' }
& ./tools/with-desktop.ps1 -Program pwsh -ArgumentList @(
    '-NoProfile', '-File', 'tools/check-password-windows.ps1',
    '-Fixture', "$target/debug/chrovelleaf-text-fields.exe"
)
```

For native masked composition, use Microsoft Pinyin on Windows with the sample field. The driver uses only synthetic input. Its state file records flags and counts, excluding the input text.

```powershell
cargo build --locked --manifest-path examples/text-fields/Cargo.toml --features ime-editor-trace
& ./tools/with-desktop.ps1 -RequireQuotaGate -Program pwsh -ArgumentList @(
    '-NoProfile', '-File', 'tools/check-text-fields-ime.ps1', '-MaskedEntry',
    '-Fixture', "$target/debug/chrovelleaf-text-fields.exe", '-Output', "$target/masked-ime.json"
)
```

The focused checks passed on Windows x64 with Slint 1.19.1. They cover synthetic clipboard operations, UI Automation value and text ranges, software snapshots, pointer and keyboard routing, and bounded work for million-row models. The native Windows check uses winit software at 1×. Microsoft Pinyin produced masked preedit, canceled on Escape, and committed one two-character edit. UI Automation exposed only mask glyphs. The candidate popup was not independently observed. Spoken feedback, physical touch, high-contrast desktop rendering, Linux and macOS remain unverified for these additions.
