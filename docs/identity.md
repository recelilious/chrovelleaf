# Identity, image, and loading controls

This contract covers issue #28. Import the named Slint types below from
`@chrovelleaf` via `chrovelleaf::library_paths()`. These are passive controls.
They add no pointer actions, keyboard bindings, focus stops, or user callbacks.
Caller-owned action and fallback content keeps its own semantics. Bind a nested
Provider's `settings` explicitly when overriding the theme, direction, locale,
font, density, motion, or effective backdrop.

## Locked evidence

The reference is `@react-spectrum/s2` 1.8.2 at
`064154814f6de5cd96968947b982431f8e6ff605` and
`@adobe/spectrum-tokens` 15.9.1 at
`a7c33c00c13b543ab75f71e0bd0360a1fed394a3`. Archive integrity and the export
inventory are in [the lock](https://github.com/recelilious/chrovelleaf/blob/9223d7fcf963c1ef3c0d41fcfa8d554efe77ebf3/research/upstreams.json) and
[coverage](https://github.com/recelilious/chrovelleaf/blob/9223d7fcf963c1ef3c0d41fcfa8d554efe77ebf3/research/coverage.json). Source paths below are relative to the S2
package. For primitives and aliases, consult `style/spectrum-theme.ts`,
`style/tokens.ts`, and `src/style-utils.ts`. The reference runner uses the pinned
npm lock and captures the published CSS. Run it in Chromium at 2× with fine input,
sRGB, light and dark themes, and en-US or ar-EG. It writes computed style, geometry,
ARIA, and a screenshot for each profile. Controlled response handling separates
decode, coordinator release, cancellation, failure, timeout, and delayed reveal.

| Public control | Native contract and source evidence | Verification conditions |
| --- | --- | --- |
| `Avatar` | `source: image`, `alt: string`, `size: length = 24px`, `over-background: bool`, `settings`. Empty sources show a circular gray-100 surface with no invented artwork or initials. A nonempty alt names the image or the empty surface. The application resolves line-height-based sizes to a length. The outline sits outside the image, using the effective backdrop and a 1 px stroke below 64 px or 2 px at and above 64 px. `src/Avatar.tsx`, `src/Image.tsx`. | Empty and decoded sources, 24/64 px, decorative and named images, both themes. |
| `AvatarGroup` | `avatars: [AvatarEntry]` in caller order, `label`, `accessible-label`, `size: length = 24px`, `settings`. Entries carry `source` and `alt`. The next avatar advances by ¾ of the common size and paints above its predecessor. The label follows at 8 px and elides under constraint. Direction mirrors start and end. The group uses the closest available native group role. `src/AvatarGroup.tsx`. | 24 px, 18 px advance, missing final image, named group, LTR and RTL. |
| `Badge` | `text`, optional `icon: image` with `tint-icon`, `accessible-name`, `size: ControlSize = s`, `variant: BadgeVariant = neutral`, `fill-style: BadgeFillStyle = bold`, `overflow-mode: BadgeOverflowMode = wrap`, `settings`. The label is passive text. Text can wrap or elide. Native icons are supplied by the application. Bold and subtle accept all 25 colors. Outline uses the six semantic borders, with a transparent border for named colors. `src/Badge.tsx`, `src/style-utils.ts#control`. | S–XL, all palettes and fills, constrained text, outline geometry, and skeleton composition. |
| `StatusLight` | `text`, `accessible-name`, `size: ControlSize = m`, `variant: StatusLightVariant = neutral`, `live-status`, `skeleton`, `settings`. Only `live-status` requests a polite accessible update. A label-only dot is decorative. The browser uses role=status and the native tree uses text with polite liveness. Dot sizes are 8/10/12/14 px. Neutral changes the foreground as well as the dot. `src/StatusLight.tsx`, `src/CenterBaseline.tsx`. | Dot and text across S–XL, neutral and named variants, both themes, static and live semantics. |
| `NotificationBadge` | `value: int = -1` (indicator), `size: ControlSize = s`, `enabled: bool = true`, `static-color: StaticColor`, `accessible-name`, `indicator-label`, `formatted-count`, `settings`. Values 1–99 show the count and higher values show localized 99 plus the overflow suffix. `valid-value` is false for zero and integers below -1, and these values occupy no layout or accessibility space. This is the native counterpart of the reference error. Missing count uses a localized indicator description. Positive counts expose text unless explicitly named as an image. Disabled badges collapse. `src/NotificationBadge.tsx`, `style/tokens.ts#generateOverlayColorScale`. | Absent, zero, 1, 99, 100, Arabic digits, disabled, S–XL, inverse overlays. |
| `Image` | `source: image`, `alt`, `load-state: ImageLoadState`, `request-id: int`, `coordinated-reveal: bool = true`, `skeleton`, `image-fit`, `corner-radius`, `settings`, default child slot for the fallback. Default `automatic` uses a decoded nonempty source directly and treats an empty source as empty. For asynchronous work the host publishes `loading`, then `loaded` or `failed` for the same request. It advances the ID on a replacement and discards obsolete completions. A loaded image with a closed gate waits on a skeleton. A failure activates the fallback immediately and an empty fallback leaves the background. Release within 200 ms is immediate when painted. Slower release qualifies for a 500 ms cubic-bezier(.45, 0, .4, 1) fade that starts when the image can paint. Reapplying a skeleton hides the image immediately. Clearing it restarts the eligible fade. Reduced motion stops shimmer. The upstream image fade remains. Native copy and decoding policy stay with the host. `src/Image.tsx`, `dist/private/Image.css`. | PNG/JPEG/SVG decode, waiting for group, staggered completion, invalid-file fallback, stale completion, skeleton-held reveal, interrupted fade and five opacity samples. |
| `ImageCoordinator` | `pending-count: int`, `timeout: duration = 5000ms`, `reveal-all`, `loaded-all`, `timed-out`, and default content slot. The host counts loading sources and removes completed, failed, or cancelled ones. Bind each participating image's `coordinated-reveal` to `reveal-all`. An overlapping batch keeps its original deadline. Zero releases the group, and a new batch resets timeout state. Bind nested participants to the same coordinator when they belong to the same group. `src/ImageCoordinator.tsx`. | Empty, last successful load, failure and cancellation release, timeout, late ready, second batch. |
| `IllustratedMessage` | `orientation: IllustratedMessageOrientation = vertical`, `size: IllustratedMessageSize = m`, `heading`, `heading-level`, `text`, `drop-target`, `settings`, `illustration: image`, optional dimensions and tint, and the default child slot for actions. Horizontal uses 528 px maximum width and a 12 px column gap. Vertical uses 380 px maximum and centers the contents. The host may bind `illustration-color` to tint its artwork. The visible default is vertical even though the reference destructuring also contains a horizontal fallback. Uses shared Heading and Content. `src/IllustratedMessage.tsx`, `src/Content.tsx`. | Default vertical and explicit horizontal, S/M/L typography, optional slots, and focused caller actions. |
| `Skeleton` | `loading: bool`, `border-radius`, `settings`, default content slot. The active placeholder reserves the content's layout and hides the live subtree. The shared surface uses a 300%-wide gradient and a 2 s absolute phase with ease-in-out. Reduced motion paints gray-100 without a running phase. Shared native Text uses the same surface. `src/Skeleton.tsx#useLoadingAnimation`, `src/Content.tsx`. | Two equal-width peers share a phase, suspend on reduced motion or settlement, and rejoin the phase on restart. Verify hidden child traversal and callbacks. |
| `SkeletonCollection` | `loading: bool`, `placeholders: [SkeletonPlaceholder]`, `spacing: length`, `settings`, default content slot. Use a stable caller-owned model of placeholder dimensions and radii to preserve row geometry across rerenders. Loading rows are inert and the real content is hidden. No selection or collection focus policy is imposed. `src/SkeletonCollection.tsx`, `src/CardView.tsx`. | Stable rows when loading toggles and focus skips placeholders and hidden content. |

The browser trace samples the slow image opacity at 0, 125, 250, 375 and 500 ms
as 0, 0.141, 0.614, 0.927 and 1. Reduced motion preserves those samples. The
reference starts both shimmer animations at document timeline time zero. On
settlement the measured reference retains a Web Animation on both former
placeholder elements in ordinary motion, after removal of the inert attribute
and shimmer paint. Native animation work is scoped to visible placeholders.

## Composition

Use the native fixture under `examples/consumer` for a live example. The crate
contains Slint source and the repository's existing Spectrum licenses. Reference
fixtures draw synthetic solid shapes to compare fills, masks, and stacking.
Consumer photos, artwork, and fallbacks are application inputs.

Native accessibility uses the available Slint 1.19.1 roles. Platform observations
and exact reproduction commands are recorded in [identity verification](https://github.com/recelilious/chrovelleaf/blob/9223d7fcf963c1ef3c0d41fcfa8d554efe77ebf3/docs/identity-verification.md).
