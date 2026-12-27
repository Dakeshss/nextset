import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

process.env.HEVY_CLIENT_ID = "id";
process.env.HEVY_CLIENT_SECRET = "secret";

const { getAccessToken, openTokens, sealTokens } = await import("../lib/hevy");
const { getUser, MemoryKV, patchUser, saveUser, setKV } = await import("../lib/store");

let n = 0;
let used = new Set<string>();
let onRefresh: () => Promise<void> = async () => {};

beforeEach(async () => {
  setKV(new MemoryKV());
  n = 0;
  used = new Set();
  onRefresh = async () => {};
  // Hevy's token endpoint: each refresh token works once.
  vi.stubGlobal("fetch", async (_url: string, init: { body: URLSearchParams | string }) => {
    const rt = new URLSearchParams(String(init.body)).get("refresh_token")!;
    if (used.has(rt)) return new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 });
    used.add(rt);
    await onRefresh();
    n++;
    return new Response(JSON.stringify({ access_token: `a${n}`, refresh_token: `r${n}`, expires_in: 3600, user_id: "U" }), { status: 200 });
  });
  await saveUser({ userId: "U", username: "x", profilePic: null, tokens: sealTokens({ access_token: "a0", refresh_token: "r0", expires_in: -10, user_id: "U" }), units: "kg", askFirst: false, connectedAt: "2026-12-01T00:00:00Z" });
});
afterEach(() => vi.unstubAllGlobals());

describe("token refresh", () => {
  it("keeps the new tokens when another write lands during the refresh", async () => {
    onRefresh = () => patchUser("U", { lastSyncAt: "now" });
    expect(await getAccessToken("U")).toBe("a1");
    const u = (await getUser("U"))!;
    expect(openTokens(u.tokens).refresh).toBe("r1");
    expect(u.lastSyncAt).toBe("now");
    expect(u.disconnected).toBeFalsy();
    // And the next refresh still works.
    await saveUser({ ...u, tokens: sealTokens({ access_token: "a1", refresh_token: "r1", expires_in: -10, user_id: "U" }) });
    expect(await getAccessToken("U")).toBe("a2");
  });
  it("a settings save after a refresh can't put back a spent refresh token", async () => {
    const stale = (await getUser("U"))!;
    await getAccessToken("U"); // refreshes to r1
    await patchUser("U", { ...stale, askFirst: true } as never);
    const u = (await getUser("U"))!;
    expect(openTokens(u.tokens).refresh).toBe("r1");
    expect(u.askFirst).toBe(true);
  });
  it("only a rejected refresh token disconnects", async () => {
    vi.stubGlobal("fetch", async () => new Response("down", { status: 503 }));
    await expect(getAccessToken("U")).rejects.toThrow();
    expect((await getUser("U"))!.disconnected).toBeFalsy();
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 400 }));
    await expect(getAccessToken("U")).rejects.toThrow();
    expect((await getUser("U"))!.disconnected).toBe(true);
  });
});

describe("sessions", () => {
  it("sign, verify, expire and revoke", async () => {
    const { signSession, readSession } = await import("../lib/session");
    const v = signSession("U", 3);
    expect(readSession(v)).toEqual({ userId: "U", version: 3 });
    expect(readSession(v.replace(".3.", ".4."))).toBeNull(); // can't forge a version
    expect(readSession(signSession("U", 3, Math.floor(Date.now() / 1000) - 181 * 86400))).toBeNull(); // expired
    expect(readSession("U.abc")).toBeNull(); // old format no longer accepted
    expect(readSession(signSession("a.b", 0))).toEqual({ userId: "a.b", version: 0 });
  });
  it("unreadable tokens mark the user disconnected instead of crashing", async () => {
    const u = (await getUser("U"))!;
    await saveUser({ ...u, tokens: "garbage.garbage.garbage" });
    await expect(getAccessToken("U")).rejects.toThrow(/reconnect/);
    expect((await getUser("U"))!.disconnected).toBe(true);
  });
});
