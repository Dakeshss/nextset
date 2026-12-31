import { config } from "./config";
import { decrypt, encrypt } from "./crypto";
import { getKV, keys, type UserRecord } from "./store";
import type { ExerciseHistoryEntry, ExerciseTemplate, Routine, Workout } from "./types";

export interface Tokens {
  access: string;
  refresh: string;
  expiresAt: number; // ms epoch
}

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  user_id: string;
  username?: string;
  profile_pic?: string | null;
}

export class HevyError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function sealTokens(t: TokenResponse): string {
  return encrypt(JSON.stringify({ access: t.access_token, refresh: t.refresh_token, expiresAt: Date.now() + t.expires_in * 1000 } satisfies Tokens));
}

export function openTokens(box: string): Tokens {
  return JSON.parse(decrypt(box));
}

async function tokenRequest(params: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(config.hevyToken, {
    method: "POST",
    signal: AbortSignal.timeout(10_000),
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ ...params, client_id: config.clientId, client_secret: config.clientSecret }),
  });
  if (!res.ok) throw new HevyError(res.status, `Token request failed: ${res.status} ${await res.text().catch(() => "")}`.slice(0, 300));
  return res.json();
}

export function exchangeCode(code: string) {
  return tokenRequest({ grant_type: "authorization_code", code });
}

/**
 * A valid access token for the user. Refresh tokens are single use, so the
 * refreshed pair is saved with a conditional write. If another job refreshed
 * first, we use the pair it saved instead.
 */
export async function getAccessToken(userId: string): Promise<string> {
  const kv = getKV();
  for (let attempt = 0; attempt < 3; attempt++) {
    const cur = await kv.get<UserRecord>(keys.user(userId));
    if (!cur) throw new HevyError(401, "User not connected");
    let t: Tokens;
    try {
      t = openTokens(cur.value.tokens);
    } catch {
      // Tokens sealed with an old key (the client secret was rotated): the user has to reconnect.
      await kv.set(keys.user(userId), { ...cur.value, disconnected: true }, { onlyIfMatch: cur.etag });
      throw new HevyError(401, "Stored Hevy tokens can't be read; reconnect needed");
    }
    if (t.expiresAt - 60_000 > Date.now()) return t.access;
    let fresh: TokenResponse;
    try {
      fresh = await tokenRequest({ grant_type: "refresh_token", refresh_token: t.refresh });
    } catch (e) {
      // Someone else may have used this refresh token a moment ago.
      const again = await kv.get<UserRecord>(keys.user(userId));
      if (again && again.value.tokens !== cur.value.tokens) continue;
      // Only a rejected refresh token means access is really gone; a timeout or 5xx is retried later.
      const status = (e as HevyError).status;
      if (again && (status === 400 || status === 401)) await kv.set(keys.user(userId), { ...again.value, disconnected: true });
      throw e;
    }
    // Hevy has now retired the old refresh token, so the new pair must be saved
    // even if something else (a sync time, a setting) changed the record meanwhile.
    const sealed = sealTokens(fresh);
    let base = cur;
    for (let w = 0; w < 6; w++) {
      if (await kv.set(keys.user(userId), { ...base.value, tokens: sealed, disconnected: false }, { onlyIfMatch: base.etag })) return fresh.access_token;
      const latest = await kv.get<UserRecord>(keys.user(userId));
      if (!latest) throw new HevyError(401, "User not connected");
      if (latest.value.tokens !== cur.value.tokens) {
        // Another job refreshed too (Hevy accepted both); keep whichever is saved and use ours for this call.
        return fresh.access_token;
      }
      base = latest;
    }
    throw new HevyError(409, "Could not save refreshed tokens");
  }
  throw new HevyError(409, "Token refresh raced too many times");
}

export class HevyClient {
  constructor(private userId: string, private token?: string) {}
  private templates = new Map<string, Promise<ExerciseTemplate | undefined>>();

  private async call<T>(path: string, init: RequestInit = {}, retry = true, attempt = 0): Promise<T> {
    const token = this.token ?? (await getAccessToken(this.userId));
    const res = await fetch(`${config.hevyApi}${path}`, {
      signal: AbortSignal.timeout(10_000),
      ...init,
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json", ...(init.body ? { "Content-Type": "application/json" } : {}), ...init.headers },
    });
    if (res.status === 401 && retry && !this.token) {
      // Force a refresh on the next call by expiring the stored token.
      const kv = getKV();
      const cur = await kv.get<UserRecord>(keys.user(this.userId));
      if (cur) {
        try {
          const t = openTokens(cur.value.tokens);
          await kv.set(keys.user(this.userId), { ...cur.value, tokens: encrypt(JSON.stringify({ ...t, expiresAt: 0 })) }, { onlyIfMatch: cur.etag });
        } catch {
          /* unreadable tokens: getAccessToken marks the user disconnected */
        }
      }
      return this.call(path, init, false);
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 3) {
      // Busy or briefly down: wait (as long as Hevy asks, up to 5 s) and try again, up to 3 times.
      const after = Number(res.headers.get("retry-after"));
      const wait = Number.isFinite(after) && after > 0 ? Math.min(5_000, after * 1000) : 400 * 2 ** attempt + Math.random() * 300;
      await new Promise((r) => setTimeout(r, wait));
      return this.call(path, init, retry, attempt + 1);
    }
    if (!res.ok) throw new HevyError(res.status, `${init.method ?? "GET"} ${path} failed: ${res.status} ${(await res.text().catch(() => "")).slice(0, 200)}`);
    return res.status === 204 ? (undefined as T) : res.json();
  }

