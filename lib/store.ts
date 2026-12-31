import type { Reply } from "./replies";
import type { LiftsRecord } from "./lifts";
import type { RepGoal, RuleConfig, RuleState, RoutineSet, Units, Routine } from "./types";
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

/** Every storage request gives up after 8 s instead of hanging until the function is killed. */
const timedFetch: typeof fetch = (input, init) => fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(8_000) });

class BlobsKV implements KV {
  private storePromise = import("@netlify/blobs").then(({ getStore }) => getStore({ name: "nextset", consistency: "strong", fetch: timedFetch }));
  // Netlify Blobs' GET on a missing key can hang, while HEAD (getMetadata)
  // answers at once. Send both together: one round trip when the key exists,
  // and an immediate null when it doesn't (the GET then times out on its own).
  async get<T>(key: string) {
    const s = await this.storePromise;
    const full = s.getWithMetadata(key, { type: "json" }).catch(() => undefined);
    if (!(await s.getMetadata(key))) return null;
    let r = await full;
    if (r === undefined) r = await s.getWithMetadata(key, { type: "json" }); // the parallel GET failed: try once more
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
  // Next can load this file more than once in a server, so the in-memory one is shared between copies.
  const shared = globalThis as { nextsetMemory?: KV };
  if (!kv) kv = process.env.NEXTSET_MEMORY_KV === "1" ? (shared.nextsetMemory ??= new MemoryKV()) : new BlobsKV();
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
  /** Bumped to sign out every device. */
  sessionVersion?: number;
  /** Routines in Hevy that NextSet isn't set up for, from the last refresh. */
  otherRoutines?: Array<{ id: string; title: string }>;
  /** Say which plates to load on barbell lifts (default on), and what the bar weighs in the lifter's units. */
  plates?: boolean;
  bar?: number;
  /** The rep range they chose for their lifts. Unset: go by each routine, and 8-12 where it doesn't say. */
  repRange?: RepGoal;
  /** Ease back in after time off (default on). */
  comeback?: boolean;
  /** When the last workout in Hevy ended, from any routine. */
  lastWorkoutAt?: string;
  /** The break already dealt with ("<last workout>|<percent>|<latest change>"), so each step happens once. */
  easedFor?: string;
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
  /** Weights this machine or rack can load, in kg (entered by the lifter). */
  stack?: number[];
  /** Weights logged on this exercise, in kg (learned from workouts). */
  seenKg?: number[];
  /** Hevy's equipment type, for working out which plates to load. */
  equipment?: string;
  /** The change whose "stuck" question has been answered, so it isn't asked again. */
  stallSeen?: string;
  /** When they answered, so a lift they chose to leave alone isn't raised again for two weeks. */
  stallSeenAt?: string;
}

export interface RoutineRules {
  routineId: string;
  title: string;
  enabled: boolean;
  exercises: Record<string, ExerciseRule>; // key: `${index}:${templateId}`
  /** Warm-ups scale with the working weight (default on). */
  warmupsFollow?: boolean;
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
  /** Plates to load for the new weight, e.g. "20 + 1.25 a side". */
  load?: string;
  /** What the lifter told NextSet by typing on the exercise in Hevy. */
  reply?: Reply;
  /** The weight it earned, when heldForSide. */
  earnedKg?: number;
}

export type ChangeStatus = "applied" | "applying" | "pending" | "undone" | "rejected" | "nochange" | "error";

export interface ChangeRecord {
  id: string; // sortable: ISO time + random
  userId: string;
  workoutId: string;
  workoutTitle: string;
  routineId: string;
  routineTitle: string;
  createdAt: string;
  /** When the workout itself finished. createdAt is when NextSet got to it. Older records don't have it. */
  trainedAt?: string;
  status: ChangeStatus;
  /** Not the result of a workout. "comeback": lighter weights after time off. "reset": the lifter's answer to a stuck lift. "range": the rep range they chose. */
  kind?: "comeback" | "reset" | "range";
  /** Comeback: when the break started (ms) and how much was taken off (0.1 = 10%). */
  breakFrom?: number;
  breakPct?: number;
  /** A rule this change also edited, so undo can put it back. */
  ruleBefore?: { key: string; rule: RuleConfig };
  /** Range: each exercise's rule before and after, so the write, a retry and undo all agree. */
  rules?: Record<string, { before: RuleConfig; after: RuleConfig }>;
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
  history: (u: string) => `history/${u}`,
  lifts: (u: string) => `lifts/${u}`,
};

/** Changes kept in the per-user history read by the dashboard and Progress page. */
export const HISTORY_CAP = 300;

interface HistoryDoc {
  v: 1;
  changes: ChangeRecord[]; // newest first, without edits, sets trimmed
}

const trimSets = (sets: RoutineSet[]) =>
  sets.map((x) => ({ type: x.type, weight_kg: x.weight_kg ?? null, reps: x.reps ?? null, ...(x.rep_range ? { rep_range: x.rep_range } : {}) }));

/** What the history keeps of a change: everything the pages show, nothing they don't. */
function forHistory(c: ChangeRecord): ChangeRecord {
  return { ...c, edits: [], items: c.items.map((i) => ({ ...i, before: trimSets(i.before), after: trimSets(i.after) })) };
}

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
    const before = JSON.stringify(value);
    fn(value);
    if (cur && JSON.stringify(value) === before) return value; // nothing changed: skip the write
    const ok = cur ? await kvs.set(keys.rules(userId), value, { onlyIfMatch: cur.etag }) : await kvs.set(keys.rules(userId), value, { onlyIfNew: true });
    if (ok) return value;
  }
  throw new Error("Could not save rules after 5 tries");
}

