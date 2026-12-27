// SPDX-License-Identifier: Apache-2.0
import {readFileSync} from 'node:fs';

const archive = 'https://github.com/recelilious/chrovelleaf/releases/download/v0.1.0-preview.8/';
const digest = 'a3fdb817cf0d1045a544a4c1f6fd47bde1f49766cfb7aadea5c7d87c33e8ac9a';
const task = `Use Chrovelleaf Preview 8 to build a native Rust + Slint desktop UI with winit. Read the setup guide below before editing. If you cannot access it, ask me for chrovelleaf.md.

Check the existing project structure, target OS, Slint versions and build script first. Keep existing windows, bindings and application state. For a new app, start with the Save button example.

Verify the release archive. Pin Slint and slint-build to 1.19.1. Add Chrovelleaf as a build dependency, register chrovelleaf::library_paths() and import controls from "@chrovelleaf". Use native Slint controls only. The React Spectrum demos are for behavior reference.

Build locally. Check mouse and keyboard behavior where available. Report changed files, commands, results and anything you could not test.`;

export function agentGuide({baseURL,entries,put,doc,icon,code,esc}) {
  const contextURL = baseURL+'agents/chrovelleaf.md';
  const prompt = task.replace('below','at '+contextURL);
  const lesson = readFileSync('../docs/wiki/First-Window.md','utf8').replaceAll('\r\n','\n')
    .split('[Continue to the settings panel]')[0].trim();
  const snippets = [...lesson.matchAll(/```\w+\n([\s\S]*?)\n```/g)].map(m=>m[1]);
  if (snippets.length!==5) throw Error('First window example changed');
  const checks = `Preview 8 archive SHA-256: ${digest}
Use the Preview 8 release URL and compare with SHA256SUMS before extraction. Preview 7 has the same filename. The stock package is distributed through GitHub Releases. Do not substitute a registry package or the development branch.`;
  const context = `# Chrovelleaf Preview 8 integration guide

Native Rust and Slint, winit backend. Windows 11 x64 is supported. Linux is Beta with WSLg and virtual display checks. macOS has compile checks only and is unsupported.
React Spectrum examples on the documentation site show upstream behavior in a browser. They do not run the native library. No React, npm, JavaScript or WebView belongs in the native application for this integration.

## Before changing an existing app

- Confirm the desired task, target OS, workspace layout, Slint version, renderer and UI entry point. Preserve unrelated files and configuration.
- The example below is a fresh application. In an existing app merge dependency entries and build steps. Adjust the relative path from the consuming Cargo.toml to the verified archive directory.
- Register the library on the existing slint_build configuration and compile the existing root .slint file. Keep the app’s backend selection, windows and event loop. Adapt the example to existing callbacks and models.
- Check actual Slint property and callback names in the pinned sources. React props are not Slint API names.
- Respect the app's Cargo.lock. Run cargo check, then cargo run --locked after initial resolution. Report any untested platform or interaction.
- Component index: ${baseURL}components/
- Settings project: ${baseURL}guides/settings-panel/
- Platform evidence: ${baseURL}platforms/
- Machine-readable links: ${baseURL}llms.txt

${checks}

# New application walkthrough

${lesson}
`;
  put('agents/chrovelleaf.md',context);
  put('llms.txt',`# Chrovelleaf

> Independent Spectrum 2 controls for native Rust and Slint applications. Use the GitHub Preview 8 archive. Interactive browser demos run Adobe React Spectrum and are behavior references only.

## Start here

- [Native agent setup, full files and verification](${contextURL})
- [First window](${baseURL}guides/first-window/)
- [Settings panel](${baseURL}guides/settings-panel/)
- [Platform support](${baseURL}platforms/)
- [Archive checksums](${archive}SHA256SUMS)

## Slint imports

${entries.map(e=>'- ['+e.name+']('+baseURL+'components/'+e.name+'/)').join('\n')}
`);
  doc('agents/','Use with your agent','AI integration',`<p>Give your coding assistant the exact release, native build steps and a working example. Start with the prompt or attach the Markdown guide if your agent cannot open links.</p>
  <section class="agent-files"><div><strong>Chrovelleaf · Preview 8</strong><span>Setup, source files and checks</span></div>
    <a class="primary" href="~/site/agents/chrovelleaf.md" download="chrovelleaf.md">${icon('download',16)} Download guide</a></section>
  <h2>Copy the prompt</h2>
  <div class="code prompt"><div class="file"><span>${icon('agent',18)} Agent instructions</span>
    <button class="copy" type="button" aria-label="Copy prompt">${icon('copy',16)}<span>Copy prompt</span></button></div>
    <pre tabindex="0"><code>${esc(prompt)}</code></pre></div>
  <h2>Describe your app</h2>
  <p>Add the platform, the files your agent should edit, the controls you need and what should happen when someone uses them. For example, adapt the <a href="~/site/guides/settings-panel/">settings panel</a> to an existing project.</p>
  <blockquote>In my Windows 11 app, edit <code>ui/export.slint</code>. Use a radio group for PDF or PNG and a checkbox for metadata. Keep the existing export callback. Tab should reach Apply, and Space should commit the draft settings.</blockquote>
  <h2>Check the integration</h2>
  <p>Use the <a href="${archive}chrovelleaf-0.1.0.crate">Preview 8 archive</a> and verify <a href="${archive}SHA256SUMS">SHA256SUMS</a>. The extracted library sits beside the example app. For existing projects, adjust the relative path and merge the entries into the existing files.</p>
  ${code(snippets[1],'toml','Cargo.toml')}
  ${code(snippets[2],'rust','build.rs')}
  ${code(snippets[3].split('\n')[0],'slint','ui/main.slint')}
  <p>Check that the app selects winit once. Run <code>cargo check</code> and then <code>cargo run --locked</code>. In the <a href="~/site/guides/first-window/">first window example</a>, press Tab and Space. The Save label should change to Saved.</p>
  <p>The live web examples show Adobe’s original behavior. The application uses Rust and Slint. It needs no React, browser or WebView.</p>
  <h2>More context</h2>
  <p><a href="~/site/llms.txt">Agent link index</a> · <a href="~/site/components/">Slint APIs</a> · <a href="~/site/platforms/">Platform support</a></p>`);
}
