# Editor integration checks for C03–C05

The [focused checks](editor-c03-c05.md#focused-checks) ran against development sources on Windows x64 with Slint 1.19.1. The comparison baseline was `e5f78502`. The separate frozen 0.1.1 checkout remains at `c9bba545`.

| Area | Result |
| --- | --- |
| Search descriptions | Four range tests and the collection fixture passed. Literal punctuation, combining sequences, emoji, Chinese, mixed direction text, truncation, keyboard navigation and pointer selection were covered. Clearing the query restored the plain image with no formatter calls. |
| Password input | The isolated masked and ordinary field checks passed. Copy and cut left synthetic text and clipboard data intact. Paste worked. Windows UI Automation reported `IsPassword` and only mask glyphs through ValuePattern and TextPattern. The ordinary field exposed its expected text. The host still receives the original string. |
| Scroll position | The standalone, collection and tree fixtures passed. They cover empty and shrinking content, partial rows, loading, measured lengths, edge placement and pointer routing. Enabling the marker in the million-row tree added no model reads. Disabling it restored the original image. |

## Ordinary ListView cost

A short paired check used one optimized process on a single CPU core, a reused 760 × 536 software surface in RGB565, and a million 56 px rows with a label and description. Both optional visuals were off. After 20 warm-up jumps, eight pairs alternated the order of the two versions. Each block contained 60 jumps between row indices 100008 and 900008, including drawing.

| Metric | Baseline | Development |
| --- | ---: | ---: |
| Median of block means, µs per jump and draw | 657.80 | 656.23 |
| Model reads per block | 720 | 720 |
| Final pixel sum | 26298531432 | 26298531432 |

Both versions had blocks over 900 µs per jump. The 0.24% difference in medians is too small to claim a speedup. This measures the default list path, excluding desktop presentation and any host search algorithm.

## Consumer boundary

The API comparison retained all 322 baseline exports, 5,252 Slint signatures and 16 feature entries. The package audit of development commit `5f09873d49b729bc05641826ba1becc1dd82c3f3` covered 220 files. The local development archive had SHA-256 `fbf4513a8f418a386a200f76f14452f8ca3aa6a11b31dc5b62a5f6569240cf95`. Three separate clients built with `--locked --offline` against the extracted package and ran on Windows with the winit software renderer at 1×.

Spoken screen reader output, physical touch, masked IME composition, desktop forced colors, Linux and macOS remain unverified for these additions.
