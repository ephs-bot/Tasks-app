import { cookies } from "next/headers";
import type { Config } from "./config";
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
  return unseal<{ refreshToken: string }>(value, config.sessionSecret, SESSION)?.refreshToken ?? null;
}

export async function saveRefreshToken(config: Config, refreshToken: string): Promise<void> {
  const value = seal({ refreshToken }, config.sessionSecret, SESSION);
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
