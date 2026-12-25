import { adminRequest, AdminAPIError } from './client';
export { adminRequest } from './client';

export type StatisticsRange = '24h' | '7d' | '30d';
export type HourBucket = { hour: string; incoming: number; outgoing: number; send_errors: number; accounts: { instance_id: string; incoming: number; outgoing: number }[]; commands: { plugin_id: string; route_id: string; command_name: string; result: 'ok' | 'error' | 'denied'; count: number; duration_ms: number }[] };
export type Statistics = { timezone: string; observed_since: string; buckets: HourBucket[] };
export type SeenUser = { user: string; display_name: string; first_seen_at: string; last_seen_at: string };
export type StoreEntry = { adapter_id?: string; repo: string; role: string; tags: string[]; id: string; name: string; description?: string; version: string; author?: string; stars?: number; icon_url?: string };
export type StoreCounts = { all: number; plugin: number; adapter: number; agent: number; webui: number };
export type StoreSort = 'stars' | 'name';
export type StorePage = { source: string; fetched_at: string; stale: boolean; error?: string; items: StoreEntry[]; total: number; counts: StoreCounts };
export type StoreCheck = { repo: string; role: string; id: string; name: string; version: string; release_url: string; description?: string; author?: string; warnings: string[] };
export type LatestRelease = { repo: string; version: string; release_url: string; markdown: string; fetched_at: string };
const root = '/plugins/alonabot-webui-admin';
export function getStatistics(range: StatisticsRange): Promise<Statistics> { return adminRequest(`${root}/stats?${new URLSearchParams({ range })}`); }
export function listSeenUsers(): Promise<SeenUser[]> { return adminRequest(`${root}/users`); }
export function deleteSeenUser(user: string): Promise<void> { return adminRequest(`${root}/users?${new URLSearchParams({ user })}`, { method: 'DELETE' }); }
export type StoreMirror = 'auto' | 'github' | 'jsdelivr' | (string & {});

/** 商店分页查询参数。 */
export interface StoreQueryInput {
  readonly source: string;
  readonly mirror: StoreMirror;
  readonly role: string;
  readonly q: string;
  readonly tags?: readonly string[];
  readonly sort: StoreSort;
  readonly offset: number;
  readonly limit: number;
  readonly refresh: boolean;
}

export function getStore(input: StoreQueryInput): Promise<StorePage> {
  const params = new URLSearchParams({
    source: input.source,
    mirror: input.mirror,
    role: input.role,
    q: input.q,
    sort: input.sort,
    offset: String(input.offset),
    limit: String(input.limit),
    refresh: String(input.refresh),
  });
  for (const tag of input.tags ?? []) {
    params.append('tag', tag);
  }
  return adminRequest(`${root}/store?${params}`);
}
export function checkStoreRepo(repo: string): Promise<StoreCheck> { return adminRequest(`${root}/store/check?${new URLSearchParams({ repo })}`); }
export async function getLatestRelease(repo: string): Promise<LatestRelease | null> {
  try { return await adminRequest<LatestRelease>(`/api/v1/core/github/release?${new URLSearchParams({ source: repo })}`); }
  catch (error) { if (error instanceof AdminAPIError && error.status === 404 && error.code === 'NOT_FOUND') return null; throw error; }
}

export interface ReleaseSummary {
  readonly version?: string;
  readonly release_url?: string;
  readonly fetched_at?: string;
  readonly error?: { code: string; safe_message: string; retry_at?: string };
}

export function getLatestReleases(): Promise<{ releases: Record<string, ReleaseSummary> }> {
  return adminRequest('/api/v1/core/github/releases');
}
export function getSeenVersion(component: string): Promise<{ version: string | null }> { return adminRequest(`${root}/changelog/seen?${new URLSearchParams({ component })}`); }
export function setSeenVersion(component: string, version: string): Promise<void> { return adminRequest(`${root}/changelog/seen`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ component, version }) }); }