  getWorkout(id: string) {
    return this.call<Workout>(`/v1/workouts/${encodeURIComponent(id)}`);
  }

  /** The most recent workout started from a routine, from the last 30 workouts. */
  async lastWorkoutFor(routineId: string): Promise<Workout | null> {
    for (let page = 1; page <= 3; page++) {
      const r = await this.call<{ page: number; page_count: number; workouts: Workout[] }>(`/v1/workouts?page=${page}&pageSize=10`);
      const hit = (r.workouts ?? []).find((w) => w.routine_id === routineId);
      if (hit) return hit;
      if (!r.page_count || page >= r.page_count) break;
    }
    return null;
  }

  /** The newest workouts of any kind, newest first. */
  async recentWorkouts(count: number): Promise<Workout[]> {
    type Page = { page_count?: number; workouts?: Workout[] };
    const get = (page: number) => this.call<Page>(`/v1/workouts?page=${page}&pageSize=10`);
    const first = await get(1);
    const pages = Math.min(Math.ceil(count / 10), first.page_count ?? 1);
    const rest = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, i) => get(i + 2)));
    return [first, ...rest].flatMap((p) => p.workouts ?? []).slice(0, count);
  }

  /** The most recent workout of any kind. */
  async latestWorkout(): Promise<Workout | null> {
    const r = await this.call<{ workouts?: Workout[] }>(`/v1/workouts?page=1&pageSize=1`);
    return r.workouts?.[0] ?? null;
  }

  async getRoutine(id: string): Promise<Routine> {
    const r = await this.call<{ routine: Routine } | Routine>(`/v1/routines/${encodeURIComponent(id)}`);
    return "routine" in r ? r.routine : r;
  }

  async listRoutines(): Promise<Routine[]> {
    type Page = { page: number; page_count: number; routines: Routine[] };
    const get = (page: number) => this.call<Page>(`/v1/routines?page=${page}&pageSize=10`);
    const first = await get(1);
    // Hevy pages routines 10 at a time: fetch the rest together, not one after another.
    const rest = await Promise.all(Array.from({ length: Math.min(19, Math.max(0, (first.page_count ?? 1) - 1)) }, (_, i) => get(i + 2)));
    return [first, ...rest].flatMap((p) => p.routines ?? []);
  }

  async putRoutine(id: string, body: unknown): Promise<Routine> {
    const r = await this.call<{ routine: Routine } | Routine | Routine[]>(`/v1/routines/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(body) });
    if (Array.isArray(r)) return r[0];
    return "routine" in r ? (r as { routine: Routine }).routine : (r as Routine);
  }

  /** Exercise details: asked for once per client, however many routines use the exercise. */
  getTemplate(id: string): Promise<ExerciseTemplate | undefined> {
    const known = this.templates.get(id);
    if (known) return known;
    const p = this.readTemplate(id);
    this.templates.set(id, p);
    return p;
  }

  private async readTemplate(id: string): Promise<ExerciseTemplate | undefined> {
    const kv = getKV();
    const cached = await kv.get<ExerciseTemplate>(keys.template(this.userId, id));
    if (cached) return cached.value;
    try {
      const t = await this.call<ExerciseTemplate>(`/v1/exercise_templates/${encodeURIComponent(id)}`);
      await kv.set(keys.template(this.userId, id), t);
      return t;
    } catch {
      return undefined;
    }
  }

  async exerciseHistory(templateId: string): Promise<ExerciseHistoryEntry[]> {
    const r = await this.call<{ exercise_history?: ExerciseHistoryEntry[] }>(`/v1/exercise_history/${encodeURIComponent(templateId)}`);
    return r.exercise_history ?? [];
  }

  /** Workout events since a time, newest first. */
  async workoutEventsSince(since: string): Promise<Array<{ type: string; workout?: Workout; id?: string }>> {
    const out: Array<{ type: string; workout?: Workout; id?: string }> = [];
    for (let page = 1; page <= 20; page++) {
      const r = await this.call<{ page: number; page_count: number; events: Array<{ type: string; workout?: Workout; id?: string }> }>(`/v1/workouts/events?page=${page}&pageSize=10&since=${encodeURIComponent(since)}`);
      out.push(...(r.events ?? []));
      if (!r.page_count || page >= r.page_count) break;
    }
    return out;
  }
}
