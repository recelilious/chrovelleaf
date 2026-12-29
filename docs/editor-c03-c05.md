# Editor integration contract

These additions follow [the consumer review](editor-integration.md) and keep the ordinary controls and row models unchanged. They are development APIs, separate from the 0.1.1 candidate at `c9bba545`. Use the existing named library import.

## C03 · Search descriptions

The pinned S2 1.8.2 [ListView description slot](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ListView.tsx#L914) accepts formatted content. Keep one layout per description. The host owns search and maps each stable key and literal description to styled text for realized results. Range styling is a native extension. Use half-open UTF-8 byte ranges and reject boundaries inside a grapheme. Preserve literal data, punctuation and whitespace. Keep the full plain description on the existing accessible row. Test multiple matches, combining marks, CJK, bidirectional text, elision, model recycling, selection and bounded reads.

## C04 · Masked entry

The [S2 TextField](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/TextField.tsx#L63) inherits input type from the field props. TextArea omits it. Opt into `TextField.password` for single-line native masking. The default is false. Retain labels, help, validation, normal editing, focus, theme and disabled behavior. Copy and cut must leave the clipboard and text unchanged. Keep paste available to writable fields. Exclude clear text from the accessibility value, menu and spoken metadata. The application owns the raw value, callbacks, lifetime and storage. Use synthetic values to check each route.

## C05 · Scroll position

[S2 ListView](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ListView.tsx#L202) uses browser overflow. `ScrollIndicator` is a passive native extension. Drive its vertical thumb with the real `viewport-height`, `content-height` and `scroll-offset` lengths. Hide it when content fits or geometry is empty. Clamp offset and minimum length to the available track and place the thumb at the trailing edge. Give it no focus, accessibility node, input handling or animation. `show-scroll-indicator` defaults to false on ListView and TreeView. When enabled, use existing viewport geometry including measured rows, loading and insets. Test clamping, shrinking, partial visibility, loading and pointer pass-through.
