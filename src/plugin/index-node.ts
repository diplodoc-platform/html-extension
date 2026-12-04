import {copyRuntimeFiles} from './copyRuntimeFiles';
import {type transform as browserTransform, createTransform} from './transform';

export * from './index';

export const transform: typeof browserTransform = (options) =>
    createTransform(options, copyRuntimeFiles);
