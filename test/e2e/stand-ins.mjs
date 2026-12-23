// Loaded into the app's server during end-to-end tests. Answers for Google and Claude, so that no real account,
// key or money is involved. Every signed-in "person" gets their own copy of the sample data, named by their token.
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const DIR = process.env.STAND_IN_DIR;
const realFetch = globalThis.fetch;
const people = new Map();
const ago = (days) => new Date(Date.now() - days * 86_400_000);
const mail = (id, from, subject, text, days, unread = false) => ({ id, from, subject, text, date: ago(days), labels: ["INBOX", ...(unread ? ["UNREAD"] : [])] });
const task = (id, title, days, more = {}) => ({ id, title, updated: ago(days).toISOString(), status: "needsAction", position: id, webViewLink: `https://tasks.google.com/task/${id}`, ...more });

function person(name) {
  if (!people.has(name)) {
    people.set(name, {
      threads: [
        mail("m-paint", "Priya Raman <priya@example.com>", "Hallway paint: Harbor Grey or Fog?", "The painter can start on January 5 if I order by the 28th. Harbor Grey or Fog for the hallway?", 9, true),
        mail("m-school", "Elm School <office@example.com>", "School form for January", "Please return the form by January 8.", 2),
        { ...mail("m-plumber", "Sam Lee <sam@example.com>", "Boiler visit", "Hello,\n\nThe boiler is fine. The next service is due in March 2027.\n\nSam", 200), labels: [] },
        ...[1, 2, 3, 4].map((n) => mail(`m-news${n}`, `Weekly Digest ${n} <news${n}@example.com>`, `Newsletter ${n}`, "This week's stories.", n)),
      ],
      labels: [{ id: "INBOX", name: "INBOX", type: "system" }, { id: "L1", name: "House", type: "user" }],
      lists: {
        personal: { title: "Personal", tasks: [
          task("k-passport", "Renew passport", 82, { notes: "Photos done. Form half filled in, blue folder." }),
          task("k-shelf", "Move the hallway shelf before painting", 30),
          task("k-read", "The case for a shorter list https://example.org/shorter-list", 126),
        ] },
        todo: { title: "To do", tasks: [
          task("k-deck", "Comment on the Q1 roadmap deck", 2, { notes: "https://contoso.sharepoint.com/deck" }),
          task("k-doc", "Review the shared budget", 3, { assignmentInfo: { surfaceType: "DOCUMENT" } }),
        ] },
      },
      address: name.startsWith("stranger") ? "stranger@example.com" : "e@example.com",
      drafts: [],
      memory: null,
      claudeRequests: 0,
      failNext: null,
    });
    save(name);
  }
  return people.get(name);
}
function save(name) {
  mkdirSync(DIR, { recursive: true });
  // Swapped in whole, so that a test never reads half a file.
  const file = join(DIR, `${name}.json`);
  writeFileSync(`${file}.new`, JSON.stringify(people.get(name)));
  renameSync(`${file}.new`, file);
}
const json = (body, status = 200) => Response.json(body, { status });

function gmail(me, path, method, params, body) {
  if (path === "profile") return json({ emailAddress: me.address });
  if (path === "labels") return json({ labels: me.labels });
  const inbox = me.threads.filter((t) => t.labels.includes("INBOX"));
  if (path === "labels/INBOX") return json({ threadsTotal: inbox.length, threadsUnread: 1 });
  if (path === "messages") return json({ messages: inbox.map(({ id }) => ({ id: `${id}-1`, threadId: id })) });
  if (path.startsWith("messages/")) {
    const thread = me.threads.find((t) => path === `messages/${t.id}-1`);
    if (!thread) return json({ error: {} }, 404);
    return json({ id: `${thread.id}-1`, threadId: thread.id, labelIds: thread.labels, snippet: thread.text, internalDate: String(new Date(thread.date).getTime()), payload: { headers: [{ name: "Subject", value: thread.subject }, { name: "From", value: thread.from }] } });
  }
  if (path === "threads") {
    const words = params.get("q")?.toLowerCase().split(/\s+/);
    const found = words ? me.threads.filter((t) => words.every((w) => `${t.subject} ${t.from} ${t.text}`.toLowerCase().includes(w))) : inbox;
    return json({ threads: found.map(({ id }) => ({ id })) });
  }
  if (path === "drafts") {
    me.drafts.push(Buffer.from(body.message.raw, "base64url").toString());
    return json({ id: "d1" });
  }
  const [, id, action] = path.match(/^threads\/([^/]+)(?:\/(\w+))?$/) ?? [];
  const thread = me.threads.find((t) => t.id === id);
  if (!thread) return json({ error: {} }, 404);
  if (action === "modify") thread.labels = [...thread.labels.filter((l) => !body.removeLabelIds.includes(l)), ...body.addLabelIds];
  if (action === "trash") thread.labels = ["TRASH"];
  if (action === "untrash") thread.labels = [];
  return json({
    id,
    messages: [{
      id: `${id}-1`, labelIds: thread.labels, snippet: thread.text, internalDate: String(thread.date.getTime()),
      payload: {
        mimeType: "text/plain", body: { data: Buffer.from(thread.text).toString("base64url") },
        headers: [["Subject", thread.subject], ["From", thread.from], ["To", "e@example.com"], ["Message-ID", `<${id}@example.com>`]].map(([name, value]) => ({ name, value })),
      },
    }],
  });
}

