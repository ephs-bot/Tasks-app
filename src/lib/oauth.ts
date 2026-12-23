import { createHash, randomBytes } from "node:crypto";
import type { Config } from "./config";

/**
 * gmail.modify reads, archives, moves, trashes and drafts, but cannot delete mail for good.
 * It would also allow sending, which Google does not split out. This app has no code that sends.
 * drive.appdata reaches only this app's own hidden folder, where it keeps what it learns.
 */
export const SCOPES = [
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/tasks",
  "https://www.googleapis.com/auth/drive.appdata",
];

const TOKEN_URL = "https://oauth2.googleapis.com/token";

/** The saved sign-in no longer works, so the person has to connect again. */
export class ReconnectError extends Error {}

export type Pending = { state: string; verifier: string };

export function redirectUri(config: Config): string {
  return `${config.appUrl}/auth/google/callback`;
}

export function beginSignIn(config: Config): { url: string; pending: Pending } {
  const pending = {
    state: randomBytes(32).toString("base64url"),
    verifier: randomBytes(32).toString("base64url"),
  };
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: redirectUri(config),
    response_type: "code",
    scope: SCOPES.join(" "),
    state: pending.state,
    code_challenge: createHash("sha256").update(pending.verifier).digest("base64url"),
    code_challenge_method: "S256",
    // Google only returns a refresh token for offline access, and only reliably with consent.
    access_type: "offline",
    prompt: "consent",
  }).toString();
  return { url: url.toString(), pending };
}

type TokenResponse = { access_token: string; expires_in: number; refresh_token?: string; scope?: string };

async function requestToken(config: Config, params: Record<string, string>): Promise<TokenResponse> {
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, ...params }),
    cache: "no-store",
  });
  if (!response.ok) {
    const { error } = (await response.json().catch(() => ({}))) as { error?: string };
    if (error === "invalid_grant") throw new ReconnectError("Google no longer accepts this sign-in");
    throw new Error(`Google token request failed: ${response.status} ${error ?? ""}`.trim());
  }
  return (await response.json()) as TokenResponse;
}

export async function finishSignIn(
  config: Config,
  code: string,
  verifier: string,
): Promise<{ refreshToken: string; accessToken: string } | { problem: "scopes" }> {
  const token = await requestToken(config, {
    grant_type: "authorization_code",
    code,
    code_verifier: verifier,
    redirect_uri: redirectUri(config),
  });
  // Google lets people untick individual permissions.
  const granted = new Set((token.scope ?? "").split(" "));
  if (!SCOPES.every((scope) => granted.has(scope))) {
    await revoke(token.refresh_token ?? token.access_token);
    return { problem: "scopes" };
  }
  if (!token.refresh_token) throw new Error("Google did not return a refresh token");
  return { refreshToken: token.refresh_token, accessToken: token.access_token };
}

const accessTokens = new Map<string, { token: string; expiresAt: number }>();
const cacheKey = (refreshToken: string) => createHash("sha256").update(refreshToken).digest("hex");

/** Access tokens last about an hour, so they are kept in memory and never written to a cookie. */
export async function getAccessToken(config: Config, refreshToken: string): Promise<string> {
  const key = cacheKey(refreshToken);
  const cached = accessTokens.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.token;
  const token = await requestToken(config, { grant_type: "refresh_token", refresh_token: refreshToken });
  accessTokens.set(key, { token: token.access_token, expiresAt: Date.now() + (token.expires_in - 60) * 1000 });
  return token.access_token;
}

/** Withdraws the app's access at Google. Returns whether Google confirmed it. */
export async function revoke(token: string): Promise<boolean> {
  accessTokens.delete(cacheKey(token));
  try {
    const response = await fetch("https://oauth2.googleapis.com/revoke", {
      method: "POST",
      body: new URLSearchParams({ token }),
      cache: "no-store",
    });
    return response.ok;
  } catch {
    return false;
  }
}
