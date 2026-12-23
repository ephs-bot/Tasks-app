import { afterEach, expect, test, vi } from "vitest";
import { archiveThread, draftReply, moveTask, moveThread, trashThread, undo, updateTask } from "../src/lib/changes";
import { configProblems, type Config } from "../src/lib/config";
import { GoogleApiError, readInbox, readTasks, readThread } from "../src/lib/google";
import { beginSignIn, finishSignIn, getAccessToken, ReconnectError, SCOPES } from "../src/lib/oauth";
import { seal, unseal } from "../src/lib/seal";

const config: Config = {
  clientId: "id",
  clientSecret: "secret",
  sessionSecret: "ab".repeat(32),
  appUrl: "http://localhost:3000",
  allowedEmail: "me@example.com",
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
    "ALLOWED_EMAIL",
    "SESSION_SECRET (must be 64 hex characters)",
  ]);
});

test("sign-in asks for exactly the agreed permissions", () => {
  expect(new URL(beginSignIn(config).url).searchParams.get("scope")).toBe(
    "https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/tasks https://www.googleapis.com/auth/drive.appdata",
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

test("the whole inbox is read once, and after that only what is new", async () => {
  let messages = [{ id: "m3", threadId: "t2" }, { id: "m2", threadId: "t1" }, { id: "m1", threadId: "t1" }];
  let slow = false;
  const calls = fakeGoogle(({ url }) => {
    if (url.pathname.endsWith("/profile")) return { emailAddress: "me+x@example.com" };
    if (url.pathname.endsWith("/labels/INBOX")) return { threadsTotal: 2 };
    if (url.pathname.endsWith("/messages")) return url.searchParams.get("pageToken") ? { messages: messages.slice(2) } : { messages: messages.slice(0, 2), nextPageToken: "p2" };
    if (slow) return Response.json({ error: { errors: [{ reason: "userRateLimitExceeded" }] } }, { status: 403 });
    const id = url.pathname.split("/").at(-1)!;
    return { labelIds: ["INBOX", "UNREAD"], snippet: "Tom &amp; Ana &lt;3", internalDate: id.slice(1), payload: { headers: [{ name: "From", value: `${id}@x.com` }, { name: "Subject", value: `Plan ${id}` }] } };
  });
  const read = () => calls.splice(0).filter((call) => /messages\/m/.test(call.url.pathname)).map((call) => call.url.pathname.split("/").at(-1));
  const first = await readInbox("token");
  expect(read().sort()).toEqual(["m2", "m3"]);
  expect(first).toMatchObject({ account: "me+x@example.com", total: 2 });
  expect(first.items.map((i) => i.id)).toEqual(["t2", "t1"]);
  expect(first.items[1]).toEqual({
    id: "t1",
    messageId: "m2",
    subject: "Plan m2",
    from: "m2@x.com",
    receivedAt: "1970-01-01T00:00:00.002Z",
    snippet: "Tom & Ana <3",
    unread: true,
    inInbox: true,
    url: "https://mail.google.com/mail/?authuser=me%2Bx%40example.com#all/t1",
  });

  // One conversation has a new message, one has left the inbox, and Gmail asks to slow down before it is read.
  messages = [{ id: "m4", threadId: "t3" }, { id: "m2", threadId: "t1" }];
  slow = true;
  const second = await readInbox("token", first.items);
  expect(second.items.map((i) => i.id)).toEqual(["t1"]);
  slow = false;
  read();
  expect((await readInbox("token", second.items)).items.map((i) => i.id)).toEqual(["t3", "t1"]);
  expect(read()).toEqual(["m4"]);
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

test("undoing an edit restores only what was edited, including an empty date", async () => {
  const calls = fakeGoogle(({ method }) => (method === "GET" ? { title: "Old", notes: "Keep" } : {}));
  await undo("token", await updateTask("token", "l", "k", { title: "New", due: "2026-12-28" }));
  expect(sent(calls).map(([, , body]) => body)).toEqual([
    { title: "New", due: "2026-12-28T00:00:00.000Z" },
    { title: "Old", due: null },
  ]);
});

test("moving a task to another list can be undone, even if Google gives it a new id", async () => {
  const calls = fakeGoogle(({ method }) => (method === "GET" ? { parent: "p" } : { id: "k2" }));
  await undo("token", await moveTask("token", "l1", "k", "l2"));
  expect(calls.filter((c) => c.method === "POST").map((c) => c.url.pathname + c.url.search)).toEqual([
    "/tasks/v1/lists/l1/tasks/k/move?destinationTasklist=l2",
    "/tasks/v1/lists/l2/tasks/k2/move?destinationTasklist=l1&parent=p",
  ]);
});

test("a conversation is read as plain text, from HTML only when there is nothing else", async () => {
  const data = (text: string) => ({ data: Buffer.from(text).toString("base64url") });
  const html = '<head><title>x</title></head><style>p{}</style><p>Ol&#225; &amp; hi</p><a class="b" href="https://x.com/a">Read</a>';
  const base = { internalDate: "0", labelIds: [] as string[] };
  fakeGoogle(() => ({
    messages: [
      {
        ...base,
        id: "m1",
        payload: {
          mimeType: "multipart/mixed",
          headers: [{ name: "From", value: "a@x.com" }],
          parts: [
            {
              mimeType: "multipart/alternative",
              parts: [{ mimeType: "text/plain", body: data("Plain") }, { mimeType: "text/html", body: data(html) }],
            },
            { mimeType: "text/plain", filename: "notes.txt", body: data("not the message") },
          ],
        },
      },
      { ...base, id: "m2", payload: { mimeType: "text/html", body: data(html) } },
      { ...base, id: "m3", labelIds: ["DRAFT"] },
    ],
  }));
  const messages = await readThread("token", "t1");
  expect(messages.map(({ id, text, attachments }) => ({ id, text, attachments }))).toEqual([
    { id: "m1", text: "Plain", attachments: ["notes.txt"] },
    { id: "m2", text: "Olá & hi\nRead (https://x.com/a)", attachments: [] },
  ]);
});
