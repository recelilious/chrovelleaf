# Windows IME placement for TextField and TextArea

The external consumer imports the public `TextField` and `TextArea` from the Cargo archive. Its four cases place the caret inside a single line, on the second explicit line, on a soft-wrapped line and on the last line of a vertically scrolled field. The probe begins each sequence from its recorded value and collapsed selection. It types Pinyin via Win32 `SendInput`, cancels with Escape, chooses the first candidate with `1`, and uses a reset field to compare IME-owned Return with the next plain Return. The fixture separately records real winit IME events, the committed value and editor callbacks. UI Automation (UIA) reads the edit bounds, text selection, value and focus.

The desktop runner changes the input layout on the fixture HWND and checks foreground ownership before every key. It first attempts UIA focus. If Windows refuses activation it clicks a verified point inside the owned test window and restores the pointer. It restores the original foreground and the fixture layout, and verifies the original layout and clipboard sequence. The screenshot crop is the owned client rectangle in physical screen pixels. The pixel pass measures the opaque candidate surface and the blinking caret in separate frames. It excludes the candidate shadow. Keep all captures and traces under the main checkout's ignored `.project-local` directory.

## Reproduce

Use PowerShell 7 on Windows with an installed Microsoft Pinyin profile. From a clean source checkout, build the external example before acquiring the desktop lock. Use a fresh staging directory on the development host.

```powershell
$project = 'E:/Dev/chrovelleaf'
$out = "$project/.project-local/windows-ime-editor-placement"
$build = 'C:/Temp/chrovelleaf-ime265'
New-Item -ItemType Directory -Path $out, "$build/stage" -Force | Out-Null
cargo package --offline --locked --no-verify --target-dir "$build/package"
$archive = "$build/package/package/chrovelleaf-0.1.0.crate"
node tools/check-consumer-package.mjs --audit --archive $archive
tar -xf $archive -C "$build/stage"
node --input-type=module -e 'import {stageFixture} from "./tools/distribution/consumer.mjs"; stageFixture(process.cwd(), "text-fields", process.argv[1], "chrovelleaf-0.1.0");' "$build/stage"
$env:CARGO_TARGET_DIR = "$build/target"
cargo build -j2 --offline --locked --manifest-path "$build/stage/fixture/Cargo.toml" --features ime-editor-trace,fixture
$consumer = "$build/target/debug/chrovelleaf-text-fields.exe"

& "$project/tools/with-desktop.ps1" -Program (Get-Command pwsh).Source -ArgumentList @(
    '-NoProfile', '-File', 'tools/check-text-fields-ime.ps1', '-EditorPlacement',
    '-Fixture', $consumer, '-Output', "$out/desktop-base.json"
)
node reference/measure-windows-ime-editors.mjs "$out/desktop-base.json" "$project/reference"
```

Use a different output name with `-Moved` to measure the same profile after moving the client by 120 × 70 physical pixels. Add `-Scale 1.5` to measure the Slint scaling override independently of the display DPI. Re-run the pixel pass on each receipt. Install the pinned browser dependencies under the reference directory before running the headless sequence.

```powershell
node reference/ime-editors-browser.mjs "$project/reference" "$out/browser"
```

## Windows desktop observations

The tested 165-member archive came from revision `09a48a3c9283686234a0b4cb7b319ae80ecb0be7` with SHA-256 `968127146e9fbd25e64d9fbf60f0731e9dc525381ba183ad12c6dd74fe9c3fda`. The December 3, 2026 runs used Windows 11 x64 25H2 build 26200.8655, the installed Microsoft Pinyin `08040804` profile with `ChsIME.exe` 10.0.26100.8328, Slint 1.19.1 with winit 0.30.13, the software renderer, Courier New and the system's dark candidate surface. The monitor DPI reported by `GetDpiForWindow` was 96.

Typing `shijie` or `nihao` produced winit preedit and UIA showed the marked text at the original insertion point. The application value and edit count stayed fixed. Escape cleared preedit and the candidate surface, leaving the selection offset, value and focus in place. Winit reported an empty commit on cancellation and the application emitted zero edits. Pressing `1` committed `你好` at the original caret, with one edit. The first Return during composition committed `nihao` with one edit, retaining focus and leaving TextField acceptance and TextArea line count alone. The next Return accepted TextField exactly once or inserted one newline in TextArea. UIA reported the committed text and advanced selection offset after candidate selection and IME-owned Return. Restoration of the original foreground, input layout and clipboard sequence passed.

UIA reported each Edit rectangle and a collapsed text selection. `TextPattern.GetSelection().GetBoundingRectangles()` returned no caret rectangle. The UIA candidate lookup and cross-process `ImmGetCandidateWindow` returned no rectangle or anchor. The table therefore uses UIA for the editor and offset, and the captured blinking caret and opaque candidate panel for screen placement. Rectangles use physical screen pixels in left, top, right, bottom order with the last two edges excluded.

