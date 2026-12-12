/** Nuttyfin's mark: the "Fin" play tile: a play-arrow cut like a dorsal fin riding two waves (replaced Sticker, 2026-11-23). Inline copies follow the colour theme; the favicon stays orange. NutBot is reserved for the assistant. */
import svg from '../assets/nuttyfin.svg?raw';
import { raw, type SafeHtml } from '../lib/html';

export function brandMark(size = 40): SafeHtml {
  const px = Math.max(16, Math.round(size));
  return raw(svg.replace(/#ff6b2b/g, 'var(--accent, #ff6b2b)').replace(/#17130f/g, 'var(--accent-ink, #17130f)').replace('<svg ', `<svg class="brand-mark" width="${px}" height="${px}" aria-hidden="true" focusable="false" `));
}
