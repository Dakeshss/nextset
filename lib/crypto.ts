import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { config } from "./config";

const key = () => createHash("sha256").update(`${config.sessionSecret}:tokens`).digest();

/** AES-256-GCM. Output: iv.tag.ciphertext, base64url. */
export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString("base64url")).join(".");
}

export function decrypt(box: string): string {
  const [iv, tag, enc] = box.split(".").map((p) => Buffer.from(p, "base64url"));
  const d = createDecipheriv("aes-256-gcm", key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
}

export function hmacHex(secret: string, data: string): string {
  return createHmac("sha256", secret).update(data).digest("hex");
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Hevy-Signature: sha256=<hex HMAC-SHA256 of the raw body keyed with the client secret>. */
export function verifyHevySignature(rawBody: string, header: string | null, secret: string): boolean {
  if (!header) return false;
  return safeEqual(header.trim(), `sha256=${hmacHex(secret, rawBody)}`);
}

export function randomId(bytes = 16): string {
  return randomBytes(bytes).toString("base64url");
}
