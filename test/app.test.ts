import Anthropic from "@anthropic-ai/sdk";
import { afterEach, expect, test, vi } from "vitest";
import { actionSchema, describeAll, problemWith, type Action } from "../src/lib/assistant/actions";
import { costOf } from "../src/lib/assistant/cost";
import { briefing, forgotten, itemLine } from "../src/lib/assistant/prompt";
import { explain, forgetThinking, lean } from "../src/lib/assistant/talk";
import { groupItems, isReading, sayDay, taskItems, type Item } from "../src/lib/items";
import { lookFromCookie, lookFromWords, wantsLookMenu } from "../src/lib/looks";
import { minutesFromWords, sayLeft } from "../src/lib/timer";
import { splitNames, withoutNames } from "../src/lib/names";
import { driveStore } from "../src/lib/memory/drive";

afterEach(() => vi.unstubAllGlobals());

const items: Item[] = [
  { ref: "e1", kind: "email", id: "m1", title: "Paint", where: "Priya", text: "", date: "2026-12-14T10:00:00Z" },
  ...taskItems([
    {
      id: "l1",
      title: "To do",
      tasks: [
        { id: "a", title: "Passport", due: "2026-12-20", updatedAt: "2026-10-02T00:00:00Z", assigned: false },
        { id: "b", title: "Post it", parentId: "a", updatedAt: "2026-12-01T00:00:00Z", assigned: false },
        { id: "c", title: "Deck", notes: "See https://contoso.sharepoint.com/x.", updatedAt: "2026-12-21T00:00:00Z", assigned: false },
        { id: "d", title: "Shorter list https://example.org/a", updatedAt: "2026-08-19T00:00:00Z", assigned: false },
        { id: "f", title: "Budget", updatedAt: "2026-12-20T00:00:00Z", assigned: true },
      ],
    },
  ]),
];
const places = { lists: [{ id: "l1", title: "To do" }], labels: [{ id: "L1", name: "House" }] };

test("everything falls into plain groups", () => {
  const names = groupItems(items, "All", "", "2026-12-23").map((g) => [g.name, g.items.length]);
  expect(names).toEqual([["Due", 1], ["Inbox", 1], ["When you're at work", 1], ["To do", 2], ["To read", 1]]);
  expect(groupItems(items, "Tasks", "", "2026-12-23").flatMap((g) => g.items).some(isReading)).toBe(false);
  expect(groupItems(items, "All", "nothing like it", "2026-12-23")).toEqual([]);
  expect(items[2].under).toBe("Passport");
  expect(items[3].link).toBe("https://contoso.sharepoint.com/x");
});

test("days read the way people say them", () => {
  const today = "2026-12-23";
  expect(["2026-12-23", "2026-12-24", "2026-12-22", "2026-12-28", "2026-12-18", "2026-10-02", "2025-10-02"].map((d) => sayDay(d, today))).toEqual([
    "today", "tomorrow", "yesterday", "Monday", "last Friday", "October 2", "October 2, 2025",
  ]);
});