export async function getLifts(userId: string): Promise<LiftsRecord | null> {
  return (await getKV().get<LiftsRecord>(keys.lifts(userId)))?.value ?? null;
}

/** Change the workout log behind My lifts, with the same locking as the rules. */
export async function updateLifts(userId: string, fn: (r: LiftsRecord) => void): Promise<LiftsRecord> {
  const kvs = getKV();
  for (let i = 0; i < 6; i++) {
    const cur = await kvs.get<LiftsRecord>(keys.lifts(userId));
    const value: LiftsRecord = cur ? structuredClone(cur.value) : { v: 1, workouts: [], info: {}, goals: {}, since: Date.now() };
    fn(value);
    if (cur && JSON.stringify(value) === JSON.stringify(cur.value)) return value;
    if (await kvs.set(keys.lifts(userId), value, cur ? { onlyIfMatch: cur.etag } : { onlyIfNew: true })) return value;
  }
  throw new Error("Could not save the workout log");
}

/**
 * Save a change: the full record (for approve and undo) plus its entry in the
 * user's history, so pages read one document instead of one per change.
 */
export async function saveChange(c: ChangeRecord) {
  await getKV().set(keys.change(c.userId, c.id), c);
  await updateHistory(c.userId, (list) => {
    const i = list.findIndex((x) => x.id === c.id);
    if (i >= 0) list[i] = forHistory(c);
    else list.push(forHistory(c));
  });
}

async function updateHistory(userId: string, fn: (list: ChangeRecord[]) => void) {
  const kvs = getKV();
  for (let i = 0; i < 8; i++) {
    const cur = await kvs.get<HistoryDoc>(keys.history(userId));
    const list = cur ? cur.value.changes : await rebuildHistoryList(userId);
    fn(list);
    list.sort((a, b) => b.id.localeCompare(a.id));
    const value: HistoryDoc = { v: 1, changes: list.slice(0, HISTORY_CAP) };
    const ok = cur ? await kvs.set(keys.history(userId), value, { onlyIfMatch: cur.etag }) : await kvs.set(keys.history(userId), value, { onlyIfNew: true });
    if (ok) return;
  }
  throw new Error("Could not update history");
}

/** One-off for users from before the history document: read their change records once. */
async function rebuildHistoryList(userId: string): Promise<ChangeRecord[]> {
  const ks = (await getKV().list(keys.changes(userId))).reverse().slice(0, HISTORY_CAP);
  const out: ChangeRecord[] = [];
  for (let i = 0; i < ks.length; i += 20) {
    const batch = await Promise.all(ks.slice(i, i + 20).map((k) => getKV().get<ChangeRecord>(k)));
    for (const b of batch) if (b) out.push(forHistory(b.value));
  }
  return out;
}

export async function getChange(userId: string, id: string) {
  return (await getKV().get<ChangeRecord>(keys.change(userId, id)))?.value ?? null;
}

/** The newest changes, from the history document (one read). Records here have no edits: use getChange for those. */
export async function listChanges(userId: string, limit = 30): Promise<ChangeRecord[]> {
  const cur = await getKV().get<HistoryDoc>(keys.history(userId));
  if (cur) return cur.value.changes.slice(0, limit);
  const list = await rebuildHistoryList(userId);
  if (list.length) await getKV().set(keys.history(userId), { v: 1, changes: list } satisfies HistoryDoc, { onlyIfNew: true });
  return list.slice(0, limit);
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
    keys.history(userId),
    keys.lifts(userId),
    ...(await k.list(keys.changes(userId))),
    ...(await k.list(keys.versions(userId))),
    ...(await k.list(keys.templates(userId))),
    ...(await k.list(keys.processedAll(userId))),
  ];
  await Promise.all(all.map((x) => k.delete(x)));
}
