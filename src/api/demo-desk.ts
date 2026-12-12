/**
 * Demo version of the Seerr desk (Requests page): everything in memory, nothing real is touched.
 * It shares the demo's request/search arrays so Home's Requests tab and the Requests page always agree.
 * Review aids: `?demo=1&member=1` signs in as an ordinary member (no approve/decline, no quality picker);
 * asking for "Barbie" fails with "not allowed", and the film quota runs out after three more requests.
 */
import { ApiError } from './http';
import type {
  ApproveEdits, BrowseQuery, GenreName, RequestReview,
  DeskRequest, DeskRequestInput, DiscoverItem, DiscoverPage, DiscoverRail, GenreTile, RequestFilter, RequestScope, RequestsPage, SeasonInfo, SeerrCapabilities,
  SeerrDeskApi, SeerrDetail, SeerrIssue, TitleFacts,
} from './desk-types';
import { matchesFilter, permsFrom } from './seerr-desk';
import type { IssueKind, RequestState, SeerrQuota, SeerrRequest, SeerrResult, User } from './types';

export interface DemoDeskCtx {
  requests: SeerrRequest[];
  search: SeerrResult[];
  user(): User | null;
  /** Jellyfin id of a library title by name (so "Ready to watch" can link into the library) */
  libraryId(name: string): string | undefined;
}

const sleep = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));
const NOW = Date.now();
const ago = (h: number): string => new Date(NOW - h * 3600e3).toISOString();
const isMember = (): boolean => typeof location !== 'undefined' && new URLSearchParams(location.search).has('member');
const ME = 1;

/** Season lists of the demo shows: [state per season] (undefined = nobody asked yet). */
const TV_SEASONS: Record<number, Array<RequestState | undefined>> = {
  76479: ['available', 'available', undefined, undefined],
  66732: [undefined, undefined, undefined, undefined, undefined],
  1396: ['approved', 'approved', undefined, undefined, undefined],
  83867: ['requested', undefined],
  94997: ['approved', 'approved', undefined],
};

const dayFromNow = (d: number): string => new Date(NOW + d * 864e5).toISOString().slice(0, 10);

/** Release dates of the demo titles, so every stage of the request journey shows up. */
const FACTS: Record<number, Partial<TitleFacts>> = {
  1241982: { releaseDate: dayFromNow(104) }, // Moana 3: not out yet
  1084244: { releaseDate: dayFromNow(210) }, // Toy Story 5
  1084242: { releaseDate: dayFromNow(-16), homeRelease: dayFromNow(60) }, // Zootopia 2: in cinemas, home release later
  603: { releaseDate: '1999-03-31', homeRelease: '1999-09-21' },
  1396: { releaseDate: '2008-01-20', seasonAirDates: { 1: '2008-01-20', 2: '2009-03-08', 3: '2010-03-21', 4: '2011-07-17', 5: '2012-07-15' } },
  94997: { releaseDate: '2022-08-21', seasonAirDates: { 1: '2022-08-21', 2: '2024-06-16', 3: dayFromNow(190) }, nextAirDate: dayFromNow(190) },
  95396: { releaseDate: '2022-02-18', seasonAirDates: { 1: '2022-02-18', 2: '2025-01-17' } },
  125988: { releaseDate: '2023-05-05', seasonAirDates: { 1: '2023-05-05', 2: '2024-11-15' }, seasonsReady: [1] },
  83867: { releaseDate: '2022-09-21' },
};
/** Fake genre tiles (no backdrops in the demo: the tile shows its colour). */
const GENRES: Record<'movie' | 'tv', GenreTile[]> = {
  movie: [{ id: 28, name: 'Action' }, { id: 12, name: 'Adventure' }, { id: 16, name: 'Animation' }, { id: 35, name: 'Comedy' }, { id: 18, name: 'Drama' }, { id: 10751, name: 'Family' }, { id: 14, name: 'Fantasy' }, { id: 878, name: 'Science Fiction' }],
  tv: [{ id: 10759, name: 'Action & Adventure' }, { id: 16, name: 'Animation' }, { id: 35, name: 'Comedy' }, { id: 18, name: 'Drama' }, { id: 10762, name: 'Kids' }, { id: 10765, name: 'Sci-Fi & Fantasy' }],
};
const CAST = ['Alex Morgan', 'Priya Shah', 'Tom Becker', 'Lena Ortiz', 'Sam Okafor', 'Jo Kim'];

