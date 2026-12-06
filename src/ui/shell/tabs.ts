/** Section tabs (WAI-ARIA tabs, automatic activation) rendered into the top bar's slot. */
import type { TabsSpec } from '../../pages/types';
import { esc } from '../../lib/html';

export interface TabsController {
  select(id: string): void;
  destroy(): void;
}

export function renderTabs(slot: HTMLElement, spec: TabsSpec): TabsController {
  const nav = document.createElement('div');
  nav.className = 'section-nav';
  nav.setAttribute('role', 'tablist');
  nav.setAttribute('aria-label', spec.label);
  nav.innerHTML = spec.tabs.map(t =>
    `<button type="button" role="tab" id="tab-${esc(t.id)}" data-tab="${esc(t.id)}" aria-selected="false" tabindex="-1"${spec.panelId ? ` aria-controls="${esc(spec.panelId)}"` : ''}>${esc(t.label)}${t.count != null ? ` <small class="tab-n">${t.count}</small>` : ''}</button>`,
  ).join('') + '<span class="tab-ind" aria-hidden="true"></span>';
  slot.replaceChildren(nav);

  const buttons = () => Array.from(nav.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  const ind = nav.querySelector<HTMLElement>('.tab-ind') as HTMLElement;

  /** Which edges have more tabs beyond them: drives the edge fade (CSS, `data-more`), so a cut-off word is never the only hint. */
  const paintEdges = () => {
    const max = nav.scrollWidth - nav.clientWidth;
    const more = max > 2 ? `${nav.scrollLeft > 2 ? 'l' : ''}${nav.scrollLeft < max - 2 ? 'r' : ''}` : '';
    if (more) nav.dataset.more = more; else delete nav.dataset.more;
  };

  /** Bring the selected tab to the middle of the strip (the page is never scrolled, only the strip). */
  const reveal = (b: HTMLElement, smooth: boolean) => {
    const max = nav.scrollWidth - nav.clientWidth;
    if (max <= 0) return;
    const left = Math.max(0, Math.min(max, b.offsetLeft + b.offsetWidth / 2 - nav.clientWidth / 2));
    const calm = !smooth || matchMedia('(prefers-reduced-motion: reduce)').matches;
    nav.scrollTo({ left, behavior: calm ? 'auto' : 'smooth' });
  };

  const paint = (id: string, scroll: boolean) => {
    for (const b of buttons()) {
      const on = b.dataset.tab === id;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      if (on) {
        const to = { x: b.offsetLeft, w: b.offsetWidth };
        // a tab change "inchworms": the line first stretches to cover both tabs, then lets go of the old one
        const fromX = parseFloat(ind.dataset.x ?? ''), fromW = parseFloat(ind.dataset.w ?? '');
        clearTimeout(worm);
        if (scroll && Number.isFinite(fromX) && fromX !== to.x && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
          const l = Math.min(fromX, to.x), r = Math.max(fromX + fromW, to.x + to.w);
          ind.style.width = `${r - l}px`;
          ind.style.transform = `translateX(${l}px)`;
          worm = window.setTimeout(() => { ind.style.width = `${to.w}px`; ind.style.transform = `translateX(${to.x}px)`; }, 170);
        } else {
          ind.style.width = `${to.w}px`;
          ind.style.transform = `translateX(${to.x}px)`;
        }
        ind.dataset.x = String(to.x);
        ind.dataset.w = String(to.w);
        if (scroll) reveal(b, true);
      }
    }
    paintEdges();
  };

  let worm = 0;
  let selected = spec.selected;
  paint(selected, false);
  // a deep link or reload lands with the selected tab in view, not half off the screen
  let revealed = false;
  const settle = () => {
    paint(selected, false);
    const b = buttons().find(x => x.dataset.tab === selected);
    if (!revealed && b && nav.clientWidth) { revealed = true; reveal(b, false); paintEdges(); }
  };
  const ro = new ResizeObserver(settle);
  ro.observe(nav);
  void document.fonts?.ready.then(settle);
  nav.addEventListener('scroll', paintEdges, { passive: true });

  const pick = (id: string, focus: boolean) => {
    if (id === selected) return;
    selected = id;
    paint(id, true);
    if (focus) nav.querySelector<HTMLElement>(`[data-tab="${CSS.escape(id)}"]`)?.focus();
    spec.onSelect(id);
  };

  nav.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('[role="tab"]');
    if (b?.dataset.tab) pick(b.dataset.tab, false);
  });
  nav.addEventListener('keydown', e => {
    const list = buttons();
    const i = list.findIndex(b => b === document.activeElement);
    if (i < 0) return;
    let n = -1;
    if (e.key === 'ArrowRight') n = (i + 1) % list.length;
    else if (e.key === 'ArrowLeft') n = (i - 1 + list.length) % list.length;
    else if (e.key === 'Home') n = 0;
    else if (e.key === 'End') n = list.length - 1;
    if (n < 0) return;
    e.preventDefault();
    const id = list[n]?.dataset.tab;
    if (id) pick(id, true);
  });

  return {
    select(id) { selected = id; paint(id, true); },
    destroy() { ro.disconnect(); clearTimeout(worm); },
  };
}
