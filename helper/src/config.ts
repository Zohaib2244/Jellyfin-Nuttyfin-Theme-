/** Configuration from the environment (see .env.example). Parsing is pure so tests can pass their own object. */

export interface Config {
  host: string;
  port: number;
  jellyfinUrl: string;
  seerrUrl: string;
  sonarrUrl: string;
  radarrUrl: string;
  qbtUrl: string;
  jellystatUrl: string;
  /** Forgejo (LAN address) and the repo whose releases carry the Google TV app */
  forgejoUrl: string;
  forgejoToken: string;
  tvRepo: string;
  /** Web app self-update: the state dir shared with the privileged updater, and the public GitHub repo whose releases carry the app */
  updateDir: string;
  githubRepo: string;
  /** optional, only raises GitHub's rate limit (the repo is public) */
  githubToken: string;
  sonarrKey: string;
  radarrKey: string;
  seerrKey: string;
  jellystatKey: string;
  qbtUser: string;
  qbtPass: string;
  /** container path -> host path, longest container path first */
  pathMaps: Array<{ container: string; host: string }>;
  allowDelete: boolean;
  cli: 'claude' | 'codex';
  cliPath: string;
  cliModel: string;
  cliConfigDir: string;
  cliTimeoutMs: number;
  chatPerMin: number;
  maxPromptChars: number;
  digestMax: number;
}

type Env = Record<string, string | undefined>;

/** NUTTYFIN_* names, falling back to the pre-rename NUTFIN_* spelling so an old env file keeps working. */
const str = (e: Env, k: string, d = ''): string => (e[k] ?? e[k.replace(/^NUTTYFIN_/, 'NUTFIN_')] ?? d).trim();
const url = (e: Env, k: string, d: string): string => str(e, k, d).replace(/\/+$/, '');
const int = (e: Env, k: string, d: number, min: number, max: number): number => {
  const n = Number(str(e, k));
  return Number.isFinite(n) && str(e, k) !== '' ? Math.min(max, Math.max(min, Math.round(n))) : d;
};

export function parsePathMaps(v: string): Config['pathMaps'] {
  return v.split(',').map(p => p.trim()).filter(Boolean).map(p => {
    const i = p.indexOf('=');
    return i > 0 ? { container: p.slice(0, i).replace(/\/+$/, ''), host: p.slice(i + 1).replace(/\/+$/, '') } : null;
  }).filter((x): x is { container: string; host: string } => !!x && !!x.container && !!x.host)
    .sort((a, b) => b.container.length - a.container.length);
}

/** owner/name, nothing else (it is put into a GitHub API path). null when it does not look like one. */
export function parseRepo(v: string): string | null {
  const m = /^([A-Za-z0-9_.-]{1,100})\/([A-Za-z0-9_.-]{1,100})$/.exec(v.trim());
  return m && m[1] !== '..' && m[2] !== '..' ? `${m[1]}/${m[2]}` : null;
}

export function loadConfig(e: Env): Config {
  const cli = str(e, 'NUTTYFIN_CLI', 'claude');
  return {
    host: str(e, 'NUTTYFIN_HELPER_HOST', '127.0.0.1'),
    port: int(e, 'NUTTYFIN_HELPER_PORT', 8120, 1, 65535),
    jellyfinUrl: url(e, 'NUTTYFIN_JELLYFIN_URL', 'http://127.0.0.1:8096'),
    seerrUrl: url(e, 'NUTTYFIN_SEERR_URL', 'http://127.0.0.1:5055'),
    sonarrUrl: url(e, 'NUTTYFIN_SONARR_URL', 'http://127.0.0.1:8989'),
    radarrUrl: url(e, 'NUTTYFIN_RADARR_URL', 'http://127.0.0.1:7878'),
    qbtUrl: url(e, 'NUTTYFIN_QBT_URL', 'http://127.0.0.1:8080'),
    jellystatUrl: url(e, 'NUTTYFIN_JELLYSTAT_URL', 'http://127.0.0.1:8090'),
    forgejoUrl: url(e, 'NUTTYFIN_FORGEJO_URL', 'http://192.168.1.24:3002'),
    forgejoToken: str(e, 'NUTTYFIN_FORGEJO_TOKEN'),
    tvRepo: str(e, 'NUTTYFIN_TV_REPO', 'zohaib/nuttyfin-tv'),
    updateDir: str(e, 'NUTTYFIN_UPDATE_DIR', '/var/lib/nuttyfin-update').replace(/(.)\/+$/, '$1'),
    githubRepo: parseRepo(str(e, 'NUTTYFIN_GITHUB_REPO')) ?? 'Zohaib2244/Jellyfin-Nuttyfin-Theme-',
    githubToken: str(e, 'NUTTYFIN_GITHUB_TOKEN'),
    sonarrKey: str(e, 'NUTTYFIN_SONARR_KEY'),
    radarrKey: str(e, 'NUTTYFIN_RADARR_KEY'),
    seerrKey: str(e, 'NUTTYFIN_SEERR_KEY'),
    jellystatKey: str(e, 'NUTTYFIN_JELLYSTAT_KEY'),
    qbtUser: str(e, 'NUTTYFIN_QBT_USER'),
    qbtPass: str(e, 'NUTTYFIN_QBT_PASS'),
    pathMaps: parsePathMaps(str(e, 'NUTTYFIN_PATH_MAPS')),
    allowDelete: str(e, 'NUTTYFIN_ALLOW_DELETE') === '1',
    cli: cli === 'codex' ? 'codex' : 'claude',
    cliPath: str(e, 'NUTTYFIN_CLI_PATH'),
    cliModel: str(e, 'NUTTYFIN_CLI_MODEL'),
    cliConfigDir: str(e, 'NUTTYFIN_CLI_CONFIG_DIR'),
    cliTimeoutMs: int(e, 'NUTTYFIN_CLI_TIMEOUT_MS', 30_000, 1000, 120_000),
    chatPerMin: int(e, 'NUTTYFIN_CHAT_PER_MIN', 6, 1, 120),
    maxPromptChars: int(e, 'NUTTYFIN_MAX_PROMPT_CHARS', 14_000, 2000, 100_000),
    digestMax: int(e, 'NUTTYFIN_DIGEST_MAX', 400, 20, 2000),
  };
}

/** Container path -> host path (the helper runs on the host, the download apps in containers). Unmapped paths pass through. */
export function toHostPath(cfg: Pick<Config, 'pathMaps'>, p: string): string {
  for (const m of cfg.pathMaps) {
    if (p === m.container) return m.host;
    if (p.startsWith(`${m.container}/`)) return m.host + p.slice(m.container.length);
  }
  return p;
}
