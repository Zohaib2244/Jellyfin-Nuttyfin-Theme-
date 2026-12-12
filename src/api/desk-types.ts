/**
 * Types for the full Requests page ("the desk") and the helper service (phase 5-7). Kept out of types.ts so the
 * shared file only gets a handful of marked additions.
 */
import type { IssueKind, RequestState, SeerrRequest, SeerrResult } from './types';

/* ── Seerr desk ── */
export interface SeerrPerms {
  isAdmin: boolean;
  /** may send requests at all */
  request: boolean;
  requestMovie: boolean;
  requestTv: boolean;
  request4k: boolean;
  /** may choose a quality profile */
  advanced: boolean;
  /** may approve / decline / cancel other people's requests */
  manageRequests: boolean;
  createIssues: boolean;
  viewIssues: boolean;
  manageIssues: boolean;
}

export interface QualityProfile { id: number; name: string }

export interface SeerrCapabilities {
  /** Seerr's own user id (not the Jellyfin id) */
  userId: number;
  perms: SeerrPerms;
  /** 4K requests are switched on in Seerr AND this person may use them */
  fourK: { movie: boolean; tv: boolean };
  /** Present only when this person may choose a quality (Seerr "advanced requests") */
  profiles: { movie?: { list: QualityProfile[]; defaultId?: number }; tv?: { list: QualityProfile[]; defaultId?: number } };
  /** Season 0 (specials) can be requested */
  specials: boolean;
  /** Seerr lets people pick seasons (when false a show is always asked for whole) */
  partialRequests: boolean;
}

export interface SeasonInfo {
  number: number;
  name: string;
  episodes: number;
  airDate?: string;
  /** requested / approved / downloading / available when Seerr knows; undefined = not asked for yet */
  state?: RequestState;
}

/** Everything the "Ask for it" sheet shows about one film or show. */
export interface SeerrDetail {
  tmdbId: number;
  mediaType: 'movie' | 'tv';
  title: string;
  year?: number;
  overview?: string;
  tagline?: string;
  posterPath?: string;
  backdropPath?: string;
  /** 0-10 */
  rating?: number;
  runtimeMin?: number;
  genres: string[];
  state?: RequestState;
  /** Some seasons are in the library, not all */
  partial: boolean;
  /** Item id in Jellyfin when it is in the library */
  jellyfinId?: string;
  seasons: SeasonInfo[];
  /** Open request of the signed-in person for this title, if any (so it can be cancelled) */
  myRequestId?: number;
  /** A few cast members, top billed first */
  cast?: CastMember[];
  /** YouTube trailer (Seerr relatedVideos), when there is one */
  trailer?: { key: string; name: string };
  /** TV: number of seasons */
  seasonCount?: number;
  /** Release / air dates (also cached for the request rows) */
  facts?: TitleFacts;
  /** Seerr media status (1 unknown, 2 pending, 3 processing, 4 partly, 5 available, 6 blocklisted, 7 deleted) */
  mediaStatus?: number;
  /** Live download info from Radarr/Sonarr (empty when nothing is downloading) */
  downloads?: DownloadInfo[];
}

export interface CastMember { name: string; character?: string; profilePath?: string }

/** One entry of Seerr's media.downloadStatus (Radarr/Sonarr queue). */
export interface DownloadInfo {
  /** 0-100, when sizes are known */
  percent?: number;
  /** ISO time the downloader expects to finish */
  eta?: string;
  /** "S1E3" for an episode */
  label?: string;
}

/** The small, cacheable facts a request row needs (title, artwork, dates). */
export interface TitleFacts {
  tmdbId: number;
  mediaType: 'movie' | 'tv';
  title: string;
  year?: number;
  posterPath?: string;
  backdropPath?: string;
  /** film: first cinema (or primary) release; show: first air date. YYYY-MM-DD */
  releaseDate?: string;
  /** film: earliest digital or disc release anywhere. YYYY-MM-DD */
  homeRelease?: string;
  /** show: next episode air date. YYYY-MM-DD */
  nextAirDate?: string;
  /** show: air date per season number */
  seasonAirDates?: Record<string, string>;
  /** show: season numbers Seerr says are in the library (fully) */
  seasonsReady?: number[];
  /** show: season numbers that are only partly in the library */
  seasonsPartly?: number[];
}

/** A request with everything the status stepper needs (raw Seerr numbers kept on purpose: the page derives the stage). */
export interface DeskRequest extends SeerrRequest {
  /** 1 pending, 2 approved, 3 declined, 4 failed, 5 completed */
  requestStatus: number;
  /** Seerr media status, see SeerrDetail.mediaStatus */
  mediaStatus?: number;
  downloads: DownloadInfo[];
  /** last change of the request (approval / decline time for decided ones) */
  updatedAt?: string;
  /** the quality profile chosen for this request (absent = the server's usual one) */
  profileId?: number;
  /** the asker's Jellyfin user id (for the owner's person stats) */
  requestedByJfId?: string;
}

