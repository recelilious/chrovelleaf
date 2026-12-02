# Project charter

Chrovelleaf will provide native Adobe Spectrum 2 controls that another Rust and Slint application can import into its own Slint UI. Use winit for windowing on Windows, macOS, Linux Wayland and Linux X11. The distributed runtime must operate without a browser, WebView, React or JavaScript. Chrovelleaf is an independent third-party project.

## Upstream scope and evidence

Use `@adobe/spectrum-tokens` for design data and the actual behavior of the public base controls in `@react-spectrum/s2` as the reference. Pin both packages to exact versions, artifact integrity and immutable source revisions. Inventory the public exports, classify components and supporting parts, and account for every entry. Build a coverage matrix per control with applicable variants, sizes, themes, states, input behavior, dependent parts and validation evidence for each platform. Identify unknowns explicitly.

Generate local design parameters reproducibly from the pinned upstream data. Keep a traceable mapping from tokens through generated values to each component property. Match typefaces and typography, spacing, icon geometry, colors, borders, corner radii, shadows and overlay stacking. Match animation triggers, direction, easing, duration and interruption or reversal mid-transition.

Cover mouse interaction, keyboard navigation, focus movement and restoration, overlay placement and dismissal, scrolling, text editing, IME composition, accessibility semantics and reduced-motion preferences. Official React examples may run locally as development references. Compare identical themes, fonts, sizes, DPI and input sequences. Record specific causes of differences, including platform font rasterization. Check redistribution terms separately for fonts, icons and every other imported asset.

## Delivery order and ownership

The launch chat creates the independent repository and hands the project to a new local root chat running the latest available Astra. The root's first assignment is research into upstream scope, implementation risks, platform differences, licensing and acceptance methods. Next configure the local environment, Git workflow, CI and GitHub Projects Kanban. Development, builds, tests, project scheduling and Windows notifications run on the local machine. Keep CI consistent with local execution. Use the signed-in GitHub account and prefer the GitHub CLI.

Work contract-first. Define the public Slint API, token mappings, state transitions, keyboard and focus behavior, rendering and animation rules, accessibility contracts and test contracts before splitting implementation work along dependency boundaries. The root owns shared interfaces, resolves conflicts, reviews and merges PRs, and schedules successive batches until the library is usable, verified and distributable.

Assign independently deliverable work to separate, traceable leaf chats using the latest available Sol. Root and leaf chats may dispatch subagents. Default to 6.1 Sol, use 6.2 Sol for complex assignments and Terra for simple assignments. Choose reasoning effort by task and record the selected model and effort. Use GitHub Projects to track every task with its issue, owning chat, dependencies, acceptance conditions and PR. Keep a machine-readable schedule in the repository with the chat tree, ownership, blockers and resume points. Use project-local opaque chat aliases for public documentation if necessary and resolve them to actual chat IDs on the host.

The maintainer authorizes project-scoped chat creation, task assignment, board updates, reviews and merges. Make routine decisions autonomously. Request a specific user action only for authentication, additional permissions or Codex UI operations that require the user.

## Account quota and background operation

The root owns quota policy for the entire project. Use real readings available on this host. For a shared account, count its snapshot once across root, leaf chats and subagents. Among all applicable limit windows, use the highest reported percentage consumed.

- Above 60%, deliver a native Windows notification once per affected window and threshold. Include usage, window and the reset time when available.
- Above 80%, pause the entire project, close dispatch, checkpoint and promptly pause active work, persist resume locations and send a native Windows notification.
- During a quota pause, retain lightweight background checks. On recovery, resume from the saved checkpoints. Prefer a local mechanism that does not invoke a model to poll. Report unavailability explicitly if the host cannot read actual quotas. Keep private account data and transient machine state local.

## Validation and release

Use the local graphical desktop for visible examples, focus changes, mouse and keyboard input, screenshots and animation recordings. Exercise IME candidate windows, focus restoration, dragging and cross-window interactions. Serialize any tests that control the keyboard or mouse.

Inspect installed WSL2 distributions and WSLg, and provision Rust, Linux build dependencies, fonts and graphics as needed. Compile and test, then run real clients through both WSLg/Wayland and WSLg/XWayland. Record the actual environment, window system and renderer. Arrange native Linux measurements for high-refresh presentation timing, input latency and compositor-specific differences. Track macOS and each other target independently. Distinguish compilation, unit tests, observed behavior and physical measurements.

Provide English development rules, architecture, build instructions, component documentation, contributor guidance, scheduling notes and AI participation disclosure. Choose an open-source license compatible with Slint and dependencies. Retain required third-party licenses and attribution. Check the contents of the distributed package and build a clean downstream Slint consumer using those contents.

Every control needs a runnable example and reproducible visual and behavior checks. Review for accuracy and performance, including actual frame times at high refresh rates, input latency, many instances, long-list scrolling and idle resource usage. Keep implementation status, platform verification and known differences separate. Claim 1:1 parity only for the conditions supported by the evidence.
