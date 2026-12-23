import { afterEach, expect, test, vi } from "vitest";
import { configProblems, type Config } from "../src/lib/config";
import { GoogleApiError, readInbox, readTasks } from "../src/lib/google";
import { beginSignIn, finishSignIn, getAccessToken, ReconnectError, SCOPES } from "../src/lib/oauth";
import { seal, unseal } from "../src/lib/seal";

const config: Config = {
  clientId: "id",
  clientSecret: "secret",
  sessionSecret: "ab".repeat(32),
  appUrl: "http://localhost:3000",
};

type Call = { url: URL; method: string; body: URLSearchParams };

/** Replaces the network with a handler and records what was sent. */
function fakeGoogle(handler: (call: Call) => unknown) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", async (input: URL | string, init: RequestInit = {}) => {
    const call = {
      url: new URL(input),
      method: init.method ?? "GET",
      body: new URLSearchParams(init.body as URLSearchParams | undefined),
    };
    calls.push(call);
    const result = handler(call);
    return result instanceof Response ? result : Response.json(result);
  });
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

test("a sealed value opens only with the same key and purpose, unaltered", () => {
  const sealed = seal({ a: 1 }, config.sessionSecret, "session");
  expect(unseal(sealed, config.sessionSecret, "session")).toEqual({ a: 1 });
  expect(unseal(sealed, "cd".repeat(32), "session")).toBeNull();
  expect(unseal(sealed, config.sessionSecret, "other")).toBeNull();
  expect(unseal(`${sealed.slice(0, -4)}AAAA`, config.sessionSecret, "session")).toBeNull();
  expect(unseal("junk", config.sessionSecret, "session")).toBeNull();
});

test("missing and malformed settings are named", () => {
  expect(configProblems({ GOOGLE_CLIENT_ID: "x", SESSION_SECRET: "short", APP_URL: "http://localhost:3000" })).toEqual([
    "GOOGLE_CLIENT_SECRET",
    "SESSION_SECRET (must be 64 hex characters)",
  ]);
});

test("sign-in asks only for read-only access", () => {
  expect(SCOPES.every((scope) => scope.endsWith(".readonly"))).toBe(true);
  expect(new URL(beginSignIn(config).url).searchParams.get("scope")).toBe(SCOPES.join(" "));
});

test("sign-in with a permission unticked is refused and revoked", async () => {
  const calls = fakeGoogle(({ url }) =>
    url.pathname === "/token" ? { access_token: "a", refresh_token: "r", expires_in: 3600, scope: SCOPES[0] } : {},
  );
  expect(await finishSignIn(config, "code", "verifier")).toEqual({ problem: "scopes" });
  expect(calls.at(-1)!.url.pathname).toBe("/revoke");
});

test("an access token is reused until it expires", async () => {
  const calls = fakeGoogle(() => ({ access_token: "a", expires_in: 3600 }));
  await getAccessToken(config, "refresh-cached");
  await getAccessToken(config, "refresh-cached");
  expect(calls).toHaveLength(1);
});

test("a withdrawn sign-in asks the person to reconnect", async () => {
  fakeGoogle(() => Response.json({ error: "invalid_grant" }, { status: 400 }));
  await expect(getAccessToken(config, "refresh-withdrawn")).rejects.toBeInstanceOf(ReconnectError);
});

test("an inbox conversation takes its subject from the first message and the rest from the latest received", async () => {
  const message = (from: string, date: number, labelIds: string[]) => ({
    labelIds,
    snippet: "Tom &amp; Ana &lt;3",
    internalDate: String(date),
    payload: { headers: [{ name: "From", value: from }, { name: "Subject", value: `Plan ${date}` }] },
  });
  const calls = fakeGoogle(({ url }) => {
    if (url.pathname.endsWith("/profile")) return { emailAddress: "me+x@example.com" };
    if (url.pathname.endsWith("/labels/INBOX")) return { threadsTotal: 40, threadsUnread: 3 };
    if (url.pathname.endsWith("/threads")) return { threads: [{ id: "t1" }], nextPageToken: "p2" };
    return { messages: [message("a@x.com", 1, []), message("b@x.com", 2, ["UNREAD"]), message("me", 3, ["DRAFT"])] };
  });
  expect(await readInbox("token")).toEqual({
    account: "me+x@example.com",
    total: 40,
    unread: 3,
    nextPageToken: "p2",
    items: [
      {
        id: "t1",
        subject: "Plan 1",
        from: "b@x.com",
        receivedAt: "1970-01-01T00:00:00.002Z",
        snippet: "Tom & Ana <3",
        unread: true,
        url: "https://mail.google.com/mail/?authuser=me%2Bx%40example.com#all/t1",
      },
    ],
  });
  expect(calls.every((call) => call.method === "GET")).toBe(true);
});

test("tasks are read from every list and every page, in Google's order", async () => {
  const task = (id: string, position: string) => ({ id, title: id, position, updated: "2026-01-01T00:00:00Z" });
  const calls = fakeGoogle(({ url }) => {
    if (url.pathname.endsWith("/users/@me/lists")) return { items: [{ id: "l/1", title: "One" }, { id: "l2", title: "Two" }] };
    if (url.pathname.includes("l2")) return {};
    return url.searchParams.get("pageToken")
      ? { items: [{ ...task("first", "001"), due: "2026-12-24T00:00:00.000Z" }] }
      : { items: [task("second", "002")], nextPageToken: "next" };
  });
  const lists = await readTasks("token");
  expect(lists.map((list) => list.tasks.map((t) => t.id))).toEqual([["first", "second"], []]);
  expect(lists[0].tasks[0].due).toBe("2026-12-24");
  expect(calls.every((call) => call.method === "GET")).toBe(true);
});

test("a switched-off API is reported by name and reason", async () => {
  fakeGoogle(() => Response.json({ error: { details: [{ reason: "SERVICE_DISABLED" }] } }, { status: 403 }));
  const error = await readTasks("token").catch((e) => e);
  expect(error).toBeInstanceOf(GoogleApiError);
  expect(error).toMatchObject({ service: "Google Tasks", status: 403, reason: "SERVICE_DISABLED" });
});
