/** How a missing episode that is in the downloader is described. Pure: a status in, the words out. */
import type { EpisodeDownload } from '../../api/desk-types';

/** 'coming' = it is getting here by itself; 'stuck' = queued, but not moving. */
export type DownloadKind = 'coming' | 'stuck';
export interface DownloadWords {
  kind: DownloadKind;
  /** on the thumbnail */
  tag: string;
  /** under the title */
  line: string;
  /** what it means, and who has to do what */
  note: string;
  percent?: number;
}

const timeLeft = (min: number): string => (min < 60 ? `${min} min left` : min < 48 * 60 ? `${Math.round(min / 60)} h left` : `${Math.round(min / 1440)} days left`);

export function downloadWords(d: EpisodeDownload, owner: boolean): DownloadWords {
  const some = d.percent !== undefined && d.percent > 0 && d.percent < 100 ? d.percent : undefined;
  const pct = some === undefined ? '' : ` ${some}%`;
  const bar = some === undefined ? {} : { percent: some };
  switch (d.state) {
    case 'downloading': return { kind: 'coming', tag: `Downloading${pct}`, line: ['Downloading', pct.trim(), d.minutesLeft ? timeLeft(d.minutesLeft) : ''].filter(Boolean).join(' · '), note: 'It shows up here once it has finished.', ...bar };
    case 'importing': return { kind: 'coming', tag: 'Arriving', line: 'Downloaded, being added', note: 'It shows up here in a little while.' };
    case 'arrived': return { kind: 'coming', tag: 'Arriving', line: 'Downloaded', note: 'It shows up here after the next library scan.' };
    case 'waiting': return { kind: 'coming', tag: 'Queued', line: 'Waiting to start', note: 'It is in the download queue.', ...bar };
    case 'paused': return { kind: 'stuck', tag: `Paused${pct}`, line: `Download paused${pct && ` at${pct}`}`, note: owner ? 'It is paused in the downloader.' : 'The owner has paused it.', ...bar };
    case 'stalled': return { kind: 'stuck', tag: `Stalled${pct}`, line: `Download stalled${pct && ` at${pct}`}`, note: 'Nobody is sharing it right now. It carries on by itself if someone comes back.', ...bar };
    // Sonarr's "import blocked" covers the whole download: this file may not even be in it (skipped in a pack)
    case 'blocked': return { kind: 'stuck', tag: 'Needs a look', line: 'Stuck in Sonarr', note: owner ? 'Sonarr could not add it from the download. Look under Activity in Sonarr.' : 'The owner has to finish adding it.' };
    case 'failed': return { kind: 'stuck', tag: 'Problem', line: 'Download problem', note: owner ? 'The downloader reports a problem with it. Look under Activity in Sonarr.' : 'The download ran into a problem.', ...bar };
  }
}
