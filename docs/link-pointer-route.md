# Link and LinkButton pointer routing

## Pinned reference

Spectrum 2 1.8.2 `Link` passes its press handler to the React Aria Components Link. The public S2 Link omits `isDisabled`. S2 `LinkButton` uses the same React Aria Components Link and exposes its disabled state. React Aria `usePress` checks the primary button and whether the pointer was released over the target. `useLink` runs the press handler before it offers the click to the router. The configured React Aria router intercepts same-origin navigation with an omitted or `_self` target and without a download or held modifiers. The native `navigate` callback passes the requested destination to the application for every committed activation with an href. [S2 Link](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Link.tsx) · [S2 LinkButton](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Button.tsx) · [S2 Provider](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Provider.tsx) · [React Aria usePress](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/interactions/usePress.ts) · [React Aria useLink](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/link/useLink.ts) · [React Aria routing](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/utils/openLink.tsx)

## Results

The stock test package was built from Chrovelleaf revision `8d7267eafd8adf255e6b75d9187767458ef08bcf`. The consumer uses Slint 1.19.1. The audited Cargo archive contains 173 members, with SHA-256 `19d11abc6632f833abfa81ca4adec13fce34845793efa51ba0ddd885eabda6a1`. The comparison required no implementation change. The [injected-palette replay](action-system-palette.md#reproduction) remains the evidence for system-color rendering and fallback.

| Gesture | Pinned Chromium 141.0.7390.37 on Windows | Stock native host callbacks |
| --- | --- | --- |
| Primary release inside | Exactly one Spectrum press. An enabled anchor follows the local destination by default. With the router installed, an eligible current-target anchor calls it after the press. An explicit `_blank` opens a separate local target with or without the router. | Nonempty href routes exactly once before `activated()`. The route receives the configured href and omitted, `_self` or `_blank` target. Action-only Link activates without a route in either presentation. |
| Control, Shift, Alt or Meta held at release | One press with the held flag. All four bypass the React Aria router. Control and Shift reached a separate local target. Meta followed the default target in this Windows Chromium run. Alt produced no local destination request, new target or recorded download here. | One route for an enabled href, with the corresponding flag, then activation. The application chooses whether to open a destination and where. |
| Control released before primary up | The press carried no modifier. Current-target navigation followed the ordinary unmodified path. | The route carried no modifier and preceded activation. |
| Middle | Trusted `auxclick`. Enabled anchors reached a separate local target. There was no Spectrum press or router call. | No route or activation. |
| Secondary | Trusted `contextmenu`. There was no local destination, Spectrum press or router call. | No route or activation. An application that provides context actions supplies its own handler. |
| Press inside and release outside | Trusted press and release events landed on different elements. No Spectrum press, local destination or router call. | No route or activation. |
| Disabled LinkButton | The `aria-disabled` span retained the href attribute and produced no press, router call or local destination. | Neither disabled LinkButton nor the native disabled Link extension routed or activated. |

Both Chromium presentations matched for the enabled anchor pair and for the action-only pair. The separate pinned palette replay also checked the existing paired decoration and input assertions. Chromium context-menu evidence is its DOM event delivery. Native evidence is real application windows with events directed through Slint's window dispatcher. Physical pointer hardware, browser menu chrome, host-built context menus, live OS contrast settings, macOS and physical Linux desktops were outside this run.

### Local receipts

| Client | Result | SHA-256 |
| --- | --- | --- |
| Chromium 141.0.7390.37 and Playwright 1.56.1 | 126 cases with default browser navigation and the local router logger | `1599c93204c7790a6f5bbfbd916505747868e10c5cf92c4816d4705dea145200` (JSON report) |
| Windows 11 build 26200, winit/software | 72 cases, scale 1 | `30ea6220d909ae98eb19adfa2a3cc8db42e0a7b352f3db9b2f9790cc9dae2405` (executable) |
| Fedora 44 under WSLg 1.0.73, Wayland | 72 cases, frameless. The configured `xdg_toplevel` committed a shared-memory buffer on the projected socket. | `5a2a0b398f5a1a92f1ad2d4ad2c5aa93f00b1446070a6282647ff85ccd2aea68` (executable) |
| Fedora 44 under WSLg 1.0.73, XWayland | 72 cases, frameless. The mapped X11 window belonged to the fixture process on the projected XWayland socket. | `64b9927d5f5d4bbe2e1f500306171bb01ce8922824b528c691927ca71391d87d` (executable) |

Both WSLg runs recorded a software-rendered window and exit code 0. All 72 callback traces matched across the three native clients. The initial Wayland run completed the callback checks and committed a buffer but exited before the smoke tool recorded the renderer's periodic report. The fixture now stays open long enough for that report.

## Reproduction

Run `node reference/link-pointer.mjs <output-directory>` with the locked dependencies from `reference/package-lock.json` installed. Set `ACTIONS_REFERENCE_DIR` to use an existing installation of that lock. The runner checks package versions and git revisions, launches Playwright 1.56.1 Chromium headlessly, and intercepts requests in memory at one fixture origin. The fixture's content policy blocks external resources. The local route logger records the request, original page location and Chromium DevTools page targets. The fixture disables HTML dragging only for the release-outside gesture so both trusted pointer events reach the fixture. The log contains 126 unique asserted cases. Each middle and secondary case requires a trusted event targeted at the sample. Every Alt case requires an empty download log. Run `node reference/link-palette.mjs <output-directory>` separately for the paired paint and input baseline.

Audit the frozen Cargo archive with `node tools/check-consumer-package.mjs --audit --archive <archive>`. Unpack it into a scratch workspace. Run the staging command from this checkout. The scratch directory must already contain the extracted `chrovelleaf-0.1.0` directory.

```sh
node --input-type=module -e "import {stageFixture} from './tools/distribution/consumer.mjs'; stageFixture(process.cwd(), 'actions', process.argv[1], 'chrovelleaf-0.1.0');" "/path/to/scratch"
```

Build the staged `link-pointer` example with `--offline --locked --example link-pointer` using default features on Windows. On Fedora build each protocol separately with `--no-default-features --features wayland` or `--no-default-features --features x11`. Keep the resulting binaries separate. Run `SLINT_BACKEND=winit-software` with the desktop guard on Windows. For each WSLg protocol run `tools/linux/smoke.py --require-exit --logs <new-directory> <protocol> -- <binary>` through `tools/with-linux.ps1 -Desktop`. Build through the ordinary Fedora session slot before acquiring the desktop lock. Each native log prints one ordered host callback trace per case. Failed assertions exit the fixture with a nonzero status.

For Windows queue input and the cursor reposition timing diagnostic, see [the system-queue integration results](link-windows-pointer-input.md#results).