/** A Google TV app release on Forgejo, as the helper reports it. */
export interface TvRelease { tag: string; versionCode: number; notes: string; publishedAt?: string; size?: number }

/** One person's viewing, from the helper (Jellystat). Seconds are watched time. */
export interface UserStats {
  userId: string;
  name?: string;
  plays: number;
  seconds: number;
  last7Seconds: number;
  last30Seconds: number;
  lastWatchedAt?: string;
  days: Array<{ day: string; seconds: number }>;
  top: Array<{ title: string; kind: 'show' | 'film'; plays: number; seconds: number; jellyfinId?: string }>;
  recent: Array<{ title: string; detail?: string; at: string; seconds: number; jellyfinId?: string }>;
  clients: Array<{ name: string; plays: number }>;
  truncated?: boolean;
}

/** A pending request exactly as Seerr stores it, for the owner's review before approving. Editing one must send the
 *  untouched fields back (Seerr's PUT overwrites server, profile, folder and tags with whatever it is given). */
export interface RequestReview {
  id: number;
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  is4k: boolean;
  /** TV: the seasons asked for (empty for a film) */
  seasons: number[];
  requestedBy: string;
  requestedByJfId?: string;
  profileId?: number;
  serverId?: number;
  rootFolder?: string;
  languageProfileId?: number;
  tags?: number[];
}

/** What the owner may change when approving. Anything left out stays as asked. */
export interface ApproveEdits { seasons?: number[]; profileId?: number }

/** A poster in a Discover rail or genre grid. */
export interface DiscoverItem extends SeerrResult {
  backdropPath?: string;
  /** 0-10 */
  rating?: number;
}
export interface DiscoverPage { items: DiscoverItem[]; page: number; totalPages: number; /** Seerr's totalResults, when it says */ total?: number }
export type DiscoverRail = 'trending' | 'movies' | 'movies-upcoming' | 'tv' | 'tv-upcoming';
export interface GenreTile { id: number; name: string; backdrop?: string }

/** A plain genre name (Seerr /genres/movie|tv), for the Browse filter chips. */
export interface GenreName { id: number; name: string }

/** Browse sort as the page knows it; seerr-desk maps "release" to the right Seerr field per media type. */
export type BrowseSort = 'popularity.desc' | 'vote_average.desc' | 'release.desc' | 'release.asc';
/** One Browse query: films OR shows (Seerr's discover endpoints cannot mix the two in one sorted list). */
export interface BrowseQuery {
  mediaType: 'movie' | 'tv';
  /** TMDB genre ids; a title must have all of them */
  genres: readonly number[];
  sort: BrowseSort;
  fromYear?: number;
  toYear?: number;
  /** TMDB network id (shows only) */
  network?: number;
  /** TMDB company id (films only) */
  studio?: number;
}

export type RequestScope = 'mine' | 'all';
/** What the filter chips mean: waiting = not approved yet, onway = approved/downloading, ready = in the library. */
export type RequestFilter = 'all' | 'waiting' | 'onway' | 'ready' | 'declined';

export interface RequestsPage { items: DeskRequest[]; total: number }

export type IssueStatus = 'open' | 'resolved';
export interface SeerrIssue {
  id: number;
  kind: IssueKind;
  status: IssueStatus;
  message: string;
  createdAt: string;
  createdBy: string;
  tmdbId: number;
  mediaType: 'movie' | 'tv';
  title: string;
  posterPath?: string;
  jellyfinId?: string;
  /** replies from the owner */
  replies: number;
}

export type RequestFailureReason = 'permission' | 'quota' | 'duplicate' | 'no-seasons' | 'blocked' | 'unavailable' | 'unknown';
export interface RequestFailureInfo { reason: RequestFailureReason; message: string }

export interface DeskRequestInput {
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  /** TV: season numbers, or 'all' */
  seasons?: number[] | 'all';
  is4k?: boolean;
  profileId?: number;
}

