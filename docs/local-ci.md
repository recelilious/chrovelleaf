# Local continuous integration

Install Rust, Node 24 and tar. On Windows, provision the pinned browser and fixture dependencies once as described in [the reference guide](reference.md). The suite covers upstream integrity, token generation, the distribution archive and the Windows reference profile. Set CARGO_TARGET_DIR to reuse a local build cache. Run the [Fedora protocol checks](linux-wslg.md) inside the WSLg session.

Run `node tools/local-ci.mjs` from the repository root with Node 24 and tar installed. The selected checks are listed in `project/local-ci.json`. The scope check verifies the npm archives, reproduces the export inventory from a fresh temporary extraction and checks task dependency integrity. The first run downloads locked archives into the ignored project-local directory. Subsequent runs reuse them.

For a reviewed, pushed commit run `node tools/local-ci.mjs --report`. Windows publishes the `local/verification` commit status and Linux publishes `local/verification/linux`. The runner checks that the reviewed commit remains clean at case boundaries and publishes success after the entire suite is complete. A closed project quota gate stops execution at the next boundary. Windows checks its packaged native drag source and drop target. Fedora checks the receive-only Wayland profile, then builds the packaged consumer with both Wayland transfer directions enabled. Separate X11 library and packaged-consumer checks cover the outgoing X11 source.

Windows CI launches an isolated executable with the menu capture and OLE drop target features enabled. It checks that a consumer can load the Win32 imports without a Common Controls v6 application manifest. [Windows menu capture verification](menus-verification.md#windows-mouse-queue-and-capture)

The local plan runs picker viewport and menu pointer, motion and focus comparator tests on both hosts. They exercise the evidence checks with synthetic inputs. For new platform observations, use the [picker viewport procedure](picker-clock-viewport-verification.md#reproduction) and [menu routing procedure](menus-verification.md#animated-submenu-routing-comparison).

## Run the public consumer without a desktop

Run the same check on Windows or Fedora with the following command.

```sh
node tools/check-consumer-package.mjs --example public-api --features public-api --run -- --offscreen
```

The runner packages the library, builds the example outside the checkout
and renders 20 pages with Slint's software renderer. It checks each page
marker, 136 control initializations, the ListView row key and the order of
the output. A missing control fails even if its name remains on the page
inventory. This check uses an in-memory window. Use the [winit
procedure](release-verification.md#downstream-public-api-smoke) for native
window and display evidence.

## Resume an interrupted run

Save the `Local CI run` ID printed when a run starts. The primary checkout stores its receipt in `.project-local/ci/<commit>/<run-id>.json`, including when running from a linked worktree. Each case boundary atomically records the ordered completed prefix. An `active` entry identifies an unfinished or failed case. Replace `RUN_ID` with the saved value.

```sh
node tools/local-ci.mjs --resume RUN_ID
node tools/local-ci.mjs --resume RUN_ID --report
```

Use the same clean commit, operating system, architecture and ordered check configuration. The runner verifies the receipt using the primary checkout's local receipt key and starts a new run with a separate ID and a `resumedFrom` reference. Passed cases and valid platform skips in the prefix are reused. The first unfinished or failed case runs again. If the old runner or its current child is still active on the same host, wait for it to exit before resuming.

Windows records the process creation time. Linux and WSL record the kernel boot ID and process start ticks. This lets the runner distinguish a reused PID from the process in the receipt. On other platforms or when the OS identity cannot be read, the runner conservatively treats an occupied PID as active. [Windows process creation time](https://learn.microsoft.com/windows/win32/api/processthreadsapi/nf-processthreadsapi-getprocesstimes) · [Linux process start time](https://docs.kernel.org/filesystems/proc.html)

Historical receipts remain available for inspection. Resumption requires the signed receipts produced by the current runner. A fresh run without `--report` can still validate local edits, with its receipt marked ineligible for reuse. Keep the receipts and the key under the ignored primary checkout.

Exercise the runner with `node --test tools/local-ci.test.mjs`. Its temporary repositories and mock GitHub client leave the project coordinator's runs and commit statuses untouched.

The plan also exercises license profile selection and replays synthetic Breadcrumbs, ComboBox, NumberField and Popover records, including damaged captures. These tests check how the comparators handle missing states, identities and timestamps. Windows uses the pinned reference dependencies to regenerate and compare the eight Popover arrow masks. Collect live client evidence separately using the [packaged application procedure](linux-public-consumer.md#keep-the-archive-and-display-records-together).

The packaged menu installer check runs a standalone offscreen application with the default row callbacks and host overrides. The accessibility composition check runs the extended table preparer against a source archive and checks the patches for Disclosure, Table and Tree together. Populate the pinned Slint and AccessKit archives on a fresh host with `cargo fetch --locked --manifest-path examples/consumer/Cargo.toml` before running that check.

Before merging, run the checks of each affected package from the PR head and again on the integration head. Include the commit, target, renderer, command and result in the review record. The local validation scripts are the CI entry points. The public repository accepts external contributions, so execution on this workstation is initiated by its local coordinator after reviewing the source.