test("only actions that make sense can be offered", () => {
  const problem = (action: Action, hasDraft = false) => problemWith(action, items, places, hasDraft);
  expect(problem({ do: "archive", ref: "e1" })).toBeNull();
  expect(problemWith({ do: "archive", ref: "e1" }, [{ ...items[0], archived: true }], places, false)).toMatch(/already/);
  expect(problem({ do: "archive", ref: "t1" })).toMatch(/email/);
  expect(problem({ do: "complete", ref: "e9" })).toMatch(/doesn't exist/);
  expect(problem({ do: "delete", ref: "t5" })).toMatch(/assigned/);
  expect(problem({ do: "save_draft", ref: "e1" })).toMatch(/draft/);
  expect(problem({ do: "save_draft", ref: "e1" }, true)).toBeNull();
  expect(problem({ do: "label", ref: "e1", label: "house" })).toBeNull();
  expect(problem({ do: "label", ref: "e1", label: "Garden" })).toMatch(/no label/);
  expect(actionSchema.safeParse({ do: "send", ref: "e1" }).success).toBe(false);
});

test("the app says what an option will really do", () => {
  const say = (actions: Action[]) => describeAll(actions, items, "2026-12-23");
  expect(say([{ do: "trash", ref: "e1" }])).toBe("moves “Paint” to Trash");
  expect(say(["t1", "t2", "t3"].map((ref) => ({ do: "complete", ref })))).toBe("completes 3 tasks");
  expect(say([])).toBe("");
  expect(describeAll([{ do: "archive", ref: "e1" }], items, "2026-12-23", "e1")).toBe("archives this email");
});

test("a change of look is told apart from ordinary words", () => {
  expect(lookFromWords("Candle please, with the book font")).toEqual({ background: "Candle", typeface: "Book" });
  expect(lookFromWords("use the letter typeface")).toEqual({ typeface: "Letter" });
  for (const words of ["buy a candle for the book club", "book", "letter", "write a letter to Sam"]) expect(lookFromWords(words)).toBeNull();
  expect(wantsLookMenu("change the background")).toBe(true);
  expect(lookFromCookie("enso.soft")).toEqual({ background: "Enso", typeface: "Soft" });
  expect(lookFromCookie("<script>")).toEqual({ background: "Oat paper", typeface: "Typewriter" });
});

test("memory is created once, then updated in place", async () => {
  let file: string | null = null;
  const methods: string[] = [];
  vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    methods.push(method);
    if (method === "POST") file = String(init.body).split("\r\n\r\n")[2].split("\r\n--")[0];
    if (method === "PATCH") file = String(init.body);
    if (input.includes("alt=media")) return new Response(file);
    return Response.json({ files: file ? [{ id: "f" }] : [] });
  });
  const store = driveStore("token");
  expect((await store.read()).facts).toEqual([]);
  const add = (id: string) => store.change((m) => void m.facts.push({ id, text: "…é", from: "", at: "" }));
  await add("1");
  await add("2");
  expect((await store.read()).facts.map((f) => f.id)).toEqual(["1", "2"]);
  expect(methods.filter((m) => m !== "GET")).toEqual(["POST", "PATCH"]);
});

test("the length of a session is read from the person's words", () => {
  const lengths = { "25 minutes, personal": 25, "An hour of work": 60, "half an hour": 30, "an hour and a half": 90, "1.5 hours": 90, "1 hour 20 minutes": 80, "a 45-minute session": 45, "ten mins": 10, "two hours for the house": 120, "Just explore": null, "Show me what I've forgotten": null, "in 2026": null, "500 minutes": null };
  for (const [words, minutes] of Object.entries(lengths)) expect(minutesFromWords(words), words).toBe(minutes);
  expect(sayLeft({ asked: 25, ends: 90_000 }, 0)).toBe("2 minutes left");
  expect(sayLeft({ asked: 25, ends: 30_000 }, 0)).toBe("The last minute");
  expect(sayLeft({ asked: 25, ends: 0 }, 0)).toBe("Your 25 minutes are up.");
});

test("thinking can be taken out of a conversation without losing what was said", () => {
  const thinking = { type: "thinking" as const, thinking: "", signature: "x" };
  const call = { type: "tool_use" as const, id: "1", name: "reply", input: { say: "Hello" } };
  const messages = [{ role: "user" as const, content: "Hi" }, { role: "assistant" as const, content: [thinking, call] }, { role: "assistant" as const, content: [thinking] }];
  expect(forgetThinking(messages)).toBe(true);
  expect(messages[1].content).toEqual([call]);
  expect(messages[2].content).toHaveLength(1);
  expect(forgetThinking(messages)).toBe(false);
});

