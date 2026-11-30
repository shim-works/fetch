import { define } from './define.js';
import { fetch, isSupported } from './fetch.js';

if (!isSupported()) define(window, 'fetch', fetch);

export { fetch };
