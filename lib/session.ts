import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { config } from "./config";
import { hmacHex, safeEqual } from "./crypto";
import { getUser } from "./store";

const COOKIE = "ns_session";
const MAX_AGE = 60 * 60 * 24 * 180; // 180 days

/**
 * Cookie value: userId.version.issuedAt.signature. The version lives on the
 * user record, so bumping it (sign out everywhere, delete data) cancels every
 * existing session; issuedAt makes a copied cookie stop working after 180 days.
 */
export function signSession(userId: string, version = 0, issuedAt = Math.floor(Date.now() / 1000)): string {
  const body = `${userId}.${version}.${issuedAt}`;
  return `${body}.${hmacHex(config.sessionSecret, `session:v2:${body}`)}`;
}

export function readSession(value: string | undefined): { userId: string; version: number } | null {
  if (!value) return null;
  const parts = value.split(".");
  if (parts.length < 4) return null;
  const sig = parts.pop()!;
  const issuedAt = Number(parts.pop());
  const version = Number(parts.pop());
  const userId = parts.join(".");
  if (!userId || !Number.isInteger(version) || !Number.isInteger(issuedAt)) return null;
  if (!safeEqual(sig, hmacHex(config.sessionSecret, `session:v2:${userId}.${version}.${issuedAt}`))) return null;
  if (Date.now() / 1000 - issuedAt > MAX_AGE) return null;
  return { userId, version };
}

export const sessionCookie = (userId: string, version = 0) => ({
  name: COOKIE,
  value: signSession(userId, version),
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: MAX_AGE,
});

export async function currentUserId(): Promise<string | null> {
  return readSession((await cookies()).get(COOKIE)?.value)?.userId ?? null;
}

/** The signed-in user, or a redirect to the landing page. */
export async function requireUser() {
  const s = readSession((await cookies()).get(COOKIE)?.value);
  const user = s ? await getUser(s.userId) : null;
  if (!user || (user.sessionVersion ?? 0) !== s!.version) redirect("/?signin=1");
  return user;
}

export async function clearSession() {
  (await cookies()).delete(COOKIE);
}
