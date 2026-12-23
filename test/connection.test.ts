import { afterEach, expect, test, vi } from "vitest";
import { archiveThread, draftReply, moveThread, trashThread, undo } from "../src/lib/changes";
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

type Call = { url: URL; method: string; body: string };

/** Replaces the network with a handler and records what was sent. */
function fakeGoogle(handler: (call: Call) => unknown) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", async (input: URL | string, init: RequestInit = {}) => {
    const call = {
      url: new URL(input),
      method: init.method ?? "GET",
      body: String(init.body ?? ""),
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

test("sign-in asks for exactly the agreed permissions", () => {
  expect(new URL(beginSignIn(config).url).searchParams.get("scope")).toBe(
    "https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/tasks",
  );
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

const sent = (calls: Call[]) =>
  calls
    .filter((call) => call.method !== "GET")
    .map((call) => [call.method, call.url.pathname.replace("/gmail/v1/users/me", ""), call.body && JSON.parse(call.body)]);

test("archiving only removes the inbox label, and undo puts it back", async () => {
  const calls = fakeGoogle(() => ({}));
  await undo("token", await archiveThread("token", "t1"));
  expect(sent(calls)).toEqual([
    ["POST", "/threads/t1/modify", { addLabelIds: [], removeLabelIds: ["INBOX"] }],
    ["POST", "/threads/t1/modify", { addLabelIds: ["INBOX"], removeLabelIds: [] }],
  ]);
});

test("undoing a move keeps a label the email already had", async () => {
  for (const [before, removed] of [[["INBOX"], ["L1"]], [["INBOX", "L1"], []]]) {
    const calls = fakeGoogle(({ method }) => (method === "GET" ? { messages: [{ labelIds: before }] } : {}));
    await undo("token", await moveThread("token", "t1", "L1"));
    expect(sent(calls).at(-1)![2]).toEqual({ addLabelIds: ["INBOX"], removeLabelIds: removed });
  }
});

test("deleting an email uses Trash, and undo returns it to the inbox", async () => {
  const calls = fakeGoogle(() => ({}));
  await undo("token", await trashThread("token", "t1"));
  expect(sent(calls).map(([, path]) => path)).toEqual(["/threads/t1/trash", "/threads/t1/untrash", "/threads/t1/modify"]);
});

async function draftFrom(headers: Record<string, string>) {
  const calls = fakeGoogle(({ url, method }) => {
    if (method === "POST") return { id: "d1" };
    if (url.pathname.endsWith("/profile")) return { emailAddress: "me@example.com" };
    return { messages: [{ payload: { headers: Object.entries(headers).map(([name, value]) => ({ name, value })) } }] };
  });
  await draftReply("token", "t1", "Olá\nAna");
  const [[method, path, { message }]] = sent(calls);
  expect([method, path, message.threadId]).toEqual(["POST", "/drafts", "t1"]);
  const [head, body] = Buffer.from(message.raw, "base64url").toString().split("\r\n\r\n");
  return { head: head.replace(/\r\n /g, " "), body: Buffer.from(body, "base64").toString() };
}

test("a reply is saved as a draft in the same conversation, to the right person", async () => {
  const { head, body } = await draftFrom({
    From: '"Silva, Ana" <ana@x.com>',
    Subject: "Lunch",
    "Message-ID": "<2@x>",
    References: "<1@x>",
  });
  expect(head).toContain("To: ana@x.com\r\nSubject: Re: Lunch\r\nIn-Reply-To: <2@x>\r\nReferences: <1@x> <2@x>");
  expect(body).toBe("Olá\r\nAna");
});

test("a follow-up to your own message goes to its recipients", async () => {
  const { head } = await draftFrom({ From: "Me <me@example.com>", To: "Bo <bo@x.com>, cy@x.com", Subject: "Re: Café" });
  expect(head).toContain("To: bo@x.com, cy@x.com");
  expect(head).toContain(`Subject: =?UTF-8?B?${Buffer.from("Re: Café").toString("base64")}?=`);
});

test("a subject cannot smuggle in another header", async () => {
  const { head } = await draftFrom({ From: "a@x.com", Subject: "Hi\r\nBcc: thief@x.com" });
  expect(head).not.toMatch(/^Bcc:/m);
});