/** What the Requests page needs on top of the basic SeerrApi. Every method fails soft unless it says it throws. */
export interface SeerrDeskApi {
  /** The request as stored, for the approve review. null when it cannot be read. */
  requestReview(id: number): Promise<RequestReview | null>;
  /** Approve a pending request. With `edits` the request is changed first (seasons / quality), then approved; THROWS when the edit is refused. */
  approveRequest(id: number, edits?: ApproveEdits): Promise<void>;
  /** Permissions, 4K, quality profiles. null when Seerr is not available. */
  capabilities(): Promise<SeerrCapabilities | null>;
  /** What one season of a show contains (TMDB, through Seerr). null when it cannot be read. */
  seasonEpisodes(tmdbId: number, season: number, signal?: AbortSignal): Promise<Array<{ episode: number; name: string; overview?: string; airDate?: string; stillPath?: string }> | null>;
  /** One film/show with season states. null when Seerr does not know it. */
  detail(mediaType: 'movie' | 'tv', tmdbId: number, signal?: AbortSignal): Promise<SeerrDetail | null>;
  /** "Popular right now" for the empty search box. */
  discover(signal?: AbortSignal): Promise<import('./types').SeerrResult[]>;
  /** A page of requests with server-side paging. */
  requestsPage(opts: { scope: RequestScope; filter: RequestFilter; take: number; skip: number }): Promise<RequestsPage>;
  /** Every request (or only mine), newest first, WITHOUT per-row title lookups (titles come from the facts cache
   *  when known; use titleFacts for the rest as rows scroll into view). Pages through up to `max` rows. */
  allRequests(opts: { scope: RequestScope; max?: number }): Promise<RequestsPage>;
  /** Title, artwork and dates for one film/show; cached (memory + sessionStorage, about an hour). null when unknown. */
  titleFacts(mediaType: 'movie' | 'tv', tmdbId: number, signal?: AbortSignal): Promise<TitleFacts | null>;
  /** Synchronous peek into the facts cache. */
  cachedFacts(mediaType: 'movie' | 'tv', tmdbId: number): TitleFacts | null;
  /** One Discover rail (Seerr /discover/...). Empty page when Seerr is unavailable. */
  discoverRail(rail: DiscoverRail, page?: number, signal?: AbortSignal): Promise<DiscoverPage>;
  /** Genre tiles with a backdrop (Seerr /discover/genreslider/movie|tv). */
  genres(mediaType: 'movie' | 'tv', signal?: AbortSignal): Promise<GenreTile[]>;
  /** Films or shows of one genre (Seerr /discover/movies|tv?genre=). */
  discoverGenre(mediaType: 'movie' | 'tv', genreId: number, page?: number, signal?: AbortSignal): Promise<DiscoverPage>;
  /** Genre names for the Browse filter (Seerr /genres/movie|tv). [] when unavailable. */
  genreList(mediaType: 'movie' | 'tv', signal?: AbortSignal): Promise<GenreName[]>;
  /** One page of the Browse view (Seerr /discover/movies|tv with genre, sort, years, studio/network).
   *  THROWS when Seerr does not answer, so the page can show an error instead of "nothing found". */
  browse(q: BrowseQuery, page?: number, signal?: AbortSignal): Promise<DiscoverPage>;
  /** Throws ApiError (use explainRequestError). */
  createRequest(input: DeskRequestInput): Promise<SeerrRequest>;
  /** Cancel (own pending, or anyone's with the manage permission). Throws ApiError. */
  cancelRequest(id: number): Promise<void>;
  declineRequest(id: number): Promise<void>;
  /** Problem reports ("issues") of this person, newest first. */
  issues(opts?: { mine?: boolean; take?: number }): Promise<SeerrIssue[]>;
}

/* ── Helper service ── */
export interface HelperHealth { ok: boolean; version: string; features: { calendar: boolean; nutbot: boolean; delete: boolean; deleteEnabled: boolean; /** person stats from Jellystat (absent on an older helper) */ stats?: boolean; /** download single missing episodes through Sonarr (absent on an older helper) */ episodeSearch?: boolean } }

export interface CalendarEntry {
  kind: 'episode' | 'movie';
  /** ISO timestamp the thing airs / is released */
  airs: string;
  title: string;
  /** episode name or release type */
  subtitle?: string;
  season?: number;
  episode?: number;
  /** Jellyfin ids for artwork, present when the show/film is in the library */
  jellyfin?: { seriesId?: string; episodeId?: string; movieId?: string };
  /** Jellyfin has the file already */
  inLibrary: boolean;
  /** Sonarr/Radarr has it downloaded */
  downloaded: boolean;
  overview?: string;
}

export interface NutbotPick { kind: 'library' | 'request'; id?: string; tmdbId?: number; mediaType?: 'movie' | 'tv'; title: string; why: string }
export interface NutbotReply { reply: string; picks: NutbotPick[] }
export interface NutbotTurn { role: 'user' | 'assistant'; text: string }

export type DeleteMode = 'jellyfin-only' | 'arr-and-files' | 'arr-and-files-and-torrent';

export interface DeletePlanModeInfo {
  /** bytes that would really come back on the drive */
  freedBytes: number;
  /** bytes of library files that are removed from the library but stay on disk because something else still links to them */
  keptBytes: number;
  steps: string[];
}

