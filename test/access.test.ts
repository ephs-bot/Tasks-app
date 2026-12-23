import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { getConfig } from "../src/lib/config";
import { SCOPES } from "../src/lib/oauth";
import { getRefreshToken, savePending } from "../src/lib/session";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}));

const { GET } = await import("../src/app/auth/google/callback/route");
const { NextRequest } = await import("next/server");

beforeEach(() => {
  jar.clear();
  vi.stubEnv("GOOGLE_CLIENT_ID", "id");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "secret");
  vi.stubEnv("SESSION_SECRET", "ab".repeat(32));
  vi.stubEnv("APP_URL", "http://localhost:3000");
  vi.stubEnv("ALLOWED_EMAIL", "Owner@example.com ");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function signInAs(profile: Response) {
  const paths: string[] = [];
  vi.stubGlobal("fetch", async (input: URL | string) => {
    const { pathname } = new URL(input);
    paths.push(pathname);
    if (pathname === "/token") {
      return Response.json({ access_token: "a", refresh_token: "r", expires_in: 3600, scope: SCOPES.join(" ") });
    }
    return pathname.endsWith("/profile") ? profile : Response.json({});
  });
  await savePending(getConfig(), { state: "s", verifier: "v" });
  const response = await GET(new NextRequest("http://localhost:3000/auth/google/callback?state=s&code=c"));
  return { location: response.headers.get("location"), paths };
}

test("the owner can sign in, whatever the letter case", async () => {
  const { location } = await signInAs(Response.json({ emailAddress: "owner@Example.com" }));
  expect(location).toBe("http://localhost:3000/");
  expect(await getRefreshToken(getConfig())).toBe("r");
});

test("anyone else is turned away, and the access they gave is withdrawn", async () => {
  const { location, paths } = await signInAs(Response.json({ emailAddress: "stranger@example.com" }));
  expect(location).toBe("http://localhost:3000/?problem=account");
  expect(paths.at(-1)).toBe("/revoke");
  expect(await getRefreshToken(getConfig())).toBeNull();
});

test("changing the allowed account ends the old sign-in", async () => {
  await signInAs(Response.json({ emailAddress: "owner@example.com" }));
  vi.stubEnv("ALLOWED_EMAIL", "other@example.com");
  expect(await getRefreshToken(getConfig())).toBeNull();
});

test("if Gmail can't say who signed in, nobody is let in", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { location } = await signInAs(Response.json({}, { status: 403 }));
  expect(location).toBe("http://localhost:3000/?problem=api");
  expect(await getRefreshToken(getConfig())).toBeNull();
});
