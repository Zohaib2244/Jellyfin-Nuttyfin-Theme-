/** Player settings that are changed inside the player. Pure. */

export const SEEK_STEPS = [3, 5, 10] as const;
export const DEFAULT_SEEK_STEP = 3;
export const validStep = (v: unknown): number => ((SEEK_STEPS as readonly unknown[]).includes(v) ? (v as number) : DEFAULT_SEEK_STEP);

/** How the picture sits in the screen (VLC's aspect key): whole picture, cropped to fill, or stretched. */
export type Fit = 'contain' | 'cover' | 'fill';
export const FITS: ReadonlyArray<{ value: Fit; label: string }> = [{ value: 'contain', label: 'Fit' }, { value: 'cover', label: 'Fill' }, { value: 'fill', label: 'Stretch' }];
export const validFit = (v: unknown): Fit => FITS.find(f => f.value === v)?.value ?? 'contain';
export const nextFit = (f: Fit): Fit => (FITS[(FITS.findIndex(x => x.value === f) + 1) % FITS.length] as { value: Fit }).value;

/** Subtitle delay in seconds, tenths, within half a minute either way. */
export const clampDelay = (s: number): number => Math.max(-30, Math.min(30, Math.round(s * 10) / 10)) || 0;
export const delayLabel = (s: number): string => (s ? `${s > 0 ? '+' : '−'}${Math.abs(s).toFixed(1)}` : '0');
