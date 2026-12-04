import {copyFileSync, mkdirSync} from 'node:fs';
import {dirname, join} from 'node:path';

interface CopyRuntimeFilesPaths {
    runtimeJsPath: string;
    output: string;
}

export function copyRuntimeFiles(
    {runtimeJsPath, output}: CopyRuntimeFilesPaths,
    cache: Set<string>,
) {
    const file = join('../runtime', 'index.js');
    if (cache.has(file)) return;

    const destination = join(output, runtimeJsPath);
    mkdirSync(dirname(destination), {recursive: true});
    copyFileSync(join(__dirname, file), destination);
    cache.add(file);
}
