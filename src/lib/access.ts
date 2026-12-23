import { getConfig } from "./config";
import { getAccessToken } from "./oauth";
import { getRefreshToken } from "./session";

/** Another site must not be able to make the browser act here. */
export function fromOurPages(request: Request): boolean {
  return request.headers.get("origin") === getConfig().appUrl;
}

/** The Google access token of whoever is signed in, or null. Throws ReconnectError if Google ended the sign-in. */
export async function currentToken(): Promise<string | null> {
  const config = getConfig();
  const refreshToken = await getRefreshToken(config);
  return refreshToken ? getAccessToken(config, refreshToken) : null;
}

export const refuse = (status: 401 | 403) => Response.json({ problem: status === 401 ? "reconnect" : "origin" }, { status });
