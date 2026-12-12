# Spectrum 2 browser reference

The development fixture renders the public Divider and Button exports from `@react-spectrum/s2` 1.8.2 with the package's own CSS and `page.css`. The capture script checks the npm lockfile's version, tarball and integrity and the installed package's source revision against [the project lock](../research/upstreams.json). The fixture runs from `reference/` on a high dynamic loopback port with a dedicated Playwright browser process. It uses the system's Arial family and serves the fixture and its bundled dependencies locally. [S2 source at the locked revision](https://github.com/adobe/react-spectrum/tree/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2)

## Reproduce the capture

Use Node 24, npm and locally installed Arial and Arial Bold. Run these commands from the repository root.

```sh
cd reference
npm ci --ignore-scripts
npm exec -- playwright install --only-shell chromium
npm run verify
```

`npm run verify` regenerates the captures in the ignored `reference/artifacts/` directory and compares the observed baseline with [expected.json](../reference/expected.json). `npm run capture` generates the same files and runs the capture assertions without comparing the checked-in baseline. Use the browser revision selected by the Playwright lockfile.

The [recorded manifest](../reference/manifest.json) describes the Windows x64 baseline with headless Chromium 141.0.7390.37, sRGB output, a 1120 × 780 CSS px viewport and DPR 2. Both theme contexts use en-US, a fine hovering pointer, S2 scale 1 and normal motion. The scripted input is mouse and keyboard, scoped to the fixture page. Chromium reports the rendered Button glyphs as `Arial-BoldMT` at 14 CSS px and weight 700. Each run writes its own `manifest.json` with the observed host, browser, media and font settings.

## Loopback fixture servers

Browser reference HTTP servers use [the shared listener](../reference/listen-loopback.mjs). It binds the fixture's own server to IPv4 loopback in the IANA dynamic range, 49152–65535. A successful bind stays open until the fixture closes the server. The listener tries up to 32 distinct ports on address-in-use or access-denied errors and preserves the last bind error when it runs out of attempts. The browser uses its default port policy, which includes a block on port 1720. [IANA port ranges](https://www.iana.org/assignments/service-names-port-numbers) · [Pinned Chromium port policy](https://github.com/chromium/chromium/blob/141.0.7390.37/net/base/port_util.cc)

The inventory includes 30 scripts in `reference/` and the Button styles capture in `tools/`. List the HTTP fixture entry points with `rg -l -g '!*.test.mjs' 'await listenLoopback\(' reference tools/capture-button-styles.mjs`. Some browser fixtures load through `file:` or `page.setContent()` and do not need a listener.

Set `$evidence` to an ignored output directory and `$s2_archive` to the verified S2 tarball. Run the listener test, then start the three fixture commands in parallel to exercise separate browser processes.

```sh
node --test reference/listen-loopback.test.mjs
node reference/collections-capture.mjs "$evidence/listview" --row-heights
node reference/overlay-parts.mjs "$evidence/overlays/browser.json"
node tools/capture-button-styles.mjs reference "$s2_archive" "$evidence/button-styles.json"
```

The listener test starts three contenders on an occupied port, checks that each live server returns its own response, and verifies socket and startup-listener cleanup. It also checks reserved-port retry limits and error propagation. The browser runs cover ListView row heights, overlay checkpoints and Button styles.

## Divider

Each theme has 37 samples covering S/M/L, horizontal/vertical, six color contexts and one default-props case. The fixture provides 128 CSS px of horizontal stretch or 64 CSS px of vertical stretch. The minor axis is 1/2/4 CSS px (2/4/8 device pixels), including 2 CSS px for the default horizontal Divider. The full CSS radius produces semicircular ends, and Chromium's accessibility tree reports `separator` with the matching orientation. [Locked Divider source](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Divider.tsx)

The table lists the computed uncomposited foreground and the observed center pixel in RGBA byte order. Each cell lists S/M followed by L. The center pixels apply to both orientations.

| Context | Backdrop RGB | Foreground RGBA S/M · L | Screenshot RGBA S/M · L |
| --- | --- | --- | --- |
| Light regular | 255,255,255 | (225,225,225,255) · (41,41,41,255) | (225,225,225,255) · (41,41,41,255) |
| Dark regular | 17,17,17 | (50,50,50,255) · (219,219,219,255) | (50,50,50,255) · (219,219,219,255) |
| Light auto on the page | 255,255,255 | (0,0,0,36) · (0,0,0,217) | (219,219,219,255) · (38,38,38,255) |
| Dark auto on the page | 17,17,17 | (255,255,255,36) · (255,255,255,217) | (50,50,50,255) · (219,219,219,255) |
| Explicit black or auto on the pale swatch, both themes | 245,220,170 | (0,0,0,36) · (0,0,0,217) | (210,189,146,255) · (37,33,25,255) |
| Explicit white or auto on the navy swatch, both themes | 30,50,80 | (255,255,255,36) · (255,255,255,217) | (61,79,105,255) · (221,224,229,255) |

S2 uses gray-200 for regular S/M and gray-800 for regular L. For static colors it uses opacity 0.14 for S/M and 0.85 for L. Auto derives the foreground from the CIE LCH lightness of the inherited `--s2-container-bg`, switching from white to black at the upstream lightness threshold of 49.44. The pale and navy swatches set that context to their painted background so they exercise both choices in either page theme. [Locked static-color implementation](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/style/tokens.ts)

`divider-light.json` and `divider-dark.json` record each sample's CSS position, dimensions, color and accessible role and orientation alongside the decoded PNG pixels. The verifier checks that the center cross-section is exactly the measured thickness, that the adjacent pixels match the background and that the corner has different coverage from the center. The PNG pair supplies the rendered caps for visual comparisons.

## Button

The light-theme fixture uses the default M primary fill Button between two tab stops. It records native input events, React Aria callbacks, focus, hover, press and disabled states, computed styles and visual bounds. Mouse down focuses without a focus ring. Release inside activates once. Dragging out ends the press, and release outside produces no activation. Shift+Tab returns to the first tab stop, Tab restores focus with a 2 CSS px outline and 2 CSS px offset, and the next Tab advances to the last stop. Space and Enter activate at release. A repeated Space keydown produces no extra press callback. Disabling during the mouse press ends it and clears focus.

The CSS press transition lasts 150 ms with `cubic-bezier(0.45, 0, 0.4, 1)`. The script pauses the actual CSS transition and seeks its timeline at 0, 37.5, 75 and 150 ms, so those readings are independent of animation frame scheduling. The idle 147.125 × 32 CSS px Button settles at 141.360 × 30.746 CSS px, matching the upstream perspective scale `d / (d + 2)` with `d = max(height, width / 3, 24)`. A release at 50 ms continues from the interrupted dimensions and reverses over approximately 40.934 ms. [Locked press-scale source](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/pressScale.ts)

`button.json` contains the full input and callback trace and the sampled transforms. The PNGs show idle, held press, the two sides of the interruption and keyboard focus. The recorded scope is Windows Chromium at DPR 2 using a system fallback font, default Button props, a fine mouse and keyboard. Native display timing, platform accessibility adapters, touch, reduced motion, Adobe Clean and the other Button variants remain unverified.
