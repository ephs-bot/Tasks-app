import { cookies } from "next/headers";
import { normalizeEmail, type Config } from "./config";
import type { Undo } from "./changes";
import type { Pending } from "./oauth";
import { seal, unseal } from "./seal";

const SESSION = "getrdone_session";
const PENDING = "getrdone_signin";

const options = (config: Config) => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: config.appUrl.startsWith("https:"),
  path: "/",
});

export async function getRefreshToken(config: Config): Promise<string | null> {
  const value = (await cookies()).get(SESSION)?.value;
  const session = unseal<{ refreshToken: string; account?: string }>(value, config.sessionSecret, SESSION);
  // Checked on every request, so changing ALLOWED_EMAIL locks out old sign-ins at once.
  return session?.account === config.allowedEmail ? session.refreshToken : null;
}

export async function saveRefreshToken(config: Config, refreshToken: string, account: string): Promise<void> {
  const value = seal({ refreshToken, account: normalizeEmail(account) }, config.sessionSecret, SESSION);
  (await cookies()).set(SESSION, value, { ...options(config), maxAge: 60 * 60 * 24 * 180 });
}

export async function clearSession(): Promise<void> {
  (await cookies()).delete(SESSION);
}

export async function savePending(config: Config, pending: Pending): Promise<void> {
  const value = seal(pending, config.sessionSecret, PENDING);
  (await cookies()).set(PENDING, value, { ...options(config), maxAge: 600 });
}

/** Reads the half-finished sign-in and removes it, so that it works only once. */
export async function takePending(config: Config): Promise<Pending | null> {
  const jar = await cookies();
  const value = jar.get(PENDING)?.value;
  jar.delete(PENDING);
  return unseal<Pending>(value, config.sessionSecret, PENDING);
}

const NOTICE = "getrdone_notice";

/** What the last action did, shown on the next page load with a way to reverse it. */
export type Notice = { text: string; undo?: Undo };

export async function saveNotice(config: Config, notice: Notice): Promise<void> {
  const value = seal(notice, config.sessionSecret, NOTICE);
  (await cookies()).set(NOTICE, value, { ...options(config), maxAge: 600 });
}

export async function getNotice(config: Config): Promise<Notice | null> {
  return unseal<Notice>((await cookies()).get(NOTICE)?.value, config.sessionSecret, NOTICE);
}

export async function clearNotice(): Promise<void> {
  (await cookies()).delete(NOTICE);
}
