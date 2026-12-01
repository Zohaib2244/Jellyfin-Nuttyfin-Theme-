/**
 * D-pad navigation for the TV mode: given where focus is and an arrow direction, pick the best element to move to.
 * Pure geometry (rectangles in, index out) so it is tested without a DOM. Scoring is the usual TV rule: the element
 * must lie in that direction; nearer along the direction wins, sideways offset counts double, overlap on the cross
 * axis is a strong bonus (so Right on a poster goes to the next poster in the same row, not one a row down).
 */
export type Dir = 'up' | 'down' | 'left' | 'right';
export interface Box { left: number; top: number; width: number; height: number }

const SLACK = 2;

export function pickNext(from: Box, dir: Dir, candidates: readonly Box[]): number {
  const fr = from.left + from.width, fb = from.top + from.height;
  const fcx = from.left + from.width / 2, fcy = from.top + from.height / 2;
  let best = -1;
  let bestScore = Infinity;
  candidates.forEach((c, i) => {
    if (c.width <= 0 || c.height <= 0) return;
    const cr = c.left + c.width, cb = c.top + c.height;
    const ccx = c.left + c.width / 2, ccy = c.top + c.height / 2;
    let main: number, cross: number, overlap: number;
    switch (dir) {
      case 'right': if (c.left < fr - SLACK && ccx <= fcx + SLACK) return; main = Math.max(0, c.left - fr); cross = Math.abs(ccy - fcy); overlap = Math.min(fb, cb) - Math.max(from.top, c.top); break;
      case 'left': if (cr > from.left + SLACK && ccx >= fcx - SLACK) return; main = Math.max(0, from.left - cr); cross = Math.abs(ccy - fcy); overlap = Math.min(fb, cb) - Math.max(from.top, c.top); break;
      case 'down': if (c.top < fb - SLACK && ccy <= fcy + SLACK) return; main = Math.max(0, c.top - fb); cross = Math.abs(ccx - fcx); overlap = Math.min(fr, cr) - Math.max(from.left, c.left); break;
      case 'up': if (cb > from.top + SLACK && ccy >= fcy - SLACK) return; main = Math.max(0, from.top - cb); cross = Math.abs(ccx - fcx); overlap = Math.min(fr, cr) - Math.max(from.left, c.left); break;
    }
    if ((dir === 'left' || dir === 'right') && overlap <= 0 && cross > Math.max(from.height, c.height) * 1.5) return; // far above or below: that is Up/Down's job
    const score = main + cross * 2 - (overlap > 0 ? 10_000 : 0);
    if (score < bestScore) { bestScore = score; best = i; }
  });
  return best;
}

export const dirOf = (key: string): Dir | null =>
  key === 'ArrowUp' ? 'up' : key === 'ArrowDown' ? 'down' : key === 'ArrowLeft' ? 'left' : key === 'ArrowRight' ? 'right' : null;
