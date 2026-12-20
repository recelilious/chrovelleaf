# Release verification

The [Preview 8 candidate](next-preview.md) passed all six [downstream checks](next-preview.md#downstream-results) at `3d3ed4f7`. Use the [candidate pin and file digests](next-preview.md#use-the-candidate) to distinguish its archives from Preview 7.

[Rebuild a source archive](distribution.md#reproduce-a-retained-release-archive) · [Test all public imports](#downstream-public-api-smoke) · [Run a retained stock build](#run-a-retained-stock-build) · [Test an extended build](extended-workspace-verification.md#render-all-public-imports-from-an-extended-bundle)

For the published build, start with the [Preview 7 downloads and checksums](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.0-preview.7). The development archives below are identified by their own commits and hashes.

## Windows keyboard check for Preview 7

Two external applications used the [first-window guide](build.md#build-the-first-window) verbatim. One resolved its build dependency to the public Git commit `4afdc7c9214517cb6abaaea8842981c584c1fdcb`. The other used the extracted Preview 7 source crate with SHA-256 `d57d3dbb4520e15d6d9bfbecf24e449068bee079ba668a46f92c4075fc240ee7`. Both used Slint 1.19.1 and the winit software renderer.

On Windows 11, each executable ran twice with `-FocusWithTab`. UI Automation observed an enabled, initially unfocused **Save** button. A Tab message sent to the example window moved focus to it. Space changed its label to **Saved** while its runtime ID and keyboard focus held. Each executable also passed the UI Automation focus mode and a separate foreground run that sent Tab and Space through Windows Forms SendKeys after checking the foreground HWND before each input.

Three altered applications checked the probe. An initially focused button failed the Tab precondition. A button excluded from Tab navigation timed out waiting for focus. A button whose callback left the label unchanged timed out waiting for **Saved**. The input in these runs was simulated and the window contained one focusable control.

### Rust 1.95 on Windows

On 2026-12-12, the two [quick-start dependency options](build.md#build-the-first-window) built from fresh Cargo projects on Windows 11 x64 with Rust and Cargo 1.95.0 (MSVC). Each project kept the manifest header from `cargo new` and used the guide's Rust and Slint code. The first build used the registry with no application lockfile. The second ran `cargo +1.95.0 build --locked --offline` against the lockfile the first build created.

Both projects resolved Slint 1.19.1 and the same 317 registry packages in the Windows dependency graph. Cargo selected `parlance` 0.1.1 because 0.1.2 requires Rust 1.96. The build dependency came from the pinned Git commit in one project and the verified source archive in the other. Each executable ran twice through the Tab and Space check above.

A separate archived consumer built the Preview 7 [public API example](https://github.com/recelilious/chrovelleaf/blob/4afdc7c9214517cb6abaaea8842981c584c1fdcb/examples/consumer/examples/public-api.rs) with its checked-in `Cargo.lock` and the same Rust 1.95.0 toolchain. Both visible Windows processes traversed all 20 pages, mounted 136 distinct components and verified the Collection row. The observer matched each window to the built executable and recorded software-rendered frames and a successful exit.

To reproduce the full example, use the Preview 7 source checkout and unpack its verified crate into an empty directory outside the checkout. From the checkout root, run these PowerShell commands with `$outside` set to that directory.

```powershell
node --input-type=module -e "import {stageFixture} from './tools/distribution/consumer.mjs'; stageFixture(process.cwd(), 'consumer', process.argv[1], 'chrovelleaf-0.1.0');" $outside
cargo +1.95.0 run --locked --manifest-path "$outside/fixture/Cargo.toml" --features public-api --example public-api
```

## Stock application at 2f588d9

[This revision](https://github.com/recelilious/chrovelleaf/tree/2f588d911955c28a6dae6c52a6d5807d35f352da) includes the [interrupted submenu focus fix](menus-verification.md#focus-after-an-interrupted-child-action). The packaged README links to the three [official Adobe repositories](../README.md#adobe-spectrum-2-sources). Check those links against the source locks and the [distribution credits](distribution.md) with `node --test tools/distribution/distribution.test.mjs`. This local check compares link targets and revisions. It does not contact GitHub.

Windows 11 and Fedora 44 produced byte-identical copies of all three files with Cargo 1.96.0. The two bundles embedded the same 173-member crate and source audit. A Windows registry dry run reproduced the crate without uploading it.

| Artifact | Bytes | SHA-256 |
| --- | ---: | --- |
| Stock crate | 844,660 | `961ecbb0312b558e6cd7a6466382090f9e94c104bb994fc75f2364810e8671df` |
| Extended bundle | 931,230 | `1310021d877bf64d291a40337ae036d67bb8ef30be0d4f186bf0546983647a63` |
| Extended bundle with Divider placement | 931,300 | `d94cfc7d6651608878890c4da176e7bcc9342cf0591647bad092854dfb5e480d` |

The [stock comparison](#compare-saved-runs-across-clients) covered two Windows launches and one each on WSLg Wayland and XWayland. All three independent builds used the same lockfile and produced the same 20 pages, mounting 136 component instances and checking Collection data. The Linux executables also passed on private Weston and Xvfb displays. The extended bundles at this revision were checked for reproducibility only.

Fedora also checked the stock archive with all features and the external public API and native preference examples for Intel and Apple Silicon macOS targets. Both passed locked, offline Cargo checks. Neither ran on a Mac.

## Development archive at 0761b9e

[This revision](https://github.com/recelilious/chrovelleaf/tree/0761b9eef9e0a9dffa5675a97d6376cdd40f1a66) includes the menu boundary and constrained indicator fixes.

Windows 11 and Fedora 44 on WSL2 produced byte-identical archives with Cargo 1.96.0. Both extracted bundles contained the same 173-member crate and source audit. The Windows registry dry run reproduced the crate without uploading it.

| Artifact | Bytes | SHA-256 |
| --- | ---: | --- |
| Source crate | 840,964 | `f186ccc41476d0b4615568790e5a85c3dcf0b43add33bf7010f014ea92cdc8cc` |
| Extended bundle | 927,026 | `8cb0906591e25f69c76d3163f3ce4be9e3c481623f2288f8ae4adf5944c58b54` |
| Extended bundle with Divider placement | 927,084 | `f9a4c1216f4dd7199fc9f9c93494bc3db47181df6dc0d467287551ebb5cd32db` |

The [saved window checks](#replay-a-saved-window-check) used the launcher from [e0d97c4](https://github.com/recelilious/chrovelleaf/tree/e0d97c4bb0101bed3b392ef52078dab59db790eb). Each consumer initialized 136 component instances and verified Collection data on 20 pages.

| Application built from the archive | Windows 11 | WSLg Wayland | WSLg XWayland |
| --- | ---: | ---: | ---: |
| Stock | 2 runs | 1 run | 1 run |
| Extended | 2 runs | 1 run | 1 run |
| Extended with Divider placement | 2 runs | 1 run | 1 run |

The [cross-client comparison](#compare-saved-runs-across-clients) verified three separate executables per profile and a matching consumer lockfile across its three builds. All 12 launches produced the same ordered page output. The launch verifier rejected 57 altered inputs, including an incorrect executable digest, an unrelated window owner and mismatched connection traces. The comparison also rejected 12 incomplete, duplicated or mixed sets of real logs.

The same six Linux executables ran separately on headless Weston 15.0.1 with Pixman and X.Org Xvfb 21.1.26. Each run checked the executable digest, mapped window, software frame, ordered pages and successful exit. These six isolated runs are separate from the WSLg counts above.

Fedora checked the library with all features and the external public API and native preference examples for both Apple Silicon and Intel macOS targets. These were locked, offline Cargo checks. No macOS process ran.

Windows 11 completed 96 checks and Fedora 44 under WSL2 completed 84 in the same 103-entry local plan. The plan excluded seven checks on Windows and 19 on Fedora. Both signed results matched the archive revision and every ordered entry in the plan. [Local plan](https://github.com/recelilious/chrovelleaf/blob/0761b9eef9e0a9dffa5675a97d6376cdd40f1a66/project/local-ci.json) · [Verified results](https://github.com/recelilious/chrovelleaf/issues/11#issuecomment-7644304423)

These runs exercise the public import and rendering path. They do not measure physical presentation latency or verify every component interaction.

## Stock application at fc0cc1c

The [integrated development revision](https://github.com/recelilious/chrovelleaf/tree/fc0cc1c70c720d958fc2092e0c124895debe7e4f) includes the constrained date picker and menu reopening fixes. Windows 11 and Fedora 44 built identical 826,603-byte crates and identical source audit reports. The crate SHA-256 is `974de5c948b8f293abdcce74ccc89d06b3bab3b6d6ff2efdce168c8322149389`. All 171 repository files matched the Git blobs, including the original manifest. Cargo supplied the normalized manifest and Git metadata. A fresh package and the [Cargo registry dry run](distribution.md#reproduce-a-retained-release-archive) on Windows reproduced the retained bytes. The dry run ended without an upload.

The [retained stock check](#run-a-retained-stock-build) verified the same dependency lock and ordered page log across all three builds. Each separate application mounted 136 component instances and checked Collection data on 20 pages. The Windows executable ran twice in separate visible processes. The dedicated WSLg clients produced a Wayland frame callback and a viewable XWayland window. All four processes exited successfully. These results cover the stock profile. The extended builds and signed plan below use an earlier revision.

## Retained application at ebcbcd4

The [development revision](https://github.com/recelilious/chrovelleaf/tree/ebcbcd40679d24d4ae1a351251a9524743c9cf45) includes the menu and date picker timing changes. Windows 11 and Fedora 44 on WSL2 produced byte-identical source archives, audit reports and extended bundles using Cargo 1.96.0. A Windows registry dry run reproduced the crate without an upload. For the published preview, use the [Preview 7 checksums](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.0-preview.7).

| Development artifact | SHA-256 |
| --- | --- |
| Source crate, 173 files, 824,995 bytes | `589730d637157a94be9256b141908994a43fbfa6fee78ef47001ed7adfbfc707` |
| Extended bundle | `71bd8f7aad14baf3cd69d6401380cf0957ed30e78ca4f990e910bb68dbe5eaa0` |
| Extended bundle with Divider placement | `547e6ec95b9b481c234248427eba786b08436ec59f44a2785090ad8c6422a7d5` |

The [retained stock check](#run-a-retained-stock-build) used a separate Cargo application with registry Slint 1.19.1. Windows, WSLg Wayland and WSLg XWayland produced the same lockfile and ordered page log. Each native application mounted 136 components, checked the Collection row and exited after rendering all 20 pages. Two Windows processes ran the same executable. Substituting the valid crate from `74803fd` failed before launch. Wayland acknowledged a committed frame and XWayland reported a viewable window.

Both extended profiles passed the Windows workspace tests. The stock build, the extended build and the extended build with software Divider placement rendered the same 20 pages on Windows and both WSLg clients. Fedora also ran all three profiles on isolated Weston 15.0.1 (headless, Pixman) and X.Org Xvfb 21.1.26 displays. All six runs produced the expected page sequence and exited successfully.

Fedora compared all 173 extracted files with the retained crate before running locked, offline Cargo checks for Intel and Apple Silicon macOS. The public API example, native preferences example and library with all features passed on both targets. These checks cover compilation only. Physical Linux and macOS desktop validation remains open.

Both hosts completed the [101-entry verification plan](https://github.com/recelilious/chrovelleaf/blob/ebcbcd40679d24d4ae1a351251a9524743c9cf45/project/local-ci.json) at `ebcbcd4`. Windows passed 94 entries and skipped seven for other platforms. Fedora passed 82 and skipped 19. Both signed receipts matched the clean checkouts and the frozen plan.

## Integrated archive at 055c014

This [development snapshot](https://github.com/recelilious/chrovelleaf/tree/055c014b0218e7dfb3de0cd3773324880f0abb6e) includes the ActionBar palette changes and the optional fractional Divider renderer. For preview 7, use the [published checksums](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.0-preview.7).

Windows 11 and Fedora 44 on WSL2 independently built the same three files from clean checkouts with Rust and Cargo 1.96.0. The two source audit reports also matched byte for byte.

| Artifact | SHA-256 |
| --- | --- |
| Source crate, 173 files, 818,000 bytes | `ed7d126185e1f509d09e3b016382ab170ce84324f61536de46582e9393264234` |
| Extended bundle | `c92b443ce65c540d23006ca3c60f3cbebf2fb8f9caf7a266cf36f5859a30dece` |
| Extended bundle with Divider placement | `2d07a1f48d5f455fb6b9fb55d1c4e5100fda8926af399cbed26d13c8f157d0f2` |

The Windows [registry dry run](distribution.md#reproduce-a-retained-release-archive) produced the same crate without uploading it. Both bundles passed the standalone application and two-member Cargo workspace checks.

The external [public consumer](#downstream-public-api-smoke) completed all 20 pages on each path below. Slint 1.19.1 reported 136 distinct initializations and the ListView received its expected Collection row key.

| Host | Profiles and window evidence |
| --- | --- |
| Windows 11 | Stock, extended and extended with Divider placement. Each used the extracted crate and the expected Slint compiler. |
| Fedora 44 via WSLg | Stock winit/software on Wayland and XWayland. The projected sockets, Wayland buffer commit or visible X11 window, software frames and successful exit were verified. |
| Fedora 44 with private displays | The same two stock executables ran on headless Weston 15.0.1 with Pixman and X.Org Xvfb 21.1.26. Weston acknowledged a frame and Xvfb mapped the client window. |

Fedora also ran locked, offline `cargo check` for Apple Silicon and Intel macOS targets against the extracted crate. The public API example, native preferences example and library with all features passed on both targets. No macOS executable was linked or run. macOS remains unsupported.

These runs check construction and page rendering. They do not establish per-control visual parity, assistive technology behavior or physical display timing.

## Windows quick start at c287df8

The [development snapshot](https://github.com/recelilious/chrovelleaf/tree/c287df81fa5d2493015cc54375a151784f2f3526) produced a 173-file Cargo archive on Windows 11. It measured 817,125 bytes with SHA-256 `1409e37e28b0058d290f64017a381abcb73b9c98c561fb3ff4be42615fda42c2`. For preview 7, use the checksums on the [release page](https://github.com/recelilious/chrovelleaf/releases/tag/v0.1.0-preview.7).

This quick-start archive came from a clean Git working tree that still had CRLF endings in 68 packaged files. Another Windows checkout of the same commit produced SHA-256 `565431c53de9538218fd67406858f198c70513703d72560fa8ce994b4e337bb2`. Comparing all 173 payloads confirmed that only these line endings differed. The second copy of each affected file matched the Git blob byte for byte. Use the [source reproduction procedure](distribution.md#reproduce-the-same-source-archive-on-windows-and-fedora) for release candidates.

A fresh external application used the code blocks from the packaged quick start and the documented path dependency. Cargo metadata confirmed that the build dependency resolved to the extracted crate. The locked offline build used Slint 1.19.1, winit and the software renderer.

The [Windows probe](build.md#verify-the-first-window-on-windows) verified keyboard focus and a stable UI Automation identity as **Save** changed to **Saved**. A separate run confirmed the application was in the foreground before sending a simulated Space through the Windows input queue. Both runs used UI Automation to focus the button. They did not test physical keyboard input or traversal with Tab.

## Integrated archive at d91eba7

The [source revision](https://github.com/recelilious/chrovelleaf/tree/d91eba7a39fd5804c53cf066157b5a0534c69f88) includes the Popover arrow masks, ComboBox lookup changes and progress palette support. It also includes the NumberField focus patch in the optional workspace. Windows 11 and Fedora 44 produced byte-identical files and identical source audit reports. The crate contains 173 files, including eight generated arrow masks attributed to Chrovelleaf and React Spectrum 2.

| Artifact | Bytes | SHA-256 on both hosts |
| --- | ---: | --- |
| Cargo source | 809,332 | `dbb71b877dfc37884c18cab6f5364d3025a4a35742ed870a9f2435b05a049381` |
| Extended workspace | 891,129 | `8848f7e07baecbce9940b6ec634b14f7a0e9de26c841b9eb369532b0a46960e2` |
| Extended workspace with Divider placement | 891,196 | `8c0ee37633145645de9df40406ee1902d5e8b3e91eaf1bb35118ca82a887c284` |

The Windows registry dry run reproduced the source bytes and stopped before upload. Both extended bundles passed the independent Cargo workspace tests. The external application resolved the extracted library as a build and runtime dependency on Windows. It rendered 20 family pages, mounted 136 distinct instances and checked the Collection model on Win32, WSLg Wayland, WSLg XWayland, headless Weston 15.0.1 with Pixman and X.Org Xvfb 21.1.26. The four Linux records match the staged executables, display connections, software frames and successful exits.

The first Wayland attempt lacked the session's runtime directory. A [process-local socket link](linux-wslg.md#missing-wayland-runtime-directory) reached the original WSLg compositor. The first private X11 server timed out before the client started. A fresh Xvfb instance passed the same readiness and client checks. These observations cover software rendering in the specified environments. Physical Linux displays and compositor timing remain unverified.

Fedora also ran locked Cargo checks against the extracted package for `aarch64-apple-darwin` and `x86_64-apple-darwin`. Both targets passed the public API and preferences examples and the library's all-feature check. These checks did not link or launch a macOS application. macOS remains unsupported.

Both signed local CI records cover the same 99-entry plan.

| Host | Passed | Skipped | Run history |
| --- | ---: | ---: | --- |
| Windows 11 | 92 | 7 | Completed in one run |
| Fedora 44 | 80 | 19 | Resumed after 32 recorded entries and reran the failed check |

The first Fedora run stopped in the offscreen ActionBar test. The sample scheduled for 80 ms into entry showed the resting position at 218 px. A 250 ms host delay reproduced the failure on Windows. The Fedora resume passed on the original revision, which still had this timing sensitivity.

The [subsequent fixture fix](https://github.com/recelilious/chrovelleaf/pull/377) controls the clock during offscreen collection checks. Against this archive, all 16 frames matched with and without the injected delay on each host. The native Windows run retained wall-clock timing and accepted keyboard activation 135 ms into dismissal. These regression checks used the updated fixture outside the original CI run.

[Reproduce the packages](distribution.md#reproduce-the-same-source-archive-on-windows-and-fedora) · [Run the external application](linux-public-consumer.md#keep-the-archive-and-display-records-together) · [Prepare the extended workspace](extended-workspace.md)

## Combined archive check at 490af7a

Fresh Windows and Fedora 44 checkouts produced byte-identical Cargo archives, source audit reports and both extended bundle variants. The source includes the revised indicator labels and Breadcrumbs keyboard behavior. The extended bundles include the Windows presentation changes. Only the placement variant selects the optional Divider renderer. [Source snapshot](https://github.com/recelilious/chrovelleaf/tree/490af7a273f88d2fbaf035c2f7a6359e6184c58a) · [Bundle preparation](extended-workspace.md)

| File | SHA-256 on both hosts |
| --- | --- |
| Cargo source | `a9fa0199ade9a96d02795acc5196b8f263bb0e732d12cc6bf2fd61d8e5ba72bf` |
| Extended workspace | `f872dffa2a0a513854785d5d4985559cb224174af2ff795e134b5170b81d1d27` |
| Extended workspace with Divider placement | `f09dd96e1be7cab102eaf0b9770a24d499f0bf31b14161d934f9b5f2c6ff3a24` |

The [local CI records for this commit](https://github.com/recelilious/chrovelleaf/commit/490af7a273f88d2fbaf035c2f7a6359e6184c58a) cover the 94 checks defined at that revision. The signed Windows result contains 87 passes and seven platform skips. Fedora 44 recorded 76 passes and 18 platform skips. Both plans finished without failures.

An external application built from the Cargo archive rendered all 20 family pages, mounted 136 distinct component instances and checked the Collection model on each path below. Every run exited successfully. The protocol checks also matched each running Linux process to its staged executable by SHA-256.

| Host | Window path | What the run established |
| --- | --- | --- |
| Windows 11 | Win32 | The packaged library loaded and the software renderer drew every page marker. |
| Fedora 44 in WSL2 | WSLg Wayland and XWayland | Both clients connected to the projected displays and produced a drawable window and software frames. |
| Fedora 44 in WSL2 | Weston 15.0.1 headless with Pixman and X.Org Xvfb 21.1.26 | Each private server ran the same executable as the corresponding WSLg client. |

These checks establish that an application can import the archive and draw each page. Use the [component index](components.md) for visual and interaction comparisons. [Reproduce the Fedora runs](linux-public-consumer.md#keep-the-archive-and-display-records-together)

Both Apple targets (`aarch64-apple-darwin` and `x86_64-apple-darwin`) passed locked Cargo checks for the public API and preferences examples and for the library with all features. These were cross-compilation checks from Fedora. macOS remains unsupported.

### Retained consumer records at dba72a0

The separate [archive at this revision](https://github.com/recelilious/chrovelleaf/tree/dba72a021237357015b25b7ae632146c54800af3) had SHA-256 `6fcd8ec1ee5a0c1103b1b7d100f43e8d736f92ba1c4b9820f94a0466260960b4`. The Windows source audit and both Fedora audit files agreed on all 165 members. The two commands in the [Fedora guide](linux-public-consumer.md#keep-the-archive-and-display-records-together) built fresh executables for each pair of servers. All four logs contained the 20 page markers in order and the final Collection check. Each receipt recorded a software frame, a connection to the expected server and exit code 0.

The first Windows packaging attempt used an older checkout with CRLF in several Rust files despite a clean Git status. Its crate digest differed from Fedora's. The fresh checkout applied the repository's LF rules and reproduced the Fedora archive. For a release rebuild, check the working-tree line endings with `git ls-files --eol` and use a fresh checkout when they differ from the attributes. [Reproduction instructions](distribution.md#reproduce-the-same-source-archive-on-windows-and-fedora)

## Serde refresh at fe836cf

The Fedora registry dry run for `06e3b93` compiled the package and stopped before upload. The release check rejected warnings for three yanked Serde packages. After updating those entries, the online dry runs for `fe836cf` completed on Windows and Fedora without yanked-package warnings. The 23 affected manifests also resolved offline with locked versions on Windows. [Registry sources and license comparison](release-licenses.md#serde-registry-refresh)

Windows and Fedora independently generated identical source audit reports and archives at this revision. The Windows workspace test exercised the extracted bundle. A separate Windows date-locale consumer built from the archived crate and passed nine isolated interaction cases across eight locales and six zones. [Source snapshot](https://github.com/recelilious/chrovelleaf/tree/fe836cfc454ddcfee5cac49f0cb69781bd5b2e86)

| Archive | SHA-256 on both hosts |
| --- | --- |
| Cargo source | `854424c0bfd1572c597511ab54c3fdb2c13c9fce8a237b12b20d71e098726ff5` |
| Extended workspace | `9c1b5d94455d5f5cdea7886989c89741d23a34ec652746dde0e9b6d8ca6c4456` |

## Combined Windows focus verification at df24179

The merged source tree at `df24179` matches the complete tree used to assemble the joint test bundle at local commit `8363f9c812391e94343c39920d0388acc7d0ea88`. The tree object is `3853fb21b9de8a769aa26914b2c888300e3abadc`. The bundle SHA-256 was `5e2afc2c44c23211b99e3bf1e277188cc828f4bd372f81bc7a35b078e9751e69`. Separate external menu and Form workspaces selected the same prepared sources. [Merged source](https://github.com/recelilious/chrovelleaf/tree/df24179)

The menu consumer passed the submenu sequence and 17 editable virtual-list stages. Initial probes found a window from the correct process with an empty provider tree. The same symptom occurred on the standalone menu fix. Enumerating the windows distinguished the titled 640 × 470 application window from the untitled 16 × 16 winit helper, and the correct window exposed the named editor. [Menu provider verification](menus-accessibility.md)

The cold Form run passed eight phases. At 47 ms after the first invalid submit, cached and live UIA focus properties both identified the invalid Title and its Spanish error. At 63 ms NVDA submitted the localized error and separate invalid state to the synthesizer. This run measured software events on Windows. [Form focus verification](form-first-invalid-status.md)

## Integration snapshot at 06e3b93

The 93-entry local verification plan finished on both hosts. Windows passed 86 checks and skipped seven for other platforms. Fedora passed 75 and skipped 18. The resumed runs reused verified prefixes of 76 and 90 entries respectively. Both final receipts matched the pinned revision, ordered plan and clean checkout. The online Fedora publication check separately reported withdrawn Serde versions. [Replacement dependency audit](#serde-refresh-at-fe836cf)

The external Fedora consumer built separate Wayland and X11 executables from the archived crate. Each ran on its projected WSLg display and a private display (Weston for Wayland and Xvfb for X11). All four runs rendered 20 pages, mounted 136 visual components and verified the Collection binding. The public API and host preference examples and the library with all features passed Cargo checks for Intel and Apple Silicon macOS targets from Fedora. Native macOS execution remains unverified.

Windows and Fedora independently packaged revision `06e3b93cdae53415a30f0d1f3c0aefb3c2675972`. Fedora fetched this public commit into a fresh ext4 checkout. The 165-member Cargo archives matched byte for byte (781,256 bytes, SHA-256 `7d829bc574cc6d0b0e15f0357b4498254c2f9297f6475f1a8b83a934b16ccd7c`). A Windows downstream resolved the extracted manifest, built with Cargo locked and offline in release mode, and passed grouped menu filtering, keyboard selection and host-provided callbacks. A separate application resolved the exact public Git revision, opened a Windows winit software window and rendered all 20 pages, 136 components and the Collection binding. [Public consumer source](https://github.com/recelilious/chrovelleaf/tree/06e3b93cdae53415a30f0d1f3c0aefb3c2675972/examples/consumer)

A separate Windows application extracted that Cargo archive into a fresh directory and resolved it for both the build and normal Rust dependency roles. It enabled the public API and native preferences features, built locked and offline, and exited successfully after rendering 20 distinct families. Their page counts summed to 136 controls and the Collection data check passed. The executable SHA-256 is c7d53991c61a827284c03f8aedecf22e665162f54428a2960d20190b7ba47df6.

An online Windows Cargo publication dry run verified the locked package, compiled the archive and stopped before upload. Its 165-member source archive matched the SHA-256 above. [Cargo publishing guide](https://doc.rust-lang.org/cargo/reference/publishing.html)

Both hosts produced the same 26-member extended bundle (848,441 bytes, SHA-256 `fe2ee3f50abbd88d586da94535e225e2ea4a21894313a19e04597b1351548ffe`). Its embedded crate matched the standalone archive on each host. The extracted workspace test passed on Windows and Fedora, including standalone and workspace-member selection, repeat preparation, modified inputs and compiler/backend dependency role checks. [Extended workspace guide](extended-workspace.md)

## Source preview 7 at 4afdc7c

This native Slint source preview is pinned to `4afdc7c9214517cb6abaaea8842981c584c1fdcb`. The standard Cargo archive exports 136 components and the Collection data type through `@chrovelleaf`. The optional 26-member source bundle prepares an existing Cargo workspace for extended accessibility and overlay behavior with Slint 1.19.1.

Windows 11 and Fedora 44 independently assembled identical Cargo archives and extended bundles. Both hosts verified crates.io publication dry runs and the extracted workspace tests. The 88-entry local plan completed with 82 passes and six platform skips on Windows, and 71 passes and seventeen platform skips on Fedora.

An external application built from the source archive rendered all 20 pages, mounted 136 controls, verified Collection and exited on Windows, WSLg Wayland, WSLg XWayland, private Weston and private Xvfb. A separate public Git consumer also completed all 20 pages on Windows. The first-window guide built from this Git revision and changed Save to Saved on Windows and on both projected Fedora clients.

The prepared workspace ran two native windows with a modal over an exiting collection ActionBar. Windows UI Automation and AT-SPI on both WSLg paths verified that requests to covered actions produced no callbacks. The sibling window remained actionable. Both close orders restored provider focus. The stock Windows comparison exposed the covered actions. The measurement used slowed animation.

Intel and ARM macOS coverage consists of Cargo checks of the public examples and all library features. Physical macOS and Linux desktop runs remain outstanding. Registry publication is pending.

[Build and import the library](https://github.com/recelilious/chrovelleaf/blob/6186bf895b9513c84796a7e75aaa851018f604d6/docs/build.md) · [Prepare an extended workspace](https://github.com/recelilious/chrovelleaf/blob/4afdc7c9214517cb6abaaea8842981c584c1fdcb/docs/extended-workspace.md) · [Combined provider comparison](https://github.com/recelilious/chrovelleaf/blob/f60c804d2c790cd59687beb1c18326d5201ccd8d/docs/modal-collection-action.md)

The first private X11 attempt ended before client launch when Xvfb took longer than two seconds to answer the server identity query. The replay used the same client executable and the corrected readiness probe. It identified standalone X.Org Xvfb 21.1.26 and completed all 20 pages. [Xvfb startup and regression tests](https://github.com/recelilious/chrovelleaf/pull/294)

The four files staged in the GitHub draft `v0.1.0-preview.7` were downloaded to a new directory. Each name, byte length and SHA-256 matched the local file and the corresponding GitHub asset.

| Download | Bytes | SHA-256 |
| --- | ---: | --- |
| chrovelleaf-0.1.0.crate | 770608 | `d57d3dbb4520e15d6d9bfbecf24e449068bee079ba668a46f92c4075fc240ee7` |
| chrovelleaf-extended-0.1.0-v1.tar.gz | 838801 | `034eec86c3afe87cfbb77808630c47e1bf802d89879562f80fb7ccb627fec34e` |
| source-audit.json | 69083 | `c63430d084c01537141b56e0a0fbd06decef6fb543821b9adbddcabb0107485e` |
| SHA256SUMS | 277 | `d615d9524c39bc0e1e4b328c6a95dbf85b03f10091c41d167bfb15b769380916` |

Three optimized menu configurations ran from this archive on both Windows and Fedora. The full collation data appeared in the default localized executable on each host. [Optimized menu binaries and notices](release-licenses.md#optimized-menu-binaries-on-windows-and-fedora)

## Source preview 6 at 408980c

This source preview targets commit `408980c7c04c7c1eb3e50bc456a2868040f92bb4`. An external Slint 1.19.1 application can import the library through `@chrovelleaf`. Use the source crate for the standard runtime or the optional preparation bundle for the extended accessibility and Popover exit behavior. Both use native windows.

Windows and Fedora independently produced identical crate and bundle bytes. Both hosts verified Cargo registry dry runs for the source crate. The external archive consumer mounted 136 controls across 20 pages and exercised the Collection data type on Windows 11, Fedora through WSLg Wayland and XWayland, a private Weston compositor and a private Xvfb server. A Windows external application also built and ran from the public Git revision. The signed 84-entry plan passed 78 checks on Windows and 68 on Fedora, with six and sixteen platform-specific skips respectively.

The optional bundle contains 24 members. The Windows and Fedora workspace checks verified its extracted payload and dependency selection. A separate packaging of the identical prepared sources exercised native separator semantics and accessible Popover children during exit on Windows UIA and both WSLg AT-SPI paths.

Intel and ARM macOS coverage consists of Cargo checks. Native macOS execution, physical Linux presentation and remaining component-level differences are open. The preview is staged as GitHub draft `v0.1.0-preview.6`. All four attachments were independently downloaded and verified against their local sizes and SHA-256 digests. The Cargo package has not been published to crates.io.

[Build and import the library](https://github.com/recelilious/chrovelleaf/blob/6f760b17a7702681fcf037cea558bdbc194ef106/docs/build.md) · [Prepare an extended workspace](https://github.com/recelilious/chrovelleaf/blob/6173d4cfecc1c6d467c99e9ea0edd249f7ccddb5/docs/extended-workspace.md) · [Cross-host bundle reproduction](https://github.com/recelilious/chrovelleaf/blob/6341865617bfc83180039231081a3d2389868d22/research/extended-bundle-reproduction.json)

| Download | Bytes | SHA-256 |
| --- | ---: | --- |
| chrovelleaf-0.1.0.crate | 755471 | `33d536883bf8347b0561b77a00337a9368f677e21227199bf854992c1db1a030` |
| chrovelleaf-extended-0.1.0-v1.tar.gz | 820105 | `9f9789deed4d7f10e596e8bb2407a44ae99cb6e9d17af8547f25500c64a3303c` |
| SHA256SUMS | 277 | `b86682188ef3f4d6ee5b2c5fd96b8bed016abdfd5aff46c82ddfc66579440082` |
| source-audit.json | 68801 | `2803ce643e3b5e9d16a4644ab0776fe9cafc435390c9d4684b321c1b0f8dad41` |

The prepared source tree SHA-256 was `a95fa8f67c59c725e94ffba03afcd3a1c644b44a686c4c74ab973032de6ee0d7` in both extended packagings. The canonical packaging changed the README and its manifest digest. The first-window guide verified the Save action through Windows UIA and through AT-SPI on the protocol-specific WSLg Wayland and XWayland builds. All three used the public Git dependency with default library features disabled. [Extended workspace verification](extended-workspace-verification.md) · [Component acceptance](release-acceptance.md)

## Downstream source verification at e04f0bd

Windows and Fedora 44 independently packaged revision `e04f0bde1faa2527bbede2913230eb6f376ec630`. Each source archive contained 163 members and 729,568 bytes, with SHA-256 `b396b126181d376476e5ffa2d5964610eb8224a2d5eda29f6d153327d64f3099`. The two source audits matched every member. Each host also generated the same bytes in a Cargo registry dry run. [Source revision](https://github.com/recelilious/chrovelleaf/tree/e04f0bde1faa2527bbede2913230eb6f376ec630) · [Archive verification commands](distribution.md)

An external Slint application resolved its build and runtime dependencies to the unpacked archive. Each of the following runs visited 20 pages, mounted 136 distinct controls and exercised the Collection data type.

| Display path | Evidence from the external consumer |
| --- | --- |
| Windows 11 | The winit/software client completed its assertions and exited successfully. |
| Fedora 44, WSLg Wayland | The Wayland-only client connected to the projected socket, configured a toplevel and committed a shared-memory buffer. |
| Fedora 44, WSLg XWayland | The X11-only client connected to the projected socket and mapped a viewable window. |
| Fedora 44, private Weston 15.0.1 | The same Wayland binary configured a toplevel on the headless Pixman compositor and received a frame callback. |
| Fedora 44, private X.Org Xvfb 21.1.26 | The same X11 binary mapped a window on the standalone server. |

Both Apple Rust targets passed Cargo checks of the external public API and native preference examples and the library with all features. Physical macOS and Linux desktop behavior remains open. The signed local suite completed all 79 entries on both hosts. Windows passed 77 and skipped two platform entries. Fedora passed 63 and skipped 16 platform entries. The Fedora run resumed after rebuilding a damaged cached dependency. The release draft `v0.1.0-preview.5` targets this exact revision. Its crate, per-file source audit and checksum manifest were downloaded and compared with the local originals. [Component-level validation and gaps](release-acceptance.md) · [Local verification plan](https://github.com/recelilious/chrovelleaf/blob/e04f0bde1faa2527bbede2913230eb6f376ec630/project/local-ci.json)

At later revision `ebbc34fa9ddaaff03daaebdefd676c927bfbcbda`, Fedora ran four additional local plan entries. The incoming/outgoing Wayland and outgoing X11 feature profiles each passed their library contracts and built their external transfer application from the package archive. These entries belong to the later 84-entry plan. [Updated local verification plan](https://github.com/recelilious/chrovelleaf/blob/ebbc34fa9ddaaff03daaebdefd676c927bfbcbda/project/local-ci.json)

## Local verification at 8394003

The signed Windows run for this revision completed 75 checks and skipped the two Fedora-specific checks. It resumed after a temporary registry connection failure. The Fedora run for this revision stopped after 32 passes and four platform skips when the build filesystem returned an I/O error. Its terminal receipt records the failure. Subsequent revisions require their own local suite results. [Committed verification plan](https://github.com/recelilious/chrovelleaf/blob/839400378c79e1a627bf9af18a77dba4821c84df/project/local-ci.json)

## Source preview 4 at 6f70c48

Windows and Fedora independently packaged commit `6f70c48296973b46c9ac4d750544327c8a760a87`. Both 161-file archives and their complete per-file inventories matched. The archive is 418,078 bytes and its SHA-256 is `5c6dfaa0d4ee855eb01d4ef4ce42e039b85efcad8d7037b55829b572d0bcd4fc`. Each host also produced identical package bytes during its Cargo registry dry run. The GitHub prerelease draft `v0.1.0-preview.4` holds the archive, checksum and source inventory. All three remote sizes and digests matched the retained files. [Frozen source](https://github.com/recelilious/chrovelleaf/tree/6f70c48296973b46c9ac4d750544327c8a760a87)

The external application built against the extracted source rendered all 20 pages, mounted 136 component instances and checked the Collection binding on Windows, WSLg Wayland, WSLg XWayland, private Weston/Pixman and Xvfb. A second Windows run recorded the matching executable digest and exit code zero. Windows passed 39 all-features library tests and 18 distribution and license tests. Fedora type-checked the extracted library with all features and both public API and preferences examples for Intel and ARM macOS. Native macOS execution and physical Linux desktop validation remain outstanding. [Component acceptance at preview 4](https://github.com/recelilious/chrovelleaf/blob/6f70c48296973b46c9ac4d750544327c8a760a87/docs/release-acceptance.md)

## Source preview 3 at 9fcfcec

The GitHub prerelease draft `v0.1.0-preview.3` stages the native source crate, SHA256SUMS and source-audit.json from `9fcfcece36c448a180d246ff2dfa42db9b4dc2c0`. All three remote asset sizes and SHA-256 digests matched the local files. Windows and Fedora independently produced the same 400,225-byte source archive and matching inventories for its 160 members. The archive SHA-256 is `acd0b2e7259cd130dd4179b2beacf4c43cfb218859124e30ce83d5d2ce3e228b`. The Windows registry dry run verified the identical bytes and emitted no yanked-package warning. [Source snapshot](https://github.com/recelilious/chrovelleaf/tree/9fcfcece36c448a180d246ff2dfa42db9b4dc2c0)

The external consumer compiled against the extracted crate. Its Windows software window and its Fedora windows on WSLg Wayland, WSLg XWayland, private Weston and private Xvfb each rendered 20 pages, mounted 136 named components and checked Collection data. The two projected clients recorded their own PID, executable digest, socket, software frame and successful exit. Windows passed 38 all-feature library tests and 16 distribution and license tests. Fedora checked the library with all features and the external public API and preferences examples for Intel and ARM macOS. The Apple checks ended before linking. The component index gives the comparison scope on each tested platform. [Index at preview 3](https://github.com/recelilious/chrovelleaf/blob/9fcfcece36c448a180d246ff2dfa42db9b4dc2c0/docs/components.md)

## Release lock verification at 45e795f

The external consumer and tool locks at `45e795faf1cb92407aefef0f382a9c6faf5fcf64` resolve pin-project-lite 0.2.19. Each of the 23 lockfiles changes only that package's version and registry checksum. The online Cargo publish dry run verified the 395,902-byte crate and stopped before upload. The archive contains 160 members and has SHA-256 `7b8f5b860c4f84b0e1b70d581da192f3c991be82c3db46059f8bd99f37f8a7f5`. The dry run emitted no yanked-package warnings. The license review covers the source dependency sets for optional overlay capture on Windows and Wayland and the Windows drop target. [Exact archive and lock checks](https://github.com/recelilious/chrovelleaf/pull/152) · [Optional profile licenses](https://github.com/recelilious/chrovelleaf/blob/45e795faf1cb92407aefef0f382a9c6faf5fcf64/docs/release-licenses.md#release-lock-refresh-and-optional-profile-review)

## Public consumer at 31ffe65

Independent Windows and Fedora builds at `31ffe6509ed0a2aa03a7f2e6a7a6036b7a6ac9ee` produced a 395,890-byte archive with SHA-256 `0867fefa5bf9a6e99907a9ec29df2a5ff092fbecf02439cf16ce38cf001ce59c`. Both per-file audits verified all 160 members. A standalone application imported the library from the extracted crate and visited all 20 example pages. Each run mounted the 136 named components and checked the Collection model. [Example at the measured revision](https://github.com/recelilious/chrovelleaf/tree/31ffe6509ed0a2aa03a7f2e6a7a6036b7a6ac9ee/examples/consumer)

| Runtime | Evidence checked |
| --- | --- |
| Windows winit/software | The application traversed the ordered page markers and passed its component and model assertions. |
| Fedora WSLg Wayland and XWayland | Separate protocol-specific applications connected to the projected sockets. Each receipt ties the executable hash and PID to the connection trace, a rendered window, frame output and a successful exit. |
| Private Weston 15.0.1 and X.Org Xvfb 21.1.26 on Fedora | Weston returned a frame callback for a committed buffer. Xvfb mapped the client's window. The private-server harness checked client completion. |

A separate Rust application built the first-window guide from its pinned public Git dependency. All three application lockfiles resolved the exact revision. A focused Space press changed **Save** to **Saved** on Windows, and AT-SPI activation produced the same change on WSLg Wayland and XWayland. Windows passed all 72 applicable local CI checks on this revision. [First-window guide](build.md)

On Fedora, the extracted library with all features and the external public API and native-preferences examples passed Rust target checks for both Intel and ARM macOS. Native macOS execution still requires an Apple host. The Windows registry dry run reproduced the archive with a warning about the locked pin-project-lite version. The later 45e795f verification above covers its replacement.

## Integration snapshot at a6b1005

Windows and Fedora each packaged the reviewed source at `a6b1005cde71ebf3f9bf841d8c6f897b844121af` on its native filesystem. Both produced a 381,061-byte crate with 158 members and SHA-256 `5b3045d44bd6c6b0a9edc5cad0329d88ec7a307f0b06fd3dc9fdff266228b94a`. The per-file audits matched byte for byte. A Windows `cargo publish --locked --dry-run --registry crates-io` verified the same archive. The registry upload stopped at the dry run.

A separate application compiled its build and runtime paths against the extracted archive. The Windows winit/software client and four Fedora clients each rendered 20 page markers, mounted 136 named components and checked Collection data. The Fedora runs used WSLg Wayland, WSLg XWayland, a private Weston 15.0.1 headless/Pixman compositor and a private X.Org Xvfb 21.1.26 server. For each WSLg run, the receipt tied the executable hash to its client PID, connected socket, rendered window and successful exit. Every pinned upstream name also has a scoped comparison on Windows and both WSLg protocols. The component index describes which behavior or visual property each comparison covers. [Component index at this revision](https://github.com/recelilious/chrovelleaf/blob/a6b1005cde71ebf3f9bf841d8c6f897b844121af/docs/components.md)

An independent first-window application resolved the same public Git revision through Cargo. Windows UI Automation identified the application window by process and title, then a foreground Space press changed its button label from **Save** to **Saved**. The Wayland-only and X11-only Fedora builds both exposed the button to AT-SPI and changed the label after its native activation action.

Windows passed all 68 applicable local CI checks on this revision. Fedora 44 passed all 57 applicable checks on the same clean revision, including the final packaged Cards consumer. These included the native Windows drag-source contracts and the external transfer consumer built from the crate with that feature. Fedora verified all 18 generators that read the pinned gzip archives through standard input with GNU tar. [Local checks at this revision](https://github.com/recelilious/chrovelleaf/blob/a6b1005cde71ebf3f9bf841d8c6f897b844121af/project/local-ci.json)

From the same extracted package, Fedora also type-checked the external public API and native-preferences examples, then the library with all features, for both `aarch64-apple-darwin` and `x86_64-apple-darwin`. These checks ended before linking. macOS runtime and physical Linux desktop observations are outstanding.

## Reproducible source preview

The release draft `v0.1.0-preview.2` contains the audited source crate, SHA256SUMS and source-audit.json. The remote size and SHA-256 of all three assets matched their local files. The Windows host passed all 66 local CI checks configured for this revision. The package at `e31f5ecc637c246e644d73a7a521e2edbd7c3a38` has SHA-256 `6c21657235872b46f61b95132cdb80a2d9de5ef575c3042c1ded2d294da1274e`. Windows and Fedora produced identical archives from independent checkouts. A Windows registry dry run verified the same bytes. [Source reproducibility and commands](distribution.md#reproduce-the-same-source-archive-on-windows-and-fedora)

The external application built from this archive visited all 20 pages, mounted every one of the 136 components and checked the Collection model. The Windows winit/software client completed the assertions. The WSLg Wayland client configured a top-level and committed a shared-memory buffer, and the WSLg XWayland client mapped a viewable window. The same Fedora binaries completed the assertions on Weston 15.0.1 headless/Pixman and standalone X.Org Xvfb 21.1.26.

The external public API and native-preferences examples also passed Rust 1.96.0 target checks for both Apple architectures from this exact package, as did `cargo check --locked --all-features` on the extracted library. These checks stop before linking. macOS and physical Linux runtime evidence remains outstanding. [Apple target commands](platform-gaps.md#target-checks-from-the-public-api-archive) · [Private Fedora displays](linux-public-consumer.md)

## Earlier source preview

The 2 December 2026 release draft `v0.1.0-preview.1` stages the 150-file source crate from `f4367c23c69b1cbace5324b953cb1b6e194dc253`, its SHA-256 checksum file and the per-file source audit. The crate SHA-256 is `ff891f637c3c41651019f08333b045fa9ac6c90d8769486259f6e8d1a6c909e4`. GitHub reported the same digest after upload. The crate has no registry release at this checkpoint.

Separately built Windows, Fedora WSLg Wayland and Fedora WSLg XWayland consumers completed the twenty-page public API fixture from this exact archive. The Wayland client submitted a shared-memory buffer. The X11 client mapped a viewable window on XWayland. Each consumer checked every page marker and the Collection row binding before exiting. Per-control parity, physical Linux and macOS runtime have separate coverage records. [Component index](components.md) · [Platform observations](platform-gaps.md)

## Remaining acceptance work

From a source checkout, open the [release acceptance index](release-acceptance.md) to find family contracts, scoped evidence for each import, remaining checks on available hosts, and physical desktop work. The import rows share family and cross-platform checks. Regenerate the index after changes to scoped evidence or remaining checks.

~~~sh
node tools/release-acceptance.mjs
node tools/release-acceptance.mjs --check
node tools/release-acceptance.mjs --json
~~~

## Reproduce the scope check

Run the following commands at the candidate Git revision. The delivery report joins the named Slint exports to all scoped upstream controls and parts, their owning issues, and per-platform evidence. Re-export aliases count under the name used by downstream callers. Supplemental enums, theme globals and artwork stay outside the upstream count.

```sh
node tools/delivery-status.mjs
node tools/delivery-status.mjs --json
node tools/delivery-status.mjs --require-all-exports
```

The last command exits unsuccessfully while any public surface is missing. A public export can still have observable differences. Review the evidence links and the component guides for keyboard, accessibility, motion, typography and platform gaps. The report retains the separate statuses for source compilation, launch, behavior tests and reference comparison on each backend.

Build the candidate with its pinned inputs, generate the browser captures and run the local verification suite on that exact revision. Retain the `.crate` and SHA-256 after exercising an unpacked standalone application. Run the backend-specific comparisons and check the contents and attribution notices of the actual archive. Native macOS and Linux desktop observations belong in their corresponding platform records. WSLg and isolated virtual displays supply distinct evidence. [Build and archive commands](build.md) · [Local checks](local-ci.md) · [Coverage matrix](../research/coverage.json) · [Project release task](https://github.com/recelilious/chrovelleaf/issues/11)

For an executable or installer, retain the build-specific license inventory and notices with the release evidence. [Native application license inventory](release-licenses.md)

## Downstream public API smoke

The public consumer imports all 137 names from the locked upstream scope through
`@chrovelleaf`. It instantiates 136 components and binds `Collection` as a Slint
struct whose row model feeds a ListView. One window activates 20 family pages in
sequence. Each imported control reports its own name and page from its Slint
`init` handler. The ListView also reports the first row key from its bound
`collection`. After a software snapshot, the host checks the page marker and
compares the observed names with the expected set. A missing, duplicate,
late or misplaced initialization fails the run. The archive verifier checks
the page order and final model assertion on direct runs and full Linux
runs. With `--wslg --require-exit` the verifier reads the client log before
cleanup. Add `--wslg-logs DIRECTORY` to keep the evidence. The
[offscreen CI check](local-ci.md#run-the-public-consumer-without-a-desktop)
runs the same page assertions without opening a native window.
For the optional runtime, use the [extended source bundle check](extended-workspace-verification.md#render-all-public-imports-from-an-extended-bundle)
to verify the prepared dependencies and render the same pages in a separate application.

These checks cover public import, construction and page rendering. The marker
does not establish that every child is visible. Family-specific interaction,
accessibility and appearance evidence
remains in the coverage matrix. Browser reference comparisons, interaction
parity, and physical Linux presentation require separate tests.

```sh
node tools/generate-public-consumer.mjs --check
node tools/check-consumer-package.mjs --example public-api --features public-api
```

The archive verifier audits and extracts the candidate crate into temporary
storage, copies the existing standalone Rust example, and points its only
Chrovelleaf build dependency at the extracted archive. To reuse a retained and
audited artifact, pass `--archive ABSOLUTE_PATH`. To save the exact candidate
and print its SHA-256, pass `--save-archive DIRECTORY` from a clean checkout.
Replay a retained archive from the matching checkout so that the fixture and
distribution inventory correspond to the archived source.

On a graphical Windows desktop, run the consumer through all pages.

```powershell
./tools/with-desktop.ps1 -Program node -ArgumentList @(
    'tools/check-consumer-package.mjs', '--example', 'public-api',
    '--features', 'public-api', '--run'
)
```

Queue the two Fedora WSLg runs from Windows. `--require-exit` keeps the WSLg
probe running until the client completes after the probe has observed its
native window. The combined command holds the desktop lock during both
compilation and display checks. Use the [offscreen check](local-ci.md#run-the-public-consumer-without-a-desktop)
when the desktop is in use.

```powershell
& ./tools/with-linux.ps1 -Worktree $PWD -Desktop -Command 'node tools/check-consumer-package.mjs --example public-api --features public-api --wslg --require-exit'
```

Regenerate the fixture with `node tools/generate-public-consumer.mjs` when the
upstream inventory or family assignments change.

### Run a retained stock build

Use this check when you want to build from a specific `.crate` once and
open the **same executable** again. Start with a trusted source archive
and verify its published SHA-256. Use the corresponding inventory and
consumer example from the development checkout. Fetch dependencies once
on each build host with `cargo fetch --locked --manifest-path examples/consumer/Cargo.toml`.
The build and launch steps below work offline.

On Windows, set `$archive` to the full path of the crate. Choose a parent
directory outside the checkout with room for a fresh Cargo target.

```powershell
$outside = Join-Path $env:TEMP ("chrovelleaf-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $outside | Out-Null
node tools/native-semantics/check-public-api.mjs --stock $archive "$outside/build"
if ($LASTEXITCODE) { throw 'Stock build failed' }
& ./tools/with-desktop.ps1 -Program node -ArgumentList @(
    'tools/native-semantics/launch-public-api.mjs', '--stock',
    $archive, "$outside/build", "$outside/live"
)
```

For Fedora under WSLg, set `archive` to the Linux path of the same crate
and `outside` to a fresh directory on the Linux filesystem. Build each
protocol separately. Run the second loop inside a
[serialized desktop session](desktop-tests.md).

```sh
mkdir -p "$outside"
for backend in wayland x11; do
  node tools/native-semantics/check-public-api.mjs --stock "$archive" \
    "$outside/build-$backend" "$backend" || exit 1
done

for backend in wayland x11; do
  node tools/native-semantics/launch-public-api.mjs --stock "$archive" \
    "$outside/build-$backend" "$outside/live-$backend" "$backend" || exit 1
done
```

The retained build requires a clean Git revision in `.cargo_vcs_info.json`.
If Cargo omitted it, package from a clean checkout that the build host's
Git and Cargo can both read. The general inventory audit also accepts
source exports without Git metadata.

The build audits a private copy of the archive and checks the staged
application's build and runtime dependencies. Both must resolve to the
extracted library. Cargo must report registry Slint 1.19.1 and emit the
compiler, runtime and winit artifacts. The build saves `source-audit.json`,
`pages.log` and `receipt.json` after the offscreen checks.

The launcher checks both archive copies, the audit, lockfile, page log and
executable. It writes `native.json` only after observing a window, software
frames, all 20 pages and a successful exit. To repeat the desktop check,
keep the build directory and choose a new log directory.

On Windows the launcher records the process ID, start time, owner of the
visible window and SHA-256 of the running executable. On WSLg it matches
the client PID to its connection trace and checks for a successful connection
to the display socket. On XWayland the viewable window must also report the
same PID. Keep the raw trace with the logs. Only launch programs you built locally.

### Replay a saved window check

Keep the local build, its original source archive or extracted bundle and the
whole log directory. Add `--replay` before the original launcher arguments
to verify them again on the build host. This reads the retained files without
starting the application or sending input.

```powershell
node tools/native-semantics/launch-public-api.mjs --replay --stock $archive "$outside/build" "$outside/live"
```

```sh
for backend in wayland x11; do
  node tools/native-semantics/launch-public-api.mjs --replay --stock "$archive" \
    "$outside/build-$backend" "$outside/live-$backend" "$backend" || exit 1
done
```

For an extended build, replace `--stock` and the archive path with the
extracted bundle directory. Replay compares `native.json` with the build
receipt, revision, page output and raw window record. Windows uses
`window.json`. WSLg uses the protocol receipt and the full connection trace
for the recorded PID. Older logs without these fields need a fresh launch.
A successful replay confirms the saved observations, including the software
frame report. It cannot establish current desktop behavior or authenticate
files from an untrusted source.

### Compare saved runs across clients

First replay each log on its build host. Keep a complete Windows, WSLg
Wayland and WSLg XWayland log directory for the same archive or bundle.
The comparison must recheck the raw observations and require the same
source revision, profile digest, consumer lockfile and ordered offscreen
page output. Require a separate binary for each client. A repeated run
of the same client must use the same build and a different process record.
Compare stock, extended and extended with Divider placement separately.

This check uses local files after each build has been verified. It cannot
replace verification against the original build or authenticate a download.
Keep process logs and traces private.

After replay, run this command in the checkout. Each argument points to a
complete launch log directory. Additional directories can supply repeated
runs of any client.

```powershell
node tools/native-semantics/compare-public-launches.mjs "$logs/windows" "$logs/wayland" "$logs/x11" "$logs/windows-repeat"
```

The JSON summary identifies the crate or bundle manifest by SHA-256. It
reports the lockfile and page digests and counts distinct binaries and
processes. It omits local paths, process IDs and timestamps.

### Individual initialization check at 1bf899d

The revised consumer ran against the source archive from `1bf899d` (SHA-256
`e975d97312a9f4efb58239a165fc38f1c91cb22f917a783f8f5404e1e76fea4d`).
Windows ran stock Slint, the extended build and the extended build with the
optional Divider placement patch from that revision. Fedora ran the stock
client on WSLg Wayland, WSLg XWayland, private headless Weston and Xvfb.
All seven winit/software runs completed 20 pages with 136 initializations
and the expected ListView row key. In a separate Windows run, replacing
only the Divider with an empty rectangle preserved the page marker and
inventory. The host rejected the empty set of initialized controls on that
page. Earlier snapshots that counted page declarations provide evidence of
page rendering only, without individual initialization records.

### Audited candidate

The 2 December 2026 run used the crate made from `590d807` with SHA-256
`e5928d6583600775dc26b90fe154cdae798dc5d7c3ff05e59e4c254f64f703d3`.
The verifier audited 149 archive members. A separate Cargo project took its
Chrovelleaf build dependency from the extracted archive. The probe used
Slint 1.19.1, winit and the software renderer at scale factor 1. Each run
completed all 20 pages, mounted 136 components and checked the Collection
row. The WSLg probes required successful client exit after observing the
corresponding window protocol and an actual software frame.

| Environment | Result |
| --- | --- |
| Windows 11 build 26200 | Built from the audited archive and completed the native run. |
| Fedora 44 WSLg Wayland | Built separately for Wayland from the same archive. Connected to the Wayland socket, configured a top-level and committed a shared-memory buffer. |
| Fedora 44 WSLg XWayland | Built separately for X11 from the same archive. Connected to the X11 socket, verified the XWAYLAND extension and observed a viewable client window. |
| macOS and native Linux desktops | Untested in this check. |