/** Seerr's raw numbers for a demo request (the real client gets them from Seerr). */
function toDesk(r: SeerrRequest): DeskRequest {
  const requestStatus = r.state === 'requested' ? 1 : r.state === 'declined' ? 3 : r.state === 'available' && !r.partial ? 5 : 2;
  const mediaStatus = r.state === 'available' ? (r.partial ? 4 : 5) : r.state === 'requested' ? 2 : r.state === 'declined' ? 1 : 3;
  const downloads = r.state === 'downloading'
    ? [{ percent: r.progress ?? 30, eta: new Date(NOW + (100 - (r.progress ?? 30)) * 90e3).toISOString(), ...(r.mediaType === 'tv' ? { label: 'S1E4' } : {}) }]
    : [];
  return { ...r, requestedByJfId: r.requestedById != null ? `demo-user-${r.requestedById}` : undefined, requestStatus, mediaStatus, downloads, updatedAt: r.state === 'requested' ? r.createdAt : new Date(new Date(r.createdAt).getTime() + 3600e3).toISOString() };
}

/** Extra people, requests and search results so every list state can be seen. Called once by the demo backend. */
export function seedDemoDesk(ctx: DemoDeskCtx): void {
  const lib = (n: string): string | undefined => ctx.libraryId(n);
  for (const r of ctx.requests) { r.requestedById ??= ME; }
  const by = (id: number, name: string): Pick<SeerrRequest, 'requestedBy' | 'requestedById'> => ({ requestedBy: name, requestedById: id });
  const inception = ctx.requests.find(r => r.tmdbId === 27205);
  if (inception) inception.jellyfinId = lib('Inception');
  const more: SeerrRequest[] = [
    { id: 21, tmdbId: 402431, mediaType: 'movie', title: 'Wicked', year: 2024, state: 'requested', ...by(2, 'Mia'), createdAt: ago(3) },
    { id: 22, tmdbId: 95396, mediaType: 'tv', title: 'Severance', year: 2022, state: 'downloading', ...by(3, 'Sam'), createdAt: ago(30), seasons: [1, 2], progress: 41 },
    { id: 23, tmdbId: 565770, mediaType: 'movie', title: 'Blue Beetle', year: 2023, state: 'declined', ...by(2, 'Mia'), createdAt: ago(70) },
    { id: 24, tmdbId: 157336, mediaType: 'movie', title: 'Interstellar', year: 2014, state: 'available', ...by(3, 'Sam'), createdAt: ago(400), jellyfinId: lib('Interstellar') },
    { id: 25, tmdbId: 125988, mediaType: 'tv', title: 'Silo', year: 2023, state: 'available', ...by(ME, 'Demo'), createdAt: ago(900), seasons: [1, 2], jellyfinId: lib('Silo'), partial: true },
    { id: 26, tmdbId: 872585, mediaType: 'movie', title: 'Oppenheimer', year: 2023, state: 'available', ...by(2, 'Mia'), createdAt: ago(1300), jellyfinId: lib('Oppenheimer') },
  ];
  ctx.requests.push(...more,
    { id: 27, tmdbId: 1084244, mediaType: 'movie', title: 'Toy Story 5', year: 2027, state: 'approved', ...by(2, 'Mia'), createdAt: ago(500) },
    { id: 28, tmdbId: 1084242, mediaType: 'movie', title: 'Zootopia 2', year: 2026, state: 'approved', ...by(ME, 'Demo'), createdAt: ago(200) },
    { id: 29, tmdbId: 1061474, mediaType: 'movie', title: 'Superman', year: 2025, state: 'requested', ...by(3, 'Sam'), createdAt: ago(9) },
  );
  // Moana 3 is not out until next year: approved and waiting, not downloading
  const moana = ctx.requests.find(r => r.tmdbId === 1241982);
  if (moana) { moana.state = 'approved'; moana.progress = undefined; }
  ctx.search.push(
    { tmdbId: 402431, mediaType: 'movie', title: 'Wicked', year: 2024, state: 'requested', overview: 'Elphaba and Glinda become unlikely friends at Shiz University.' },
    { tmdbId: 95396, mediaType: 'tv', title: 'Severance', year: 2022, state: 'downloading', overview: 'Employees whose memories are split between work and home.' },
    { tmdbId: 125988, mediaType: 'tv', title: 'Silo', year: 2023, state: 'available', partial: true, jellyfinId: lib('Silo'), overview: 'In a ruined future, thousands live in a giant underground silo.' },
    { tmdbId: 157336, mediaType: 'movie', title: 'Interstellar', year: 2014, state: 'available', jellyfinId: lib('Interstellar'), overview: 'A team of explorers travel through a wormhole in space.' },
    { tmdbId: 27205, mediaType: 'movie', title: 'Inception', year: 2010, state: 'available', jellyfinId: lib('Inception'), overview: 'A thief who steals secrets through dreams is given an impossible task.' },
    { tmdbId: 872585, mediaType: 'movie', title: 'Oppenheimer', year: 2023, state: 'available', jellyfinId: lib('Oppenheimer'), overview: 'The story of J. Robert Oppenheimer and the atomic bomb.' },
    { tmdbId: 1022789, mediaType: 'movie', title: 'Inside Out 2', year: 2024, overview: 'Riley becomes a teenager and new emotions arrive.' },
    { tmdbId: 912649, mediaType: 'movie', title: 'Venom: The Last Dance', year: 2024, overview: 'Eddie and Venom are on the run.' },
    { tmdbId: 119051, mediaType: 'tv', title: 'Wednesday', year: 2022, overview: 'Wednesday Addams investigates a murder spree at Nevermore Academy.' },
    { tmdbId: 100088, mediaType: 'tv', title: 'The Last of Us', year: 2023, overview: 'Joel and Ellie cross a post-pandemic America.' },
    { tmdbId: 1084244, mediaType: 'movie', title: 'Toy Story 5', year: 2027, state: 'downloading', overview: 'The toys meet a new kind of gadget.' },
    { tmdbId: 1084242, mediaType: 'movie', title: 'Zootopia 2', year: 2026, state: 'downloading', overview: 'Judy and Nick take on a new case.' },
    { tmdbId: 1061474, mediaType: 'movie', title: 'Superman', year: 2025, state: 'requested', overview: 'A young hero tries to fit in.' },
    { tmdbId: 1241982, mediaType: 'movie', title: 'Moana 3', year: 2027, state: 'downloading', overview: 'Moana sets sail again.' },
  );
  // The Boys is partly in the library
  const boys = ctx.search.find(r => r.tmdbId === 76479);
  if (boys) { boys.state = 'available'; boys.partial = true; }
}

