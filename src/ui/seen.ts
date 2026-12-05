/** The "Seen" mark on a watched film's picture: a band across the bottom of the art, with the art dimmed (CSS: .is-seen /
 *  .seen-tag in base.css). One look everywhere (Library, Favourites, Recently added, Explore). */
import { raw, type SafeHtml } from '../lib/html';

const CHECK = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
export function seenTag(size: 'md' | 'sm' = 'md'): SafeHtml {
  return raw(`<span class="seen-tag${size === 'sm' ? ' sm' : ''}" aria-hidden="true">${CHECK}<span>Seen</span></span>`);
}
