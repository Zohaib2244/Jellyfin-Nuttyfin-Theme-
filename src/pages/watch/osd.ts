/** What the top-right on-screen card says (volume, seek, speed, play/pause, subtitles). Pure: facts in, card content out. */
import type { PlIcon } from './icons';

export interface Osd {
  icon: PlIcon;
  /** big pixel digits ("80", "+30", "1.5") or a short big word ("Muted") */
  value?: string;
  /** small unit after the value ("%", "s", "×") */
  unit?: string;
  /** plain text line (used instead of value for longer messages) */
  label?: string;
  /** small second line under the value ("12:41 / 22:10") */
  sub?: string;
  /** 0..1: draws the thin level bar */
  level?: number;
  /** muted look: the bar keeps the old level but greys out */
  muted?: boolean;
  /** what kind of message, so repeated seeks can add up */
  kind?: 'volume' | 'seek' | 'speed' | 'state' | 'text';
  /** for seeks: signed seconds this card stands for */
  seconds?: number;
}

/** Volume card. `volume` is the element's volume (0..1); muted or 0 reads "Muted". */
export function volumeOsd(volume: number, muted: boolean): Osd {
  const v = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0));
  const pct = Math.round(v * 100);
  if (muted || pct === 0) return { kind: 'volume', icon: 'mute', value: 'Muted', level: v, muted: true };
  return { kind: 'volume', icon: v < 0.5 ? 'vollow' : 'vol', value: String(pct), unit: '%', level: v };
}

/** Seek card. Presses in the same direction while the card is still up add up (+10, +20, +30 s). */
export function seekOsd(delta: number, previous: Osd | null): Osd {
  const prev = previous?.kind === 'seek' && Math.sign(previous.seconds ?? 0) === Math.sign(delta) ? previous.seconds ?? 0 : 0;
  const s = prev + delta;
  return { kind: 'seek', icon: s < 0 ? 'rw' : 'ff', value: `${s < 0 ? '−' : '+'}${Math.abs(Math.round(s))}`, unit: 's', seconds: s };
}

/** Speed card: "1.5 ×", or "Normal" at 1. */
export function speedOsd(rate: number): Osd {
  return rate === 1 ? { kind: 'speed', icon: 'speed', value: 'Normal' } : { kind: 'speed', icon: 'speed', value: String(rate), unit: '×' };
}

/** "12:41 am" -> { time: "12:41", ap: "am" }; anything else stays whole. */
export function splitClock(s: string): { time: string; ap: string } {
  const m = /^(.*?)\s*([ap]m)$/i.exec(s);
  return m ? { time: m[1] ?? s, ap: (m[2] ?? '').toLowerCase() } : { time: s, ap: '' };
}
