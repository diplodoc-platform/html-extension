import type * as nodePlugin from '../src/plugin/index-node';

import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, readdirSync, rmSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import MarkdownIt from 'markdown-it';
import {afterEach, beforeEach, expect, it} from 'vitest';

const require = createRequire(import.meta.url);
const htmlBlock = ':::html\n<p>Hello</p>\n:::';
const runtimeJsPath = 'assets/html.js';
// The Node plugin copies the built runtime next to its entry.
execFileSync(process.execPath, ['esbuild/build.mjs']);
const {transform}: typeof nodePlugin = require('@diplodoc/html-extension');
const runtime = readFileSync(require.resolve('@diplodoc/html-extension/runtime'));
let output: string;

beforeEach(() => {
    output = mkdtempSync(join(tmpdir(), 'html-extension-'));
});

afterEach(() => {
    rmSync(output, {recursive: true, force: true});
});

it('should copy the runtime on Node when rendering an HTML block', () => {
    new MarkdownIt().use(transform({runtimeJsPath}), {output}).render(htmlBlock);
    expect(readFileSync(join(output, runtimeJsPath))).toEqual(runtime);
});

it('should copy the runtime on Node when collecting an HTML block', () => {
    transform({runtimeJsPath}).collect(htmlBlock, {destRoot: output});
    expect(readFileSync(join(output, runtimeJsPath))).toEqual(runtime);
});

it('should register the runtime without copying it when bundling is disabled on Node', () => {
    const env = {};
    const md = new MarkdownIt().use(transform({bundle: false, runtimeJsPath}), {output});
    expect(md.render(htmlBlock, env)).toMatch(/<iframe[^>]+srcdoc=/);
    expect(env).toHaveProperty('meta.script', [runtimeJsPath]);
    expect(readdirSync(output)).toEqual([]);
});
