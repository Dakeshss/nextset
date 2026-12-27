import type { RuleConfig, RuleState, RoutineSet, Units, Routine } from "./types";
import type { ExerciseEdit } from "./routine";

/** Tiny key-value interface: Netlify Blobs in production, memory in tests and local dev. */
export interface KV {
  get<T>(key: string): Promise<{ value: T; etag?: string } | null>;
  set(key: string, value: unknown, opts?: { onlyIfNew?: boolean; onlyIfMatch?: string }): Promise<boolean>;
  delete(key: string): Promise<void>;
  list(prefix: string): Promise<string[]>;
}

export class MemoryKV implements KV {
  private m = new Map<string, { v: string; etag: string }>();
  private n = 0;
  async get<T>(key: string) {
    const e = this.m.get(key);
    return e ? { value: JSON.parse(e.v) as T, etag: e.etag } : null;
  }
  async set(key: string, value: unknown, opts?: { onlyIfNew?: boolean; onlyIfMatch?: string }) {
    const cur = this.m.get(key);
    if (opts?.onlyIfNew && cur) return false;
    if (opts?.onlyIfMatch && cur?.etag !== opts.onlyIfMatch) return false;
    this.m.set(key, { v: JSON.stringify(value), etag: `e${++this.n}` });
    return true;
  }
  async delete(key: string) {
    this.m.delete(key);
  }
  async list(prefix: string) {
    return [...this.m.keys()].filter((k) => k.startsWith(prefix)).sort();
  }
}

class BlobsKV implements KV {
  private storePromise = import("@netlify/blobs").then(({ getStore }) => getStore({ name: "nextset", consistency: "strong" }));
  // Netlify Blobs' GET on a missing key can hang in Netlify Functions, while
  // HEAD (getMetadata) answers at once, so check that the key exists first.
  async get<T>(key: string) {
    const s = await this.storePromise;
    if (!(await s.getMetadata(key))) return null;
    const r = await s.getWithMetadata(key, { type: "json" });
    return r ? { value: r.data as T, etag: r.etag } : null;
  }
  async set(key: string, value: unknown, opts?: { onlyIfNew?: boolean; onlyIfMatch?: string }) {
    const s = await this.storePromise;
    const o = opts?.onlyIfNew ? { onlyIfNew: true as const } : opts?.onlyIfMatch ? { onlyIfMatch: opts.onlyIfMatch } : undefined;
    const r = await s.setJSON(key, value, o);
    return r.modified;
  }
  async delete(key: string) {
    const s = await this.storePromise;
    if (!(await s.getMetadata(key))) return;
    await s.delete(key);
  }
  async list(prefix: string) {
    const s = await this.storePromise;
    const { blobs } = await s.list({ prefix });
    return blobs.map((b) => b.key).sort();
  }
}

let kv: KV | null = null;
export function getKV(): KV {
  // Netlify Blobs everywhere except local runs that opt into memory storage.
  if (!kv) kv = process.env.NEXTSET_MEMORY_KV === "1" ? new MemoryKV() : new BlobsKV();
  return kv;
}
export function setKV(k: KV) {
  kv = k;
}

// ---- Records ----

export interface UserRecord {
  userId: string;
  username: string;
  profilePic: string | null;
  tokens: string; // encrypted JSON {access, refresh, expiresAt}
  units: Units;
  askFirst: boolean;
  connectedAt: string;
  lastSyncAt?: string;
  routinesRefreshedAt?: string;
  /** Routines in Hevy that NextSet isn't set up for, from the last refresh. */
  otherRoutines?: Array<{ id: string; title: string }>;
  setupDone?: boolean;
  disconnected?: boolean;
}

export interface ExerciseRule {
  title: string;
  templateId: string;
  index: number;
  rule: RuleConfig;
  state: RuleState;
  /** Left/right tracking. Unset means auto (same exercise twice in a routine). */
  side?: "left" | "right" | "none";
  /** For a left/right pair: keep both at the same weight (default on). */
  keepEven?: boolean;
}

export interface RoutineRules {
  routineId: string;
  title: string;
  enabled: boolean;
  exercises: Record<string, ExerciseRule>; // key: `${index}:${templateId}`
}

export interface RulesRecord {
  routines: Record<string, RoutineRules>;
}

export interface ChangeItem {
  index: number;
  templateId: string;
  title: string;
  ruleKind: RuleConfig["kind"];
  changed: boolean;
  before: RoutineSet[];
  after: RoutineSet[];
  reason: string;
  stall?: string;
  prevState: RuleState;
  nextState: RuleState;
  /** Working sets as logged (weight, reps, RPE). Older records don't have it. */
  done?: Array<{ weight_kg: number | null; reps: number | null; rpe?: number | null }>;
  side?: "left" | "right";
  /** This side earned a jump but is waiting for the other side. */
  heldForSide?: boolean;
}

