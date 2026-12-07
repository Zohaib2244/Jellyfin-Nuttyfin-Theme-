/**
 * The version this build was made from. CI sets NUTTYFIN_VERSION to the release tag (v0.2.3); local builds say "dev".
 * The same value is written to /version.json next to index.html, so an open tab can tell a newer release went live.
 */
declare const __APP_VERSION__: string;
declare const __APP_COMMIT__: string;

export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
export const APP_COMMIT: string = typeof __APP_COMMIT__ === 'string' ? __APP_COMMIT__ : '';
/** True for builds that came out of the release pipeline (only those take part in update checks). */
export const IS_RELEASE = /^v\d+\.\d+\.\d+$/.test(APP_VERSION);