function tasks(me, path, method, params, body) {
  if (path === "users/@me/lists") return json({ items: Object.entries(me.lists).map(([id, { title }]) => ({ id, title })) });
  const [, listId, id] = path.match(/^lists\/([^/]+)\/tasks(?:\/([^/]+))?/) ?? [];
  const list = me.lists[listId];
  if (!id) {
    if (method === "GET") return json({ items: list.tasks.filter((t) => t.status === "needsAction" && !t.deleted) });
    const added = { ...task(`k-new${list.tasks.length}`, body.title, 0), notes: body.notes, due: body.due };
    list.tasks.push(added);
    return json(added);
  }
  const found = list.tasks.find((t) => t.id === id);
  if (!found) return json({ error: {} }, 404);
  if (method === "PATCH") Object.assign(found, body);
  if (method === "DELETE") return (found.deleted = true), new Response(null, { status: 204 });
  return json(found);
}

function drive(me, url, method, raw) {
  if (method === "GET") return url.searchParams.get("alt") ? json(JSON.parse(me.memory)) : json({ files: me.memory ? [{ id: "f1" }] : [] });
  // A new file arrives as two parts, the second being the content.
  me.memory = method === "PATCH" ? raw : raw.split("\r\n\r\n")[2].split("\r\n--")[0];
  return json({ id: "f1" });
}

const textOfResults = (results) => results.map((r) => (typeof r.content === "string" ? r.content : JSON.stringify(r.content))).join("\n");
const textOf = (message) => (typeof message.content === "string" ? message.content : message.content.map((b) => b.text ?? "").join("\n"));