export interface DemoDesk extends SeerrDeskApi {
  /** the demo Seerr's own quota (counts down as requests are made) */
  quota(): Promise<SeerrQuota>;
  requests(opts?: { mine?: boolean; take?: number }): Promise<SeerrRequest[]>;
  request(input: { mediaType: 'movie' | 'tv'; tmdbId: number; seasons?: number[] }): Promise<SeerrRequest>;
  reportIssue(input: { mediaType: 'movie' | 'tv'; tmdbId: number; kind: IssueKind; message: string }): Promise<boolean>;
}

export function createDemoDesk(ctx: DemoDeskCtx): DemoDesk {
  let movieUsed = 2;
  const issues: SeerrIssue[] = [
    { id: 2, kind: 'subtitles', status: 'open', message: 'Subtitles are wrong or out of sync: they run about 5 seconds late', createdAt: ago(20), createdBy: 'Demo', tmdbId: 157336, mediaType: 'movie', title: 'Interstellar', jellyfinId: ctx.libraryId('Interstellar'), replies: 0 },
    { id: 1, kind: 'audio', status: 'resolved', message: 'The sound is wrong or missing', createdAt: ago(300), createdBy: 'Demo', tmdbId: 125988, mediaType: 'tv', title: 'Silo', jellyfinId: ctx.libraryId('Silo'), replies: 1 },
  ];
  const myName = (): string => ctx.user()?.name ?? 'Demo';
  const isMine = (r: SeerrRequest): boolean => r.requestedById === ME || r.requestedBy === myName();
  const manage = (): boolean => !isMember();

  const stateOfTitle = (mediaType: 'movie' | 'tv', tmdbId: number): { state?: RequestState; partial: boolean; jellyfinId?: string } => {
    const hit = ctx.search.find(r => r.tmdbId === tmdbId && r.mediaType === mediaType);
    const open = ctx.requests.find(r => r.tmdbId === tmdbId && r.mediaType === mediaType && r.state !== 'declined');
    return { state: hit?.state ?? open?.state, partial: !!hit?.partial, jellyfinId: hit?.jellyfinId ?? open?.jellyfinId };
  };

  const detail = async (mediaType: 'movie' | 'tv', tmdbId: number): Promise<SeerrDetail | null> => {
    await sleep(160);
    const hit = ctx.search.find(r => r.tmdbId === tmdbId && r.mediaType === mediaType) ?? ctx.requests.find(r => r.tmdbId === tmdbId && r.mediaType === mediaType);
    if (!hit) return null;
    const st = stateOfTitle(mediaType, tmdbId);
    const seasonStates = TV_SEASONS[tmdbId] ?? [undefined, undefined, undefined];
    const seasons: SeasonInfo[] = mediaType === 'tv'
      ? seasonStates.map((state, i) => ({ number: i + 1, name: `Season ${i + 1}`, episodes: 8 + ((i * 2 + tmdbId) % 4), airDate: `${(hit.year ?? 2020) + i}-09-15`, state }))
      : [];
    const mine = ctx.requests.find(r => r.tmdbId === tmdbId && isMine(r) && (r.state === 'requested' || (manage() && r.state === 'approved')));
    return {
      tmdbId, mediaType, title: hit.title, year: hit.year, overview: ('overview' in hit ? hit.overview : undefined) ?? 'A good one for the whole house.', genres: ['Drama', 'Adventure'],
      rating: Math.round(74 + (tmdbId % 17)) / 10, runtimeMin: mediaType === 'movie' ? 100 + (tmdbId % 50) : 45, state: st.state, partial: st.partial, jellyfinId: st.jellyfinId, seasons, myRequestId: mine?.id,
      cast: CAST.map((name, i) => ({ name, character: ['The hero', 'The friend', 'The boss', 'The rival', 'The pilot', 'The kid'][i] })),
      // a real, harmless trailer on a few titles so the Trailer button can be tried; none on the rest (button hides)
      trailer: tmdbId % 2 === 1 || tmdbId === 157336 ? { key: 'zSWdZVtXT7E', name: 'Official Trailer' } : undefined,
      seasonCount: mediaType === 'tv' ? seasons.length : undefined, facts: factsOf(mediaType, tmdbId) ?? undefined,
      mediaStatus: st.state === 'available' ? (st.partial ? 4 : 5) : st.state ? 3 : 1,
      downloads: st.state === 'downloading' ? [{ percent: 64, eta: new Date(Date.now() + 40 * 60e3).toISOString() }] : [],
    };
  };

  const factsOf = (mediaType: 'movie' | 'tv', tmdbId: number): TitleFacts | null => {
    const hit = ctx.search.find(r => r.tmdbId === tmdbId && r.mediaType === mediaType) ?? ctx.requests.find(r => r.tmdbId === tmdbId && r.mediaType === mediaType);
    if (!hit) return null;
    return { tmdbId, mediaType, title: hit.title, year: hit.year, releaseDate: hit.year ? `${hit.year}-06-01` : undefined, ...FACTS[tmdbId] };
  };
  /** Status in a rail comes from the shared demo arrays, like a real Seerr mediaInfo would. */
  const asItem = (r: SeerrResult): DiscoverItem => {
    const open = ctx.requests.find(x => x.tmdbId === r.tmdbId && x.mediaType === r.mediaType && x.state !== 'declined');
    return { ...r, state: r.state ?? (open ? (open.state === 'available' ? 'available' : open.state === 'requested' ? 'requested' : 'downloading') : undefined), rating: Math.round(60 + (r.tmdbId % 30)) / 10 };
  };
  const pageOf = (list: SeerrResult[]): DiscoverPage => ({ items: list.map(asItem), page: 1, totalPages: 1 });
  const RAILS: Record<DiscoverRail, (r: SeerrResult, i: number) => boolean> = {
    trending: (_r, i) => i % 2 === 0,
    movies: r => r.mediaType === 'movie',
    'movies-upcoming': r => r.mediaType === 'movie' && (r.year ?? 0) >= 2024,
    tv: r => r.mediaType === 'tv',
    'tv-upcoming': r => r.mediaType === 'tv' && (r.year ?? 0) >= 2022,
  };

  const desk: DemoDesk = {
    capabilities: async (): Promise<SeerrCapabilities> => {
      const perms = permsFrom(isMember() ? 32 : 2);
      return {
        userId: ME, perms, fourK: { movie: perms.request4k, tv: false },
        profiles: perms.advanced ? { movie: { list: [{ id: 1, name: 'Any' }, { id: 3, name: 'HD-720p' }, { id: 4, name: 'HD-1080p' }, { id: 5, name: 'Ultra-HD' }, { id: 6, name: 'HD - 720p/1080p' }], defaultId: 6 } } : {},
        specials: false, partialRequests: true,
      };
    },
    detail,
    seasonEpisodes: async () => null,
    discover: async (): Promise<SeerrResult[]> => {
      await sleep(120);
      return ctx.search.filter(r => !r.state && !ctx.requests.some(x => x.tmdbId === r.tmdbId)).slice(0, 12);
    },
    requestsPage: async (o: { scope: 'mine' | 'all'; filter: RequestFilter; take: number; skip: number }): Promise<RequestsPage> => {
      await sleep(140);
      const list = ctx.requests.filter(r => (o.scope === 'all' || isMine(r)) && matchesFilter(r, o.filter)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return { items: list.slice(o.skip, o.skip + o.take).map(toDesk), total: list.length };
    },
    allRequests: async (o: { scope: RequestScope; max?: number }): Promise<RequestsPage> => {
      await sleep(140);
      // a member's Seerr only ever answers with their own requests, whatever the page asks for
      const mineOnly = o.scope === 'mine' || isMember();
      const list = ctx.requests.filter(r => !mineOnly || isMine(r)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return { items: list.slice(0, o.max ?? 400).map(toDesk), total: list.length };
    },
    titleFacts: async (mediaType: 'movie' | 'tv', tmdbId: number): Promise<TitleFacts | null> => { await sleep(60); return factsOf(mediaType, tmdbId); },
    cachedFacts: () => null,
    discoverRail: async (rail: DiscoverRail): Promise<DiscoverPage> => { await sleep(150); return pageOf(ctx.search.filter(RAILS[rail])); },
    genres: async (mediaType: 'movie' | 'tv'): Promise<GenreTile[]> => { await sleep(90); return GENRES[mediaType]; },
    genreList: async (mediaType: 'movie' | 'tv'): Promise<GenreName[]> => { await sleep(60); return GENRES[mediaType].map(g => ({ id: g.id, name: g.name })); },
    browse: async (q: BrowseQuery): Promise<DiscoverPage> => {
      await sleep(160);
      const list = ctx.search.filter((r, i) => r.mediaType === q.mediaType && q.genres.every(g => (i + g) % 3 !== 0)
        && (!q.fromYear || (r.year ?? 0) >= q.fromYear) && (!q.toYear || (r.year ?? 9999) <= q.toYear));
      if (q.sort === 'release.desc') list.sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
      if (q.sort === 'release.asc') list.sort((a, b) => (a.year ?? 0) - (b.year ?? 0));
      return pageOf(list);
    },
    discoverGenre: async (mediaType: 'movie' | 'tv', genreId: number): Promise<DiscoverPage> => {
      await sleep(150);
      return pageOf(ctx.search.filter((r, i) => r.mediaType === mediaType && (i + genreId) % 3 !== 0));
    },
    createRequest: async (input: DeskRequestInput): Promise<DeskRequest> => {
      await sleep(450);
      const hit = ctx.search.find(r => r.tmdbId === input.tmdbId);
      if (isMember() && input.tmdbId === 346698) throw new ApiError(403, 'forbidden', 'forbidden', { message: 'You do not have permission to make this request.' });
      if (input.tmdbId === 346698) throw new ApiError(403, 'forbidden', 'forbidden', { message: 'This title is blocklisted.' });
      const dup = ctx.requests.find(r => r.tmdbId === input.tmdbId && r.mediaType === input.mediaType && r.state !== 'declined' && r.state !== 'available');
      if (dup && input.mediaType === 'movie') throw new ApiError(409, 'client', 'conflict', { message: 'Request for this media already exists.' });
      if (input.mediaType === 'movie' && movieUsed >= 5) throw new ApiError(403, 'forbidden', 'forbidden', { message: 'Quota exceeded.' });
      let seasons: number[] | undefined;
      if (input.mediaType === 'tv') {
        const all = (TV_SEASONS[input.tmdbId] ?? [undefined, undefined, undefined]).map((s, i) => (s ? 0 : i + 1)).filter(Boolean);
        seasons = input.seasons === 'all' || input.seasons == null ? all : input.seasons.filter(n => all.includes(n));
        if (!seasons.length) throw new ApiError(202, 'client', 'No seasons', { message: 'No seasons available to request' });
        // remember them so the sheet shows them as asked next time
        const row = TV_SEASONS[input.tmdbId] ?? (TV_SEASONS[input.tmdbId] = [undefined, undefined, undefined]);
        for (const n of seasons) row[n - 1] = manage() ? 'approved' : 'requested';
      } else movieUsed++;
      const req: SeerrRequest = {
        id: Date.now(), tmdbId: input.tmdbId, mediaType: input.mediaType, title: hit?.title ?? 'Requested title', year: hit?.year, state: manage() ? 'approved' : 'requested',
        requestedBy: myName(), requestedById: ME, createdAt: new Date().toISOString(), seasons, is4k: input.is4k || undefined,
      };
      ctx.requests.unshift(req);
      if (hit) hit.state = req.state;
      return toDesk(req);
    },
    cancelRequest: async (id: number): Promise<void> => {
      await sleep(250);
      const i = ctx.requests.findIndex(r => r.id === id);
      const r = ctx.requests[i];
      if (!r) return;
      if (!(manage() || (isMine(r) && r.state === 'requested'))) throw new ApiError(403, 'forbidden', 'forbidden', { message: 'No permission' });
      ctx.requests.splice(i, 1);
      const hit = ctx.search.find(x => x.tmdbId === r.tmdbId);
      if (hit && !ctx.requests.some(x => x.tmdbId === r.tmdbId)) hit.state = undefined;
      if (r.mediaType === 'movie' && isMine(r) && movieUsed > 0) movieUsed--;
    },
    requestReview: async (id: number): Promise<RequestReview | null> => {
      await sleep(150);
      const r = ctx.requests.find(x => x.id === id);
      return r ? { id: r.id, mediaType: r.mediaType, tmdbId: r.tmdbId, is4k: !!r.is4k, seasons: r.seasons ?? [], requestedBy: r.requestedBy, requestedByJfId: `demo-user-${r.requestedById}` } : null;
    },
    approveRequest: async (id: number, edits?: ApproveEdits): Promise<void> => {
      await sleep(250);
      if (!manage()) throw new ApiError(403, 'forbidden', 'forbidden');
      const r = ctx.requests.find(x => x.id === id);
      if (!r) return;
      if (edits?.seasons && r.mediaType === 'tv') {
        if (!edits.seasons.length) throw new ApiError(202, 'client', 'No seasons left on the request', { message: 'No seasons left on the request' });
        const row = TV_SEASONS[r.tmdbId];
        if (row) for (const n of r.seasons ?? []) if (!edits.seasons.includes(n)) row[n - 1] = undefined;
        r.seasons = [...edits.seasons];
      }
      if (edits?.profileId !== undefined) (r as DeskRequest).profileId = edits.profileId;
      r.state = 'approved';
    },
    declineRequest: async (id: number): Promise<void> => {
      await sleep(250);
      if (!manage()) throw new ApiError(403, 'forbidden', 'forbidden');
      const r = ctx.requests.find(x => x.id === id);
      if (r) { r.state = 'declined'; const hit = ctx.search.find(x => x.tmdbId === r.tmdbId); if (hit) hit.state = undefined; }
    },
    issues: async (): Promise<SeerrIssue[]> => { await sleep(120); return [...issues]; },

    quota: async (): Promise<SeerrQuota> => ({
      movie: { limit: 5, used: movieUsed, remaining: Math.max(0, 5 - movieUsed), days: 7 },
      tv: { limit: null, used: 1, remaining: null, days: null },
    }),
    requests: async (opts: { mine?: boolean; take?: number } = {}): Promise<SeerrRequest[]> =>
      ctx.requests.filter(r => !opts.mine || isMine(r)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, opts.take ?? 30),
    // Home's quick button follows the same rules as the sheet
    request: input => desk.createRequest(input),
    reportIssue: async (input: { mediaType: 'movie' | 'tv'; tmdbId: number; kind: IssueKind; message: string }): Promise<boolean> => {
      await sleep(300);
      const lines = input.message.split('\n');
      const title = (lines[lines.length - 1] ?? '').replace(/\s*\(.*\)\s*$/, '').trim();
      issues.unshift({
        id: Date.now(), kind: input.kind, status: 'open', message: lines[0] ?? '', createdAt: new Date().toISOString(), createdBy: myName(), tmdbId: input.tmdbId,
        mediaType: input.mediaType, title: lines.length > 1 && title ? title : 'Something in the library', replies: 0,
      });
      return true;
    },
  };
  return desk;
}