export type ChangeStatus = "applied" | "pending" | "undone" | "rejected" | "nochange" | "error";

export interface ChangeRecord {
  id: string; // sortable: ISO time + random
  userId: string;
  workoutId: string;
  workoutTitle: string;
  routineId: string;
  routineTitle: string;
  createdAt: string;
  status: ChangeStatus;
  items: ChangeItem[];
  edits: ExerciseEdit[];
  error?: string;
}

export const keys = {
  user: (u: string) => `users/${u}`,
  rules: (u: string) => `rules/${u}`,
  processed: (u: string, w: string) => `processed/${u}/${w}`,
  processedAll: (u: string) => `processed/${u}/`,
  change: (u: string, id: string) => `changes/${u}/${id}`,
  changes: (u: string) => `changes/${u}/`,
  version: (u: string, changeId: string) => `versions/${u}/${changeId}`,
  versions: (u: string) => `versions/${u}/`,
  template: (u: string, t: string) => `templates/${u}/${t}`,
  templates: (u: string) => `templates/${u}/`,
};

export async function getUser(userId: string) {
  return (await getKV().get<UserRecord>(keys.user(userId)))?.value ?? null;
}

/** Full write. Only for sign-in, which brings fresh tokens. Use patchUser everywhere else. */
export async function saveUser(u: UserRecord) {
  await getKV().set(keys.user(u.userId), u);
}

type UserPatch = Partial<Omit<UserRecord, "userId" | "tokens">>;

/**
 * Change some fields of the user record without touching anything else.
 * Never writes tokens, so it can't put back a refresh token Hevy has retired.
 */
export async function patchUser(userId: string, patch: UserPatch) {
  const kv = getKV();
  for (let i = 0; i < 6; i++) {
    const cur = await kv.get<UserRecord>(keys.user(userId));
    if (!cur) return;
    const { tokens: _t, userId: _u, ...safe } = patch as UserPatch & { tokens?: unknown; userId?: unknown };
    if (await kv.set(keys.user(userId), { ...cur.value, ...safe }, { onlyIfMatch: cur.etag })) return;
  }
  throw new Error("Could not save settings, please try again");
}

export async function listUserIds(): Promise<string[]> {
  return (await getKV().list("users/")).map((k) => k.slice("users/".length));
}

export async function getRules(userId: string): Promise<RulesRecord> {
  return (await getKV().get<RulesRecord>(keys.rules(userId)))?.value ?? { routines: {} };
}

/** Read-modify-write with optimistic locking. */
export async function updateRules(userId: string, fn: (r: RulesRecord) => void): Promise<RulesRecord> {
  const kvs = getKV();
  for (let i = 0; i < 5; i++) {
    const cur = await kvs.get<RulesRecord>(keys.rules(userId));
    const value = cur?.value ?? { routines: {} };
    fn(value);
    const ok = cur ? await kvs.set(keys.rules(userId), value, { onlyIfMatch: cur.etag }) : await kvs.set(keys.rules(userId), value, { onlyIfNew: true });
    if (ok) return value;
  }
  throw new Error("Could not save rules after 5 tries");
}

export async function saveChange(c: ChangeRecord) {
  await getKV().set(keys.change(c.userId, c.id), c);
}

export async function getChange(userId: string, id: string) {
  return (await getKV().get<ChangeRecord>(keys.change(userId, id)))?.value ?? null;
}

export async function listChanges(userId: string, limit = 30): Promise<ChangeRecord[]> {
  const ks = (await getKV().list(keys.changes(userId))).reverse().slice(0, limit);
  const out = await Promise.all(ks.map((k) => getKV().get<ChangeRecord>(k)));
  return out.filter((x): x is { value: ChangeRecord; etag?: string } => !!x).map((x) => x.value);
}

export async function saveVersion(userId: string, changeId: string, routine: Routine) {
  await getKV().set(keys.version(userId, changeId), routine);
}

export async function getVersion(userId: string, changeId: string) {
  return (await getKV().get<Routine>(keys.version(userId, changeId)))?.value ?? null;
}

/** Remove everything stored for a user. */
export async function deleteUserData(userId: string) {
  const k = getKV();
  const all = [
    keys.user(userId),
    keys.rules(userId),
    ...(await k.list(keys.changes(userId))),
    ...(await k.list(keys.versions(userId))),
    ...(await k.list(keys.templates(userId))),
    ...(await k.list(keys.processedAll(userId))),
  ];
  await Promise.all(all.map((x) => k.delete(x)));
}