/** A scripted Claude. It follows the same rules as the real one about what a request must look like. */
function claude(request) {
  const { messages } = request;
  if (request.model !== "claude-opus-5-6") return { error: "conversations must use Opus 5.6" };
  for (const [i, message] of messages.entries()) {
    if (message.role !== "assistant") continue;
    const calls = message.content.filter((b) => b.type === "tool_use").map((b) => b.id);
    const answers = (messages[i + 1]?.content ?? []).filter((b) => b.type === "tool_result").map((b) => b.tool_use_id);
    if (calls.join() !== answers.join()) return { error: "tool_use without a matching tool_result" };
  }
  const all = messages.map(textOf).join("\n");
  const refOf = (title) => all.split("\n").findLast((l) => l.includes(title) && /^[et]\d+ \| /.test(l))?.split(" | ")[0];
  const last = messages.at(-1);
  const results = last.content.filter((b) => b.type === "tool_result");
  const said = [...messages].reverse().map(textOf).find((t) => t.includes("<person>"))?.match(/<person>([\s\S]*)<\/person>/)?.[1] ?? "";
  const midTurn = !textOf(last).includes("<person>");
  const has = (...words) => words.some((w) => said.toLowerCase().includes(w));
  const reply = (input) => ({ calls: [["reply", input]] });
  const paint = refOf("Hallway paint"), passport = refOf("Renew passport"), read = refOf("shorter list"), deck = refOf("Q1 roadmap"), doc = refOf("shared budget");
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

  if (has("i did “move the hallway shelf")) {
    return reply({ say: "Well done.", sources: [refOf("hallway shelf")], options: [{ label: "Complete it", actions: [{ do: "complete", ref: refOf("hallway shelf") }] }] });
  }
  if (has("the long version")) {
    return reply({
      say: "The hallway has been waiting on a few small choices, and they lean on each other more than it seems. ".repeat(6), sources: [paint, refOf("hallway shelf")], ask: "Which of these comes first?",
      options: ["Choose the colour", "Move the shelf", "Bring both back Monday", "Wait for the painter"].map((label) => ({ label, actions: label.startsWith("Bring") ? [{ do: "later", ref: paint, until: tomorrow, why: "Waiting" }] : [] })),
    });
  }
  if (has("yes, archive")) {
    if (!midTurn) return { calls: [["take_option", { number: 1 }]] };
    return reply({ say: "All four are out of the way.", options: [{ label: "Stop here" }] });
  }
  if (has("fog") && !has("let's talk")) {
    return reply({ say: "Good choice for a dark hallway. Priya only needs the one word.", sources: [paint], options: [{ label: "Draft it for me" }, { label: "I'll write it myself" }] });
  }
  if (has("draft it")) {
    return reply({
      say: "Here is a reply in your words.", sources: [paint], draft: { ref: paint, text: "Hi Priya,\n\nLet's go with Fog.\n\nThank you!" },
      options: [
        { label: "Save it and archive", actions: [{ do: "save_draft", ref: paint }, { do: "archive", ref: paint }] },
        { label: "Save it, keep the email", actions: [{ do: "save_draft", ref: paint }] },
      ],
      place: "You stopped after answering Priya about the hallway.",
    });
  }
  if (has("save it")) {
    return reply({
      say: `Next, [your passport](${passport}). You haven't touched this in almost twelve weeks.`, sources: [passport], ask: "Shall we make it smaller?",
      options: [
        { label: "Break it down", actions: [{ do: "add_task", title: "Post the passport form", due: tomorrow, list: "Personal" }, { do: "rename", ref: passport, title: "Finish the passport form" }] },
        { label: "It's done", actions: [{ do: "complete", ref: passport }] },
        { label: "Let it go", actions: [{ do: "delete", ref: passport }] },
      ],
      place: "You stopped at the passport form.",
    });
  }
  if (has("evenings are for")) {
    if (!midTurn) return { calls: [["remember", { text: "Evenings are for personal things.", because: "You told me today" }]] };
    return reply({ say: "I'll keep work out of your evenings.", options: [{ label: "Go on" }] });
  }
  if (has("boiler")) {
    if (!midTurn) return { calls: [["search_mail", { query: "boiler" }]] };
    const boiler = messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).map((b) => String(b.content ?? "").match(/(e\d+) \| Boiler visit/)?.[1]).find(Boolean);
    if (textOfResults(results).includes("Boiler visit |")) return { calls: [["open_item", { ref: boiler }]] };
    // The first answer misquotes the email, which the app must refuse.
    const quote = results[0].is_error ? "The next service is due in March 2027." : "The next service is due in May.";
    return reply({ say: `In March 2027, going by [Sam's email](${boiler}).`, quotes: [{ ref: boiler, text: quote }], options: [{ label: "Add a task", actions: [{ do: "add_task", title: "Book the boiler service", due: "2027-03-01" }] }] });
  }
  if (has("hallway together")) {
    const all6 = [paint, refOf("School form"), ...[1, 2, 3, 4].map((n) => refOf(`Newsletter ${n}`))];
    // The first try takes too many at once, which the app must refuse.
    if (!midTurn) return reply({ say: "All six.", options: [{ label: "Archive all six", actions: all6.map((ref) => ({ do: "archive", ref })) }] });
    return reply({ say: results[0].is_error ? `Two things belong to the hallway: [the paint](${paint}) and [the shelf](${refOf("hallway shelf")}).` : "The app let too many through.", sources: [paint, refOf("hallway shelf")], ask: "Shall we settle the colour first?", options: [{ label: "Start with the colour" }, { label: "Not today" }] });
  }
  if (has("newsletters")) {
    const news = [1, 2, 3, 4].map((n) => refOf(`Newsletter ${n}`));
    return reply({ say: "Four newsletters came in this week.", sources: news, ask: "Archive them all?", options: [{ label: "Archive them", actions: news.map((ref) => ({ do: "archive", ref })) }, { label: "Keep them" }] });
  }
  if (has("budget")) {
    // The first try offers something the app must refuse.
    if (!midTurn) return reply({ say: "About the budget.", sources: [doc], options: [{ label: "Delete it", actions: [{ do: "delete", ref: doc }] }] });
    return reply({ say: results[0].is_error ? "This one was assigned to you in a document, so I can only complete it." : "The app let a bad option through.", sources: [doc], options: [{ label: "Complete it", actions: [{ do: "complete", ref: doc }] }] });
  }
  if (has("shorter list")) return reply({ say: "This speaks to what you said about taking on less.", sources: [read], options: [{ label: "Keep the idea, archive it", actions: [{ do: "keep_idea", text: "A short list has already decided.", from: "The case for a shorter list" }, { do: "complete", ref: read }] }] });
  if (has("away from work", "roadmap")) return reply({ say: `[That one](${deck}) lives at work.`, sources: [deck], options: [{ label: "Leave it for Monday", actions: [{ do: "set_due", ref: deck, due: tomorrow }] }] });
  if (has("post the passport form")) return reply({ say: refOf("Post the passport form") ? "The first small step." : "I can't see it.", options: [] });
  if (has("what did i undo")) return reply({ say: textOf(last).includes("The person undid") ? "You undid that, and I know." : "I didn't hear about it.", options: [] });
  if (!midTurn && messages.length === 1) return { calls: [["open_item", { ref: paint }]] };
  if (midTurn && results.some((r) => JSON.stringify(r.content).includes("The painter can start"))) {
    return reply({
      say: `Something that slipped. Priya is holding [your paint order](${paint}) until you choose.`, sources: [paint], ask: "Which way are you leaning?",
      options: [{ label: "Fog" }, { label: "Harbor Grey" }, { label: "Ask me tomorrow", actions: [{ do: "later", ref: paint, until: tomorrow, why: "You wanted to sleep on the colour" }] }, { label: "Let it go", actions: [{ do: "archive", ref: paint }] }],
      place: "You stopped at the hallway paint.",
    });
  }
  return reply({ say: "Good place to stop.", options: [{ label: "Go on" }] });
}

