import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, readdirSync, rmSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {it} from 'node:test';
import MarkdownIt from 'markdown-it';
import {build} from '@diplodoc/infra/esbuild';

import htmlExtension, {transform as browserTransform} from '../build/plugin/index.mjs';

const require = createRequire(import.meta.url);
const entries = ['@diplodoc/html-extension', '@diplodoc/html-extension/transform-host'];

for (const entry of entries) {
    const nodePlugin = require(entry);
    assert.equal(nodePlugin.transform, require(entries[0]).transform);
    assert.equal((await import(entry)).transform, nodePlugin.transform);

    const fallback = await build({
        entryPoints: [entry],
        platform: 'neutral',
        metafile: true,
        write: false,
    });
    const [output] = Object.values(fallback.metafile.outputs);
    assert.equal(output.entryPoint, 'build/plugin/index.mjs');

    const browser = await build({
        stdin: {
            contents: `export {parseFragment} from 'parse5'; import htmlExtension from '${entry}'; export const transform = htmlExtension.transform;`,
            resolveDir: process.cwd(),
        },
        bundle: true,
        platform: 'browser',
        format: 'esm',
        external: ['fs', 'path', 'url'],
        metafile: true,
        write: false,
    });
    const browserEntry = browser.metafile.inputs['<stdin>'].imports.find(
        ({original}) => original === entry,
    );
    assert.equal(browserEntry?.path, output.entryPoint);

    const parserEntries = Object.values(browser.metafile.inputs).flatMap(({imports}) =>
        imports.filter(({original}) => original === 'parse5').map(({path}) => path),
    );
    assert.equal(
        new Set(parserEntries).size,
        1,
        `Expected one browser entry for parse5 in ${entry}`,
    );
}

const htmlBlock = ':::html\n<p>Hello</p>\n:::';
const runtimeJsPath = 'assets/html.js';
const runtime = readFileSync(require.resolve('@diplodoc/html-extension/runtime'));
const {transform} = require('@diplodoc/html-extension');

it('should copy the runtime on Node when rendering an HTML block', (t) => {
    const output = createOutput(t);
    const md = new MarkdownIt().use(transform({runtimeJsPath}), {output});
    md.render(htmlBlock);
    assert.deepEqual(readFileSync(join(output, runtimeJsPath)), runtime);
});

it('should copy the runtime on Node when collecting an HTML block', (t) => {
    const destRoot = createOutput(t);
    transform({runtimeJsPath}).collect(htmlBlock, {destRoot});
    assert.deepEqual(readFileSync(join(destRoot, runtimeJsPath)), runtime);
});

it('should register the runtime without copying it when bundling is disabled on Node', (t) => {
    const output = createOutput(t);
    const env = {};
    const md = new MarkdownIt().use(transform({bundle: false, runtimeJsPath}), {output});
    assert.match(md.render(htmlBlock, env), /<iframe[^>]+srcdoc=/);
    assert.deepEqual(env.meta.script, [runtimeJsPath]);
    assert.deepEqual(readdirSync(output), []);
});

it('should render an HTML block and register its runtime in the browser', (t) => {
    const output = createOutput(t);
    const env = {};
    const html = new MarkdownIt().use(htmlExtension.transform(), {output}).render(htmlBlock, env);
    assert.match(html, /<iframe[^>]+srcdoc=/);
    assert.deepEqual(env.meta.script, ['_assets/html-extension.js']);
    assert.deepEqual(readdirSync(output), []);
});

it('should collect an HTML block without writing files in the browser', (t) => {
    const destRoot = createOutput(t);
    browserTransform().collect(htmlBlock, {destRoot});
    assert.deepEqual(readdirSync(destRoot), []);
});

function createOutput(t) {
    const output = mkdtempSync(join(tmpdir(), 'html-extension-'));
    t.after(() => rmSync(output, {recursive: true, force: true}));
    return output;
}
