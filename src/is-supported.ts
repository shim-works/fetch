/*
 * Whether the engine already has its own fetch. Read off `self` (the page or a
 * worker): inside this package a bare `fetch` would find our own export.
 */
export const isSupported = (): boolean => typeof (self as any).fetch === 'function';