test("each failure says what the person can do", () => {
  const failure = (status: number, type: string) => explain(Anthropic.APIError.generate(status, { type: "error", error: { type, message: "private words" } }, undefined, new Headers({ "request-id": "req_1" })));
  expect(failure(400, "invalid_request_error")).toMatchObject({ problem: "restart", text: expect.stringContaining("(invalid_request_error, req_1)") });
  expect(failure(402, "billing_error")).toMatchObject({ problem: "setup" });
  expect(failure(413, "request_too_large")).toMatchObject({ problem: "restart" });
  expect(failure(529, "overloaded_error").text).toContain("very busy");
  expect(failure(500, "api_error").text).toContain("(api_error, req_1)");
  for (const [status, type] of [[400, "invalid_request_error"], [500, "api_error"], [429, "rate_limit_error"]] as const) expect(failure(status, type).text).not.toContain("private");
});

test("names of emails and tasks are found in a sentence", () => {
  expect(splitNames("Priya holds [your order](e3), see [here](https://x.org).")).toEqual([{ text: "Priya holds " }, { text: "your order", ref: "e3" }, { text: ", see " }, { text: "here" }, { text: "." }]);
  expect(withoutNames("Priya holds [your order](e3).")).toBe("Priya holds your order.");
  // While it is still being written, half a name never shows its brackets.
  for (const half of ["Holds [your or", "Holds [your or]", "Holds [your or](", "Holds [your or](e"]) expect(withoutNames(half)).toBe("Holds your or");
});

test("Claude gets short lines, without long web addresses", () => {
  const today = "2026-12-23";
  expect(itemLine(items[3], today)).toBe("t3 | Deck | 2d ago, lives in SharePoint | See contoso.sharepoint.com");
  expect(itemLine(items[4], today)).toBe("t4 | Shorter list example.org | 126d ago, something to read");
  // With hundreds of open tasks, the start of a session has to stay small.
  const many = Array.from({ length: 400 }, (_, i) => ({ ...items[3], ref: `t${i}`, title: "Read the piece about gardens", text: `https://example.org/${"a".repeat(200)}`, link: undefined }));
  expect(briefing({ items: many, places, inboxTotal: 0, memory: null, now: "Noon", today }).lists.length).toBeLessThan(400 * 70);
});

test("opened emails lose tracking codes and quoted history, not words", () => {
  const long = `https://news.example.org/read?u=${"x".repeat(200)}`;
  expect(lean(`Read it here (${long}).`, false)).toBe("Read it here (https://news.example.org/read).");
  expect(lean(`Go https://t.example.org/${"y".repeat(200)} now`, false)).toBe("Go https://t.example.org/… now");
  expect(lean("Fog, please.\n\n> Harbor Grey or Fog?\n> Priya", true)).toBe("Fog, please.\n\n");
  expect(lean("> quoted by hand", false)).toBe("> quoted by hand");
  expect(lean("> only a quote", true)).toBe("> only a quote");
});

test("the cost of a request adds up", () => {
  const usage = { input_tokens: 1000, output_tokens: 1000, cache_read_input_tokens: 10_000, cache_creation_input_tokens: 12_000, cache_creation: { ephemeral_1h_input_tokens: 10_000, ephemeral_5m_input_tokens: 2000 } };
  expect(costOf(usage as Anthropic.Usage)).toBeCloseTo(0.004 + 0.02 + 0.002 + 0.08 + 0.01);
});

test("what has been left alone comes up, a different handful each time", () => {
  const today = "2026-12-23";
  const old = Array.from({ length: 40 }, (_, i) => ({ ...items[4], ref: `t${i + 10}` }));
  const chosen = forgotten([...items, ...old], today);
  expect(chosen).toHaveLength(16);
  expect(chosen.every((i) => i.date < "2026-11-09")).toBe(true);
  let turn = 0;
  expect(forgotten(old, today, () => turn++)[0].ref).toBe("t10");
  expect(forgotten(old, today, () => turn--)[0].ref).toBe("t49");
  // Something set aside for later stays out of it.
  const later = [{ kind: "task" as const, id: items[4].id, title: "", until: "2027-01-05", why: "" }];
  const start = (memory: object) => briefing({ items: [items[4]], places, inboxTotal: 0, memory: { facts: [], ideas: [], later: [], ...memory } as never, now: "Noon", today }).session;
  expect(start({})).toContain("<forgotten>");
  expect(start({ later })).not.toContain("<forgotten>");
});
