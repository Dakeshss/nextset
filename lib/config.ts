import { createHash } from "node:crypto";

function req(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`Missing environment variable ${name}. See README "Deploy".`);
  return v;
}

export const config = {
  get clientId() {
    return req("HEVY_CLIENT_ID");
  },
  get clientSecret() {
    return req("HEVY_CLIENT_SECRET");
  },
  /**
   * Key for session cookies and token encryption. If SESSION_SECRET isn't set,
   * it is derived from the Hevy client secret (rotating that secret then signs
   * everyone out and they reconnect once).
   */
  get sessionSecret() {
    return process.env.SESSION_SECRET || createHash("sha256").update(`nextset-session:${req("HEVY_CLIENT_SECRET")}`).digest("hex");
  },
  /** Public base URL. Netlify sets URL automatically; APP_URL overrides it. */
  get appUrl() {
    return (process.env.APP_URL || process.env.URL || "http://localhost:3000").replace(/\/$/, "");
  },
  // Overridable only for local testing against a mock server.
  get hevyAuthorize() {
    return process.env.HEVY_AUTHORIZE_URL || "https://hevy.com/oauth/authorize";
  },
  get hevyToken() {
    return process.env.HEVY_TOKEN_URL || "https://hevy.com/api/token";
  },
  get hevyApi() {
    return process.env.HEVY_API_URL || "https://api.hevyapp.com";
  },
};