export interface DeletePlan {
  jellyfinId: string;
  title: string;
  kind: 'movie' | 'series';
  /** Radarr/Sonarr entry, when one matches */
  arr: { app: 'radarr' | 'sonarr'; id: number; title: string; path: string } | null;
  files: { count: number; bytes: number };
  torrents: Array<{ hash: string; name: string; state: string; seeding: boolean; ratio: number; sizeBytes: number; sharedFiles: number }>;
  /** the library file(s) are hardlinked to a torrent that is still around */
  hardlinked: boolean;
  modes: Record<DeleteMode, DeletePlanModeInfo>;
  /** plain-language notes ("The torrent is still seeding...") */
  notes: string[];
  /** false when the helper could not read the media drive (the numbers are then 0) */
  measured: boolean;
  deleteEnabled: boolean;
}

export interface DeleteStepResult { step: 'torrent' | 'arr' | 'jellyfin'; label: string; status: 'done' | 'failed' | 'skipped' | 'dry-run'; detail?: string }
export interface DeleteResult { dryRun: boolean; mode: DeleteMode; ok: boolean; steps: DeleteStepResult[]; freedBytes?: number }

/** The helper service client. Everything degrades silently: `available()` is false when the service is not there. */
export type EpisodeSearchResult = { ok: true; episodes: number[] } | { ok: false; message: string };

/** Where a missing episode stands in the downloader. 'arrived' = downloaded, the library has not picked it up yet. */
export type EpisodeDownloadState = 'downloading' | 'importing' | 'arrived' | 'waiting' | 'paused' | 'stalled' | 'blocked' | 'failed';
export interface EpisodeDownload { episode: number; state: EpisodeDownloadState; percent?: number; minutesLeft?: number }

export interface HelperApi {
  /** What the season's missing episodes are doing. null when the helper cannot say. */
  episodeStatus(jellyfinId: string, season: number, signal?: AbortSignal): Promise<EpisodeDownload[] | null>;
  /** Owner only: have Sonarr download these missing episodes. */
  searchEpisodes(input: { jellyfinId: string; season: number; episodes: number[] }): Promise<EpisodeSearchResult>;
  available(): Promise<boolean>;
  health(): Promise<HelperHealth | null>;
  /** "On TV this week". [] when the helper or Sonarr is unavailable. */
  calendar(days?: number): Promise<CalendarEntry[]>;
  /** Remote NutBot brain. Rejects when the CLI is unavailable so the caller can fall back to the local brain. */
  chat(messages: NutbotTurn[], context: Record<string, unknown>, signal?: AbortSignal): Promise<NutbotReply>;
  /** The newest Google TV app release (any signed-in person). null when there is none or updates are off. */
  tvLatest(): Promise<TvRelease | null>;
  /** Where the TV app downloads that release from, with the header that proves who is asking. */
  tvDownload(): { url: string; auth: string };
  /** Owner only: one person's viewing. null when the helper, Jellystat or the key is not there. */
  userStats(jellyfinUserId: string): Promise<UserStats | null>;
  /** Admin only. */
  deletePlan(jellyfinId: string): Promise<DeletePlan>;
  deleteExecute(input: { jellyfinId: string; mode: DeleteMode; confirm: string; dryRun?: boolean }): Promise<DeleteResult>;
  /** Owner only: web app self-update status (never throws). Optional so small test fakes need not implement it. */
  updateStatus?(q: { current?: string; refresh?: boolean }): Promise<UpdateCheck>;
  /** Owner only: queue a release for the updater (never throws). */
  updateStart?(tag: string): Promise<UpdateStartResult>;
}

/* ── web app self-update (helper GET/POST /update) ── */
export type UpdateRunState = 'idle' | 'running' | 'ok' | 'failed' | 'rolled-back';
export interface UpdateRunInfo {
  state: UpdateRunState; target: string | null; message: string;
  startedAt: string | null; finishedAt: string | null; log: string[]; helperRestarting: boolean;
}
export interface UpdateInfo {
  enabled: boolean;
  reason?: string;
  /** what the updater last installed (null: never updated through the updater) */
  deployed: string | null;
  /** what the helper compared with: deployed, else the ?current the app sent */
  current?: string | null;
  latest: { tag: string; publishedAt: string | null; url: string } | null;
  available: boolean;
  /** releases newer than the current one, newest first; notes are plain lines */
  pending: Array<{ tag: string; publishedAt: string | null; notes: string }>;
  state: UpdateRunInfo;
  queued: boolean;
  queuedTag?: string | null;
  stuck: boolean;
  /** when GitHub was last read */
  checkedAt?: string | null;
  /** GitHub did not answer: this is the last good copy */
  stale?: boolean;
}
export type UpdateCheck =
  | { kind: 'ok'; info: UpdateInfo }
  | { kind: 'forbidden' }
  /** no helper, or one without the update route */
  | { kind: 'off' }
  | { kind: 'error'; message: string };
export type UpdateStartResult = { ok: true } | { ok: false; status: number; message: string };
