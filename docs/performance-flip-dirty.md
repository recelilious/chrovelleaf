# Windows flip presentation for sparse updates

[Issue #676](https://github.com/recelilious/chrovelleaf/issues/676) follows the [default presentation tests](performance-deadlines.md). **Keep the default for general use.** In this short test, `flip-dirty` cut the upload by 98% for two small changes. Large text edits saved fewer pixels and still missed an 8.33 ms end-to-end p95 in one run. Neither flip mode approached the default's memory footprint. See [how to select a presenter](extended-workspace.md#continuous-animation-on-windows).

## What changed

The optional [presenter](../tools/native-semantics/windows-flip.rs) keeps a complete software image. Slint can reuse that image even as the DXGI back buffers rotate. First use, a different width, height or Slint scale, and unsuccessful presentation invalidate reuse. Occlusion and snapshot handling preserve Slint 1.19.1's partial cache invalidation. A replacement device receives the full current image without invoking the UI a second time.

On a valid retained frame, the source offset selects each rectangle's first pixel and [UpdateSubresource](https://learn.microsoft.com/en-us/windows/win32/api/d3d11/nf-d3d11-id3d11devicecontext-updatesubresource) keeps the entire image's row pitch. The same non-overlapping rectangles go to [Present1](https://learn.microsoft.com/en-us/windows/win32/api/dxgi1_2/ns-dxgi1_2-dxgi_present_parameters). Empty, invalid or full-surface damage uses a complete upload. The sequential chain supports [incremental presentation](https://learn.microsoft.com/en-us/windows/win32/direct3ddxgi/dxgi-1-2-presentation-improvements). The original discard chain continues to upload every pixel.

## Desktop results

Windows 11, 165 Hz, RTX 4070 Ti SUPER, winit software renderer, 600 × 300 physical pixels, 1× scale. Each run used the same release executable with text and run reuse enabled. Each of 80 HWND-directed F8/F9 messages, spaced 17 ms apart, changed a 48 × 48 marker and a Divider. The document case also replaced the prefix of a 48-paragraph TextArea. The two document pairs ran in opposite order. The default and sparse cases each have one run per listed mode.

| Workload | Presenter | Pixels uploaded per update | Render p50 (ms) | Submit p95 (ms) | Return to desktop p95 (ms) | Post to desktop p95 (ms) | Post over 8.33 ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Small changes | Flip | 180,000 | 0.060 | 0.788 | 7.318 | 7.970 | 3/80 |
| Small changes | Dirty | 3,424 | 0.023 | 0.308 | 6.926 | 7.296 | 1/80 |
| Document A | Flip | 180,000 | 0.572 | 1.529 | 7.860 | 9.290 | 15/80 |
| Document A | Dirty | 92,268 | 0.541 | 1.197 | 7.435 | 8.748 | 9/80 |
| Document B | Flip | 180,000 | 0.556 | 1.039 | 7.183 | 8.417 | 7/80 |
| Document B | Dirty | 92,268 | 0.551 | 0.628 | 7.289 | 8.252 | 4/80 |
| Document reference | Default | 92,268 | 0.537 | 0.086 | 7.096 | 8.138 | 4/80 |

For the default, pixels count the softbuffer copy. For flip, submission includes upload and presentation. Post starts at message posting and ends at the DXGI Desktop Duplication image timestamp. Return starts when the application presentation call returns. Percentiles are independent. All 560 timed markers matched, with zero unreadable markers or position mismatches. Six additional desktop updates accumulated across the document runs. The sparse pair had none.

The dirty document runs had **zero of 160** post-return intervals over 8.33 ms, and **13 of 160** end-to-end misses. The corresponding full flip counts were 2 and 22. The display interval alone is about 6.06 ms. The timestamp after submission includes effects of driver scheduling, composition and desktop sampling that this test cannot separate. One passing default batch does not establish stability across runs. These tests exclude physical keyboard latency, IME, panel scanout and continuous 120 Hz animation.

### Memory before desktop capture

The process snapshot comes after two seconds of warm-up, before opening Desktop Duplication. Values are MiB. The smaller buffer count removes one nominal 0.69 MiB BGRA surface at this size. Neither process counter measures dedicated GPU allocations.

| Document presenter | Private commit | Working set |
| --- | ---: | ---: |
| Default | 4.43 | 23.20 |
| Flip | 57.76–58.46 | 54.25–54.34 |
| Dirty | 57.57–58.07 | 54.25–54.40 |

The ranges overlap. Reducing upload traffic did not yield a clear process memory saving.

## Reproduce

Use a disposable Windows workspace. Follow the [incremental preparation and trace steps](performance-paragraphs.md#reproduce) with `--fast-rendering --incremental-text --performance`. Run `node tools/performance/trace-softbuffer.mjs $stage` once before compiling. Keep trace modifications out of release stages. In the same shell with the two reuse switches enabled, set `$exe` to the resulting performance executable.

```powershell
$env:SLINT_SCALE_FACTOR = '1'
$env:CHROVELLEAF_INPUT_DOCUMENT = '1'
$env:CHROVELLEAF_TRACE_INPUT = '1'
$env:CHROVELLEAF_PRESENT_TRACE = '1'
foreach ($mode in 'flip','flip-dirty') {
    $env:CHROVELLEAF_PRESENT = $mode
    & ./tools/with-desktop.ps1 -Program $exe -ArgumentList @('input','80','17') 2> "$stage/$mode.txt" |
        Set-Content -Encoding utf8NoBOM "$stage/$mode.json"
    if ($LASTEXITCODE) { throw "Probe failed for $mode" }
    Get-Content "$stage/$mode.txt" -First 1
    node tools/performance/analyze-softbuffer.mjs "$stage/$mode.json" "$stage/$mode.txt"
}
```

Check for `three buffers` or `two buffers, dirty` in the activation line. Reject any fallback. Preserve the logs before reversing the order. Unset `CHROVELLEAF_PRESENT` for the default. For small changes, unset `CHROVELLEAF_INPUT_DOCUMENT` and pass `--marker-only` to the analyzer.

For a separate pixel check, set `CHROVELLEAF_CHECK_FLIP=1` and use 18 document updates. Compare `input-hash` records by marker. All 18 input frames matched between modes. Replay of uploaded rectangles reconstructed every retained CPU frame byte for byte. The initial image matched. Extra warm-up images with marker zero in the full run had no paired frame. Hashing was disabled for timing.

For desktop color checks, unset `CHROVELLEAF_TRACE_INPUT` and `CHROVELLEAF_CHECK_FLIP`. Build the [presentation-check example](../tools/performance/examples/presentation-check.rs) and use `./tools/performance/run-presentation.ps1 -Program $check -Flip -Dirty -Verbose`. Repeat with `CHROVELLEAF_FULL_REDRAW=1`. Visible color samples passed during changes, removal, snapshot, resize including equal-area reshape, minimize/restore and a synthetic scale transition. Device loss, physical cross-monitor DPI changes, other GPUs, Linux and macOS were not tested.

The root implemented and tested this change. GPT-6.1 Sol (high) independently reviewed cache lifetime and D3D11 upload safety.