| Case | UIA offset and editor | Painted caret | Candidate for `nihao` | Candidate for `shijie` |
| --- | --- | --- | --- | --- |
| Single line | 5 · (94, 134, 384, 162) | (136, 140, 137, 156) | (137, 157, 776, 191) | (137, 157, 714, 191) |
| Second explicit line | 17 · (94, 237, 384, 296) | (144, 255, 145, 273) | (145, 274, 784, 308) | (145, 274, 722, 308) |
| Soft wrap | 47 · (94, 237, 384, 296) | (228, 255, 229, 273) | (229, 274, 868, 308) | (229, 274, 806, 308) |
| Last line, scrolled | 211 · (94, 81, 384, 296) | (203, 277, 204, 295) | (204, 296, 843, 330) | (204, 296, 781, 330) |

At scale 1 the client rectangle moved from (48, 71, 1048, 471) to (168, 141, 1168, 541). Adding (120, 70) to both corners of each rectangle reproduced the moved values for every case. The scrolled editor's reported top moved from y = 237 to y = 81 relative to the unscrolled Edit in the baseline window. Its last-line caret remained within the 102 logical-pixel TextArea height. At both placements, the two candidate panels started one physical pixel to the right of the painted caret's left edge and one below its bottom.

At Slint scale 1.5 the moved client measured (168, 141, 1668, 741). Winit continued to report scale 1 and Windows reported 96 DPI, so this tests application scaling. A first attempt lost foreground during candidate observation and stopped at the input guard. A fresh instance completed the four cases below.

| Case | UIA editor | Painted caret | Candidate for `nihao` | Candidate for `shijie` |
| --- | --- | --- | --- | --- |
| Single line | (237, 235, 672, 277) | (300, 245, 302, 268) | (301, 270, 940, 304) | (301, 270, 878, 304) |
| Second explicit line | (237, 390, 672, 478) | (313, 417, 314, 444) | (314, 445, 953, 479) | (314, 445, 891, 479) |
| Soft wrap | (237, 390, 672, 478) | (439, 417, 440, 444) | (440, 445, 1079, 479) | (440, 445, 1017, 479) |
| Last line, scrolled | (237, 156, 672, 478) | (401, 450, 402, 477) | (402, 478, 1041, 512) | (402, 478, 979, 512) |

The scaled single-line candidate panel began two physical pixels below the caret. The TextArea cases remained one pixel below. Both panels began one physical pixel to the right of the caret's left edge in each case. Per-monitor DPI transitions, additional Windows IMEs and other operating systems remain untested in this probe.

### Independent insertion checks

The comparison intersects the window client rectangle with the UIA Edit bounds and uses the two unscrolled Notes samples to establish an independent Notes viewport. The baseline, moved and scaled Notes viewports were (94, 237, 384, 296), (214, 307, 504, 366) and (237, 390, 672, 478). It requires the entire painted caret to fit within the applicable viewport. The caret-free blink frames provide the visible text rows. For the scrolled case the comparator also measures the repeated text prefix and uses the translated UIA Edit top to relate the visible row to its document row. The three profiles reported 156, 156 and 234 physical pixels of scrolling. The independent caret y intervals in document line 12 were [277, 295), [347, 365) and [450, 477).

The comparator resolves the UTF-16 insertion offset against explicit newlines and against word breaks computed from the UIA editor width. The M field token is 14 logical pixels. The installed Courier New `cour.ttf` reports a 1229-unit advance at 2048 units/em for the printable ASCII text through `cmap` and `hmtx`. The soft-wrapped text begins its second visual row at offset 31, making the insertion at offset 47 column 16. Columns are counted from zero. The single-line, explicit-line and scrolled cases occupy columns 5, 6 and 13. Their x positions follow from the visual line start and the independent UIA left edge. The candidate checks run after the viewport, row and column checks.

The original frozen and fresh Windows captures passed for all three profiles. Replacing the set with four copies of the single-line capture fails the four-ID check. Relabeling the copies fails the expected explicit-row check. Moving the caret and both candidate panels down by 20 pixels fails the viewport check. A shared horizontal shift of 40 pixels fails the column check, and a shared vertical shift inside the viewport fails the row check for each of the four cases.

```powershell
node --test reference/measure-windows-ime-editors.test.mjs
```

## Pinned Chromium comparison

Chromium 141.0.7390.37 ran the locked S2 1.8.2 fields in an 800 × 680 en-US viewport. S2 `src/TextField.tsx` uses a browser input or textarea. The fixture stages composition through Chromium's DevTools Protocol (CDP). Explicit cancellation restored the original text and selection focus in all four cases. Explicit commit inserted `你好` at the target selection, and the following ordinary Enter submitted the title form or inserted a newline in Notes. Chromium reported an intermediate change on preedit and another when cancellation restored the value. A key dispatched separately by CDP while preedit was active submitted the title form or inserted a newline in Notes. The follow-up compared candidate selection, keyboard ownership and screen coordinates using real Microsoft Pinyin in visible pinned Chromium. [Windows Pinyin in the browser reference](windows-ime-editor-reference.md#observed-windows-endpoints)