function stream({ calls }) {
  const id = Math.random().toString(36).slice(2);
  const events = [{ type: "message_start", message: { id: `msg_${id}`, type: "message", role: "assistant", model: "stand-in", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 1 } } }];
  const block = (index, content_block, deltas) => events.push({ type: "content_block_start", index, content_block }, ...deltas.map((delta) => ({ type: "content_block_delta", index, delta })), { type: "content_block_stop", index });
  block(0, { type: "thinking", thinking: "", signature: "" }, [{ type: "signature_delta", signature: `sig-${id}` }]);
  calls.forEach(([name, input], i) => {
    block(i + 1, { type: "tool_use", id: `toolu_${id}${i}`, name, input: {} }, (JSON.stringify(input).match(/[\s\S]{1,40}/g) ?? []).map((partial_json) => ({ type: "input_json_delta", partial_json })));
  });
  events.push({ type: "message_delta", delta: { stop_reason: "tool_use", stop_sequence: null }, usage: { output_tokens: 3000 } }, { type: "message_stop" });
  return new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""), { headers: { "Content-Type": "text/event-stream" } });
}

const histories = new Map();

globalThis.fetch = async (input, init = {}) => {
  const url = new URL(input instanceof Request ? input.url : input);
  const method = (init.method ?? "GET").toUpperCase();
  const raw = init.body === undefined || init.body === null ? "" : init.body instanceof URLSearchParams ? init.body.toString() : String(init.body);
  if (url.hostname === "oauth2.googleapis.com") {
    const form = new URLSearchParams(raw);
    if (url.pathname === "/revoke") return json({});
    const name = form.get("code") ?? form.get("refresh_token");
    if (name.startsWith("ended")) return json({ error: "invalid_grant" }, 400);
    return json({ access_token: name, refresh_token: name, expires_in: 3600, scope: "https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/tasks https://www.googleapis.com/auth/drive.appdata" });
  }
  const name = new Headers(init.headers).get("authorization")?.replace("Bearer ", "");
  const bases = [["gmail.googleapis.com", "/gmail/v1/users/me/", gmail], ["tasks.googleapis.com", "/tasks/v1/", tasks]];
  for (const [host, base, handler] of bases) {
    if (url.hostname !== host) continue;
    const response = handler(person(name), decodeURIComponent(url.pathname.slice(base.length)), method, url.searchParams, raw ? JSON.parse(raw) : undefined);
    save(name);
    return response;
  }
  if (url.hostname === "www.googleapis.com") {
    if (name.startsWith("nodrive")) return json({ error: {} }, 403);
    const response = drive(person(name), url, method, raw);
    save(name);
    return response;
  }
  if (url.hostname === "api.anthropic.com") {
    const request = JSON.parse(raw);
    // Like the real service, refuse a conversation whose instructions, tools or earlier messages have changed.
    const heldTo = (messages) => JSON.stringify([request.system, request.tools, messages]);
    const last = request.messages.findLast((m) => m.role === "assistant");
    for (const block of last?.content ?? []) {
      if (block.type !== "thinking") continue;
      const known = histories.get(block.signature);
      if (known !== heldTo(request.messages.slice(0, request.messages.indexOf(last)))) return json({ type: "error", error: { type: "invalid_request_error", message: "messages.1.content.0: Invalid `signature` in `thinking` block. The block is bound to a different conversation." } }, 400);
    }
    const wanted = textOf(request.messages.at(-1)).match(/please fail: (\w+)/)?.[1];
    if (wanted) return Response.json({ type: "error", error: { type: wanted, message: "Not this time" } }, { status: wanted === "billing_error" ? 402 : 400, headers: { "request-id": "req_standin" } });
    const answer = claude(request);
    if (answer.error) return json({ type: "error", error: { type: "invalid_request_error", message: answer.error } }, 400);
    const response = stream(answer);
    const text = await response.clone().text();
    histories.set(text.match(/sig-\w+/)[0], heldTo(request.messages));
    // As if the app were updated after this reply.
    if (textOf(request.messages.at(-1)).includes("update the app")) histories.set(text.match(/sig-\w+/)[0], "other instructions");
    return response;
  }
  return realFetch(input, init);
};
