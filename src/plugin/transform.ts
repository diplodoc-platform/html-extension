import type {copyRuntimeFiles} from './copyRuntimeFiles';
import type {BaseTarget, EmbeddingMode, Sanitize, SanitizeConfig, StylesObject} from '../types';

import {directiveParser, registerContainerDirective} from '@diplodoc/directive';
import MdIt, {type MarkdownIt} from 'markdown-it';

import {ISOLATED_TOKEN_TYPE, SHADOW_TOKEN_TYPE, SRCDOC_TOKEN_TYPE} from '../constants';
import {htmlBlockDefaultSanitizer} from '../utils/sanitize';

import {addHiddenProperty, getStyles} from './utils';
import {makeIsolatedModeEmbedRenderRule} from './renderers/isolated';
import {makeShadowModeEmbedRenderRule} from './renderers/shadow';
import {makeSrcdocModeEmbedRenderRule} from './renderers/srcdoc';

export interface PluginOptions {
    embeddingMode: EmbeddingMode;
    runtimeJsPath: string;
    containerClasses: string;
    bundle: boolean;
    isolatedSandboxHost?: string;
    sanitize?: Sanitize | SanitizeConfig;
    /**
     * @deprecated Use the 'head' method instead.
     */
    styles?: string | StylesObject;
    /**
     * @deprecated Use the 'head' method instead.
     */
    baseTarget?: BaseTarget;
    head?: string;
    sandbox?: boolean | string;
}

type TransformOptions = {
    output?: string;
};
type TransformPlugin = (md: MarkdownIt, options?: TransformOptions) => void;
type HtmlEnvMeta = {
    script?: string[];
    style?: string[];
};

const emptyOptions = {};
const TAG = 'iframe';

const embeddingModeToTokenType = {
    srcdoc: SRCDOC_TOKEN_TYPE,
    shadow: SHADOW_TOKEN_TYPE,
    isolated: ISOLATED_TOKEN_TYPE,
} as const satisfies Record<EmbeddingMode, string>;

const concatStylesIncludeDirectives = (content: string, styles?: string | StylesObject) => {
    if (styles) {
        const stylesContent =
            typeof styles === 'string'
                ? `<link rel="stylesheet" href="${styles}" />`
                : `<style>${getStyles(styles)}</style>`;

        return stylesContent + content;
    }

    return content;
};

type RegisterTransformOptions = Pick<PluginOptions, 'runtimeJsPath' | 'embeddingMode'> & {
    output: string;
    onBundle?: typeof copyRuntimeFiles;
};

const registerTransform = (
    md: MarkdownIt,
    {embeddingMode, runtimeJsPath, output, onBundle}: RegisterTransformOptions,
) => {
    md.use(directiveParser());

    registerContainerDirective(md, {
        name: 'html',
        type: 'code_block',
        container: {
            tag: TAG,
            token: embeddingModeToTokenType[embeddingMode],
        },
        match: (_params, state) => {
            const {env} = state;
            const meta = (env.meta ??= {}) as HtmlEnvMeta;
            const script = (meta.script ??= []);
            meta.style ??= [];
            if (!script.includes(runtimeJsPath)) {
                script.push(runtimeJsPath);
            }

            const {bundled} = addHiddenProperty(env, 'bundled', new Set<string>());
            onBundle?.({runtimeJsPath, output}, bundled);

            return true;
        },
    });
};

export function transform(options?: Partial<PluginOptions>) {
    return createTransform(options);
}

export function createTransform(
    {
        embeddingMode = 'srcdoc',
        runtimeJsPath = '_assets/html-extension.js',
        containerClasses = '',
        bundle = true,
        isolatedSandboxHost,
        sanitize = htmlBlockDefaultSanitizer,
        styles,
        baseTarget = '_parent',
        head: headContent,
        sandbox,
    }: Partial<PluginOptions> = emptyOptions,
    copyRuntime?: typeof copyRuntimeFiles,
) {
    const onBundle = bundle ? copyRuntime : undefined;
    const sanitizeHead = typeof sanitize === 'function' ? sanitize : sanitize?.head;
    const sanitizeBody = typeof sanitize === 'function' ? sanitize : sanitize?.body;

    const plugin: TransformPlugin = (md, options) => {
        const {output = '.'} = options || {};

        registerTransform(md, {embeddingMode, runtimeJsPath, onBundle, output});

        md.renderer.rules[SRCDOC_TOKEN_TYPE] = makeSrcdocModeEmbedRenderRule({
            containerClassNames: containerClasses,
            sandbox,
            embedContentTransformFn: (raw) => {
                const deprecatedHeadContent = concatStylesIncludeDirectives(
                    `<base target="${baseTarget}">` +
                        // It's important to disable script by default in the srcDoc mode
                        `<meta http-equiv="Content-Security-Policy" content="script-src 'none'">`,
                    styles,
                );

                const rawHeadContent = headContent ?? deprecatedHeadContent;
                const headHtml = sanitizeHead?.(rawHeadContent) ?? rawHeadContent;
                const bodyHtml = sanitizeBody?.(raw) ?? raw;

                const head = `<head>${headHtml}</head>`;
                const body = `<body>${bodyHtml}</body>`;
                const html = `<!DOCTYPE html><html>${head}${body}</html>`;

                return html;
            },
        });

        md.renderer.rules[ISOLATED_TOKEN_TYPE] = makeIsolatedModeEmbedRenderRule({
            containerClassNames: containerClasses,
            baseTarget,
            isolatedSandboxHost,
            sandbox,
            embedContentTransformFn: (raw) => concatStylesIncludeDirectives(raw, styles),
        });

        md.renderer.rules[SHADOW_TOKEN_TYPE] = makeShadowModeEmbedRenderRule({
            containerClassNames: containerClasses,
            embedContentTransformFn: (raw) => {
                const withStyles = concatStylesIncludeDirectives(raw, styles);

                // Note that sanitization is only enabled for `shadow` embedding mode,
                // `isolated` mode applies no restrictions — beware of vulnerabilities galore!
                // That's why it's really important to host the iframe runtime on an unrelated `dummy` origin.
                return sanitizeBody?.(withStyles) ?? withStyles;
            },
        });
    };

    return Object.assign(plugin, {
        collect(input: string, {destRoot}: {destRoot: string}) {
            const md = new MdIt().use((md) => {
                registerTransform(md, {
                    embeddingMode,
                    runtimeJsPath,
                    onBundle,
                    output: destRoot,
                });
            });

            md.parse(input, {});
        },
    });
}
