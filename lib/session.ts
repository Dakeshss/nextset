import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { config } from "./config";
import { hmacHex, safeEqual } from "./crypto";
import { getUser } from "./store";

const COOKIE = "ns_session";
const MAX_AGE = 60 * 60 * 24 * 180; // 180 days

export function signSession(userId: string): string {
  return `${userId}.${hmacHex(config.sessionSecret, `session:${userId}`)}`;
}

export function readSession(value: string | undefined): string | null {
  if (!value) return null;
  const i = value.lastIndexOf(".");
  if (i < 1) return null;
  const userId = value.slice(0, i);
  return safeEqual(value.slice(i + 1), hmacHex(config.sessionSecret, `session:${userId}`)) ? userId : null;
}

export const sessionCookie = (userId: string) => ({
  name: COOKIE,
  value: signSession(userId),
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: MAX_AGE,
});

export async function currentUserId(): Promise<string | null> {
  return readSession((await cookies()).get(COOKIE)?.value);
}

/** The signed-in user, or a redirect to the landing page. */
export async function requireUser() {
  const id = await currentUserId();
  const user = id ? await getUser(id) : null;
  if (!user) redirect("/?signin=1");
  return user;
}

export async function clearSession() {
  (await cookies()).delete(COOKIE);
}
