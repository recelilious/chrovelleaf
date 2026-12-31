// SPDX-License-Identifier: Apache-2.0
import {cargoPin, registryAvailability} from './install.mjs';
import {repo} from './publication.mjs';

export function agentGuide({baseURL,entries,put,doc,icon,code,esc,firstWindow,active,anchors,windows,editorLab}) {
  const {archive, archiveName, bundleName, bundleDigest, digest, evidence, release, releaseLabel, releaseNotes,
    revision, source, version, preview, registryUpload} = active;
  const install = preview ? 'Use the verified local candidate archive. Wait for registry publication before using the crates.io pin.'
    : registryUpload ? 'Use the exact crates.io build dependency shown in the guide. Use the verified GitHub archive if you need a local path.'
    : 'Verify the release archive.';
  const pin = preview || registryUpload
    ? ` Keep the exact Chrovelleaf pin at "=${version}" with default-features = false.`
    : ` Point the build dependency at the unpacked library and require version = "=${version}".`;
  const task = `Use Chrovelleaf ${releaseLabel} to build a native Rust + Slint desktop UI with winit. Read the setup guide below before editing. If you cannot access it, ask me for chrovelleaf.md.

Check the existing project structure, target OS, Slint versions and build script first. Keep existing windows, bindings and application state. For a new app, start with the Save button example.

${install} Pin Slint and slint-build to 1.19.1.${pin} Register chrovelleaf::library_paths() and import controls from "@chrovelleaf". Use native Slint controls. Keep stock Slint unless the task needs an extended behavior such as one-step text replacement undo.

Build locally. Check mouse and keyboard behavior where available. Report changed files, commands, results and anything you could not test.`;

  const contextURL = baseURL+'agents/chrovelleaf.md';
  const prompt = task.replace('below', preview ? 'in the attached local chrovelleaf.md' : 'at '+contextURL);
  const contextBase = preview ? '../' : baseURL;
  const indexBase = preview ? '' : baseURL;
  const lesson = firstWindow.split('[Continue to the settings panel]')[0].trim();
  const snippets = [...lesson.matchAll(/```\w+\n([\s\S]*?)\n```/g)].map(m=>m[1]);
  if (snippets.length!==5) throw Error('First window example changed');
  const checks = preview ? `${registryAvailability(active)} Use the retained local files and their matching \`SHA256SUMS\` for this preview.

- \`${archiveName}\` · SHA-256 \`${digest}\`
- \`${bundleName}\` · SHA-256 \`${bundleDigest}\`` :
    `${registryUpload ? `${registryAvailability(active)} The registry build dependency is \`${cargoPin(active, false)}\`. Use the verified GitHub archive for a local build or the matching extended bundle for extended behavior.\n\n` : ''}For a local installation, compare each download with its filename entry in [SHA256SUMS](${archive}SHA256SUMS) before extraction. Pin the unpacked path to version \`=${version}\`.

- [\`${archiveName}\`](${archive+archiveName}) · SHA-256 \`${digest}\`
- [\`${bundleName}\`](${archive+bundleName}) · SHA-256 \`${bundleDigest}\``;
  const context = `# Chrovelleaf ${releaseLabel} integration guide

Native Rust and Slint, winit backend. Windows 11 x64 is supported. The stock first window was verified with Rust 1.95. Linux is Beta. Both ${preview ? '0.1.0' : releaseLabel} profiles ran on WSLg Wayland and XWayland. Earlier builds ran on virtual displays. macOS is unsupported and has earlier compile checks only.
React Spectrum examples on the documentation site show upstream behavior in a browser. They do not run the native library. No React, npm, JavaScript or WebView belongs in the native application for this integration.

## Before changing an existing app

- Confirm the desired task, target OS, workspace layout, Slint version, renderer and UI entry point. Preserve unrelated files and configuration.
- The example below is a fresh application. In an existing app merge dependency entries and build steps. ${registryUpload ? 'Match the version on any existing Chrovelleaf dependency.' : 'Adjust the relative path from the consuming Cargo.toml to the verified archive directory.'}
- Register the library on the existing slint_build configuration and compile the existing root .slint file. Keep the app’s backend selection, windows and event loop. Adapt the example to existing callbacks and models.
- Check actual Slint property and callback names in the pinned sources. React props are not Slint API names.
- Respect the app's Cargo.lock. Run cargo check, then cargo run --locked after initial resolution. Report any untested platform or interaction.
- Release notes: ${releaseNotes}
- Source: ${repo}/tree/${revision}
- Component index: ${contextBase}components/
- Settings project: ${contextBase}guides/settings-panel/
- Platform support: ${contextBase}platforms/
- Frozen downstream results: ${evidence}
- Machine-readable links: ${contextBase}llms.txt

## Windows host and modal actions

- A stock Slint 1.19.1 application with one Windows window can opt in to the \`windows-host\` feature on the runtime dependency for menu capture cancellation, NumberField Tab handoff and system preference updates. Keep the same exact Chrovelleaf version and ${registryUpload ? 'source' : 'path'} as the build dependency. Keep existing low-level adapters for applications with their own event loop. [Windows host setup](${source}docs/windows-host.md)
- For stock dialogs, use one \`OverlayFocusHost\` per window, use \`background-enabled\` for background commands, opt in with \`guard-actions: true\` and bind child commands to \`actions-enabled\` alongside their original eligibility. Apply the same eligibility to custom accessibility callbacks. Stock Slint can expose covered content as disabled or readable. The extended profile adds full provider-tree isolation. [Guarded dialog setup](${source}docs/overlays.md#stock-modal-commands)

## Editing behavior in ${releaseLabel}

- Use the extended workspace for one-step undo of selection replacement. Stock Slint 1.19.1 records deletion and insertion separately. [Replacement history](${source}docs/text-fields-verification.md#selection-replacement-history)
- To dismiss a fine-pointer \`TableView\` edit without an \`edit-canceled\` callback, set \`notify-on-fine-escape: false\`. Existing handlers keep the default behavior. Explicit Cancel and coarse-pointer Escape still notify. [Table editing rules](${source}docs/tables-contract.md#model-and-input)
- For stock NumberField navigation on Windows, call \`remember_before_clear()\` immediately before the focused custom sibling explicitly clears focus. The opt-in handoff lets Shift+Tab pass ${windows.focus}. ${windows.fallback} [Custom focus handoff](${source}docs/numberfield-stock-tab.md#when-the-host-explicitly-clears-a-sibling) · [Windows regression](${source}docs/numberfield-stock-tab.md#${windows.regression})
- ${windows.table} [Table accessibility limits](${source}docs/tables-accessibility.md#adapter-limits)

## Release downloads

${checks}

# New application walkthrough

${lesson}
`;
  put('agents/chrovelleaf.md',context);
  put('llms.txt',`# Chrovelleaf

> Independent Spectrum 2 controls for native Rust and Slint applications. ${preview ? registryAvailability(active) : registryUpload ? `Use Chrovelleaf ${version} from crates.io or GitHub Releases.` : `Use the GitHub ${releaseLabel} archive.`} Interactive browser demos run Adobe React Spectrum and are behavior references only.

## Start here

- [${preview ? `${releaseLabel} frozen source` : `${releaseLabel} release and archives`}](${release})
- [Release notes](${releaseNotes})
- [Native agent setup, full files and verification](${indexBase}agents/chrovelleaf.md)
- [First window](${indexBase}guides/first-window/)
- [Settings panel](${indexBase}guides/settings-panel/)
- [Platform support](${indexBase}platforms/)
- [Windows host setup](${source}docs/windows-host.md)
- [Guarded dialog setup](${source}docs/overlays.md#stock-modal-commands)${preview ? '' : `\n- [Archive checksums](${archive}SHA256SUMS)`}

## Build a screen

- [Navigate a file tree](${indexBase}components/TreeView/) · [Rust controller](${source}examples/tables/src/main.rs) · [Slint presenter](${source}examples/tables/ui/main.slint)
- [Switch documents](${indexBase}components/Tabs/) · [Keep panel state](${indexBase}components/TabPanel/)
- [Switch a view](${indexBase}components/SegmentedControl/) · [Choose one permission](${indexBase}components/RadioGroup/) · [Toggle one setting](${indexBase}components/ToggleButton/)
- [Rank Quick Open results](${source}docs/menus.md#asynchronous-results)
${editorLab ? `- [Check which document receives an edit](${source}docs/two-files/README.md)
- [Resize a pane](${source}docs/splitter.md) · [Show scroll position](${source}docs/scroll-indicator.md)
- [Highlight search hits](${source}docs/collections.md#highlight-search-results) · [Mask a password](${source}docs/text-fields-contract.md#masked-entry)
- [Separate progress, labels and live status in a long list](${source}docs/two-files/updates.md)
- [Verify keyboard choices and the request permission in Rust](${source}docs/two-files/choices.md)` : ''}

## Slint imports

${entries.map(e=>'- ['+e.name+']('+indexBase+'components/'+e.name+'/)').join('\n')}
`);
  doc('agents/','Use with your agent','AI integration',`<p>Give your coding assistant the exact release, native build steps and a working example. Start with the prompt or attach the Markdown guide if your agent cannot open links.</p>
  <section class="agent-files"><div><strong>Chrovelleaf · ${releaseLabel}</strong><span>Setup, source files and checks</span></div>
    <a class="primary" href="~/site/agents/chrovelleaf.md" download="chrovelleaf.md">Download guide</a></section>
  <h2>Copy the prompt</h2>
  <div class="prompt" data-snippet="Agent instructions">${esc(prompt)}</div>
  <h2>Describe your app</h2>
  <p>Add the platform, the files your agent should edit, the controls you need and what should happen when someone uses them. For example, adapt the <a href="~/site/guides/settings-panel/">settings panel</a> to an existing project.</p>
  <blockquote>In my Windows 11 app, edit <code>ui/export.slint</code>. Use a radio group for PDF or PNG and a checkbox for metadata. Keep the existing export callback. Tab should reach Apply, and Space should commit the draft settings.</blockquote>
  <h2>Check the integration</h2>
  <p>${preview ? `${registryAvailability(active)} Verify the retained local <code>${archiveName}</code> against its <code>SHA256SUMS</code> before extracting.`
    : registryUpload ? `Use the exact crates.io dependency below. To work from a local path, use the <a href="${archive+archiveName}">${releaseLabel} archive</a> and verify <a href="${archive}SHA256SUMS">SHA256SUMS</a>.`
    : `Use the <a href="${archive+archiveName}">${releaseLabel} archive</a> and verify <a href="${archive}SHA256SUMS">SHA256SUMS</a>. The extracted library sits beside the example app. For existing projects, adjust the relative path and merge the entries into the existing files.`}</p>
  ${code(snippets[1],'toml','Cargo.toml')}
  ${code(snippets[2],'rust','build.rs')}
  ${code(snippets[3].split('\n')[0],'slint','ui/main.slint')}
  <p>Check that the app selects winit once. Run <code>cargo check</code> and then <code>cargo run --locked</code>. In the <a href="~/site/guides/first-window/">first window example</a>, press Tab and Space. The Save label should change to Saved.</p>
  <p>The live web examples show Adobe’s original behavior. The application uses Rust and Slint. It needs no React, browser or WebView.</p>
  <h2>More context</h2>
  <p><a href="~/site/llms.txt">Agent link index</a> · <a href="~/site/components/">Slint APIs</a> · <a href="~/site/platforms/#${anchors.upgrade}">${releaseLabel} editing changes</a> · <a href="${source}docs/windows-host.md">Windows host</a> · <a href="${source}docs/overlays.md#stock-modal-commands">Guarded dialogs</a></p>`);
}
