/*
 * The body every Request and Response without one shares. It is never "used"
 * (bodyUsed stays false, as the spec says), and reads give '' or empty bytes.
 * Readers compare against this exact object, so there is only ever one.
 */
export const EMPTY_BODY = { responseType: '', responseText: '', response: null, _isShared: false };
