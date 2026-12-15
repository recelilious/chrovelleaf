// SPDX-License-Identifier: Apache-2.0
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {createRequire} = require('node:module');
const path = require('node:path');

const [output, referenceRoot] = process.argv.slice(2);
const dependency = createRequire(path.resolve(referenceRoot, 'package.json'));
const s2 = dependency('@react-spectrum/s2/package.json');
assert.equal(s2.version, '1.8.2');
assert.equal(s2.gitHead, '064154814f6de5cd96968947b982431f8e6ff605');

const source = `
import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {ListView, ListViewItem, Provider, Text} from '@react-spectrum/s2';

const labels = ['First', 'Second', 'Third', 'Fourth'];
function App() {
    const [rows, setRows] = useState([0, 1, 2]);
    window.replaceRows = next => flushSync(() => setRows(next));
    return <Provider colorScheme="light" locale="en-US">
        <button id="copy">Copy</button>
        <ListView aria-label="Items" selectionMode="multiple" disabledKeys={['3']}
            UNSAFE_style={{width: 300, height: 200}}>
            {rows.map(id => <ListViewItem key={id} id={String(id)} textValue={labels[id]}>
                <Text>{labels[id]}</Text>
            </ListViewItem>)}
        </ListView>
    </Provider>;
}
flushSync(() => createRoot(document.getElementById('app')).render(<App />));
`;

async function run() {
    const bundle = await dependency('esbuild').build({
        stdin: {contents: source, loader: 'jsx', resolveDir: path.resolve(referenceRoot)},
        bundle: true, write: false, outdir: 'out', define: {'process.env.NODE_ENV': '"production"'},
    });
    const browser = await dependency('playwright').chromium.launch({
        channel: 'chromium', headless: false, args: ['--force-renderer-accessibility'],
    });
    try {
        assert.equal(browser.version(), '141.0.7390.37');
        const cdp = await browser.newBrowserCDPSession();
        const {processInfo} = await cdp.send('SystemInfo.getProcessInfo');
        const pid = processInfo.find(process => process.type === 'browser').id;
        const page = await browser.newPage({viewport: {width: 600, height: 480}});
        await page.setContent('<title>Chrovelleaf ListView Table reference</title><main id="app"></main>');
        for (const file of bundle.outputFiles) {
            if (file.path.endsWith('.css')) await page.addStyleTag({content: file.text});
            if (file.path.endsWith('.js')) await page.addScriptTag({content: file.text});
        }
        await page.getByRole('grid', {name: 'Items'}).waitFor();
        await page.bringToFront();
        await page.locator('#copy').focus();
        await fs.writeFile(path.join(output, 'ready'), JSON.stringify({pid, chromium: browser.version(), s2: s2.gitHead}));
        const operations = {reorder: [2, 0, 1], insert: [2, 3, 0, 1], 'remove-disabled': [2, 0, 1]};
        let previous = '';
        const deadline = Date.now() + 120000;
        while (Date.now() < deadline) {
            const command = await fs.readFile(path.join(output, 'command'), 'utf8').catch(error => {
                if (error.code === 'ENOENT') return '';
                throw error;
            });
            if (command && command !== previous) {
                const [serial, operation] = command.trim().split('\t');
                if (operation === 'quit') return;
                if (operation !== 'sample') {
                    assert(operations[operation], operation);
                    await page.evaluate(rows => window.replaceRows(rows), operations[operation]);
                    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
                }
                await fs.writeFile(path.join(output, 'receipt'), serial + '\t' + operation + '\n');
                previous = command;
            }
            await new Promise(done => setTimeout(done, 25));
        }
        throw new Error('Timed out waiting for the native UIA driver');
    } finally {
        await browser.close();
    }
}

run().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
