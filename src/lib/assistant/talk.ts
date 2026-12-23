import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { type InboxItem, readThread, searchMail } from "../google";
import { capital, dayIn, emailItems, sayDay, sayPast, shorten, workPlace, type Item } from "../items";
import type { Memory, MemoryStore } from "../memory";
import { splitNames, withoutNames } from "../names";
import { ReconnectError } from "../oauth";
import { seal, unseal } from "../seal";
import { actionSchema, describeAll, GROUP, perform, problemWith, type Action, type Places } from "./actions";
import { costOf, MODEL } from "./cost";
import { addSetAside, loadItems, openKnown } from "./load";
import { briefing, itemLine, SYSTEM } from "./prompt";
import type { Source, TalkEvent, TalkRequest, Turn } from "./types";

type Message = Anthropic.MessageParam;
type ToolResult = Anthropic.ToolResultBlockParam;

const STATE = "getrdone_talk";
const MAX_STEPS = 12;

/** The whole conversation. The browser holds it, sealed, so no server or database keeps anyone's mail. */
type State = {
  messages: Message[];
  items: Item[];
  places: Places;
  account: string;
  /** What the options on the page do. Emptied once one is taken. */
  offered: { label: string; actions: Action[] }[];
  hasDraft: boolean;
  /** Answers owed to tool calls of the last turn, sent with the next message. */
  owed: ToolResult[];
  /** Things that happened while a reply failed, for the assistant to hear about next time. */
  missed: string[];
  /** Dollars so far. Missing in conversations from before this was counted. */
  spent?: number;
};

const replySchema = z.object({
  say: z.string().min(1).describe("What you want to say, in a sentence or a few. Name an email or task as [words](ref), such as: Priya is holding [your paint order](e3)."),
  sources: z.array(z.string()).max(GROUP).optional().describe("Refs of the emails and tasks you are talking about, which the person can open"),
  quotes: z
    .array(z.object({ ref: z.string(), text: z.string().min(1).max(400) }))
    .max(GROUP)
    .optional()
    .describe("When you answer a question from an email or task: the exact words the answer rests on, copied from one you opened and listed in sources"),
  draft: z.object({ ref: z.string(), text: z.string().min(1) }).optional().describe("An email reply for the person to edit on the page. Only after they asked you to write one. Offer save_draft with it."),
  ask: z.string().optional().describe("The one question that would settle it"),
  options: z
    .array(z.object({ label: z.string().min(1).describe("A few words in the person's voice"), actions: z.array(actionSchema).max(12).optional() }))
    .max(5)
    .optional(),
  place: z.string().optional().describe("One sentence to the person that opens their next session, without relative dates, such as: You stopped at the passport form, with the photos already done."),
});

const schemas = {
  open_item: z.object({ ref: z.string() }),
  search_mail: z.object({ query: z.string().min(1).max(300).describe("What to look for, as typed into Gmail's search box, such as: from:priya paint") }),
  remember: z.object({ text: z.string().min(1).max(400), because: z.string().max(120).describe("Where this comes from, such as: You told me on December 9"), replaces: z.string().optional() }),
  take_option: z.object({ number: z.number().int().min(1) }),
  reply: replySchema,
};

const tool = (name: keyof typeof schemas, description: string): Anthropic.Tool => {
  const { $schema: _, ...schema } = z.toJSONSchema(schemas[name]);
  return { name, description, input_schema: schema as Anthropic.Tool.InputSchema, eager_input_streaming: true };
};

const TOOLS: Anthropic.ToolUnion[] = [
  tool("open_item", "Read an email conversation in full, or a task with all its notes."),
  tool("search_mail", "Find emails anywhere in the mailbox, archived ones too. Returns up to ten."),
  tool("remember", "Write down one lasting thing about the person."),
  tool("take_option", "Carry out an option that is on the page, after the person clearly agreed to it in their own words."),
  tool("reply", "Say something to the person. Ends your turn."),
  { type: "web_fetch_20260318", name: "web_fetch", max_uses: 3, max_content_tokens: 12_000, allowed_callers: ["direct"] },
];

class Stopped extends Error {}
class PageFull extends Stopped {}

/** Runs one turn and reports it as it happens. */
export async function talk(
  request: TalkRequest,
  given: { token: string; secret: string; store: MemoryStore; emit: (event: TalkEvent) => void; signal?: AbortSignal },
): Promise<void> {
  const { token, secret, store, emit, signal } = given;
  const today = dayIn(request.timeZone);
  const noted: string[] = [];
  let place: string | undefined;

  let state = request.state ? unseal<State>(request.state, secret, STATE) : null;
  if (request.state && !state) {
    return emit({ type: "problem", problem: "other", text: "I lost the thread of this conversation. Please start a new one." });
  }

  let opening: ReturnType<typeof briefing> | null = null;
  if (!state) {
    emit({ type: "status", text: "Reading your inbox and tasks" });
    const [loaded, memory] = await Promise.all([
      loadItems(token, openKnown(request.known, secret)),
      store.read().catch((error: unknown): Memory | null => {
        if (error instanceof ReconnectError) throw error;
        console.error("Reading memory failed:", error instanceof Error ? error.message : error);
        return null;
      }),
    ]);
    if (memory) addSetAside(loaded, memory);
    const now = new Intl.DateTimeFormat("en-US", { timeZone: request.timeZone, weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date());
    opening = briefing({ ...loaded, memory, now, today });
    const { items, places, account } = loaded;
    state = { messages: [], items, places, account, offered: [], hasDraft: false, owed: [], missed: [] };
  }
  const current = state;
  const before = current.messages.length;
  const itemsBefore = current.items.length;
  const happened: string[] = [];

  /** Carries out an offered option, one action at a time, and says how each went. */
  async function carryOut(number: number): Promise<string> {
    const option = current.offered[number - 1];
    if (!option) return "That option isn't on the page any more. Nothing was done.";
    current.offered = [];
    const lines: string[] = [];
    for (const action of option.actions) {
      try {
        const done = await perform(action, { token, items: current.items, places: current.places, draft: request.draft, today, remember: store.change });
        emit({ type: "result", result: { text: done.text, undo: done.undo && seal(done.undo, secret, "undo") } });
        lines.push(`Done: ${done.text}`);
      } catch (error) {
        console.error(`Action ${action.do} failed:`, error instanceof Error ? error.message : error);
        const text = `That didn't work, so nothing changed: ${option.label.toLowerCase()}.`;
        emit({ type: "result", result: { text, failed: true } });
        lines.push(`FAILED: ${action.do}. Don't say it was done.`);
        if (error instanceof ReconnectError) throw error;
      }
    }
    happened.push(...lines);
    return lines.join("\n") || "Noted. This option had nothing to carry out.";
  }

  async function run(name: string, raw: unknown): Promise<{ text: string; failed?: boolean }> {
    if (!Object.hasOwn(schemas, name)) return { text: `There is no tool named ${name}`, failed: true };
    const parsed = schemas[name as keyof typeof schemas].safeParse(raw);
    if (!parsed.success) return { text: `Invalid input: ${z.prettifyError(parsed.error)}`, failed: true };
    try {
      switch (name) {
        case "open_item": {
          const { ref } = parsed.data as z.infer<typeof schemas.open_item>;
          const item = current.items.find((i) => i.ref === ref);
          if (!item) return { text: `${ref} doesn't exist`, failed: true };
          emit({ type: "status", text: `Opening “${item.title}”` });
          return { text: await openItem(token, item) };
        }
        case "search_mail": {
          const { query } = parsed.data as z.infer<typeof schemas.search_mail>;
          emit({ type: "status", text: "Looking through your mail" });
          const found = addEmails(current.items, await searchMail(token, current.account, query));
          return { text: found.map((i) => itemLine(i, today)).join("\n") || "Nothing in the mailbox matches that." };
        }
        case "remember": {
          const { text, because, replaces } = parsed.data as z.infer<typeof schemas.remember>;
          await store.change((memory) => {
            memory.facts = memory.facts.filter((f) => f.id !== replaces);
            memory.facts.unshift({ id: crypto.randomUUID().slice(0, 8), text, from: because, at: new Date().toISOString() });
          });
          noted.push(text);
          return { text: "Written down." };
        }
        case "take_option":
          return { text: await carryOut((parsed.data as z.infer<typeof schemas.take_option>).number) };
        default:
          return { text: "Shown to the person." };
      }
    } catch (error) {
      if (error instanceof ReconnectError) throw error;
      console.error(`Tool ${name} failed:`, error instanceof Error ? error.message : error);
      return { text: "That didn't work. Carry on without it, and say so if it matters.", failed: true };
    }
  }

  try {
    const said: string[] = [...current.missed];
    if (request.undone?.length) said.push(`The person undid: ${request.undone.join(" ")}`);
    if (request.about) {
      const wanted = (i: Item) => i.kind === request.about!.kind && i.id === request.about!.id;
      let item = current.items.find(wanted);
      if (!item) {
        // It arrived or was added after this session began.
        item = (await loadItems(token, openKnown(request.known, secret))).items.find(wanted);
        if (item) {
          item = { ...item, ref: nextRef(current.items, item.kind) };
          current.items.push(item);
        }
      }
      said.push(item ? `The person means this one:\n${itemLine(item, today)}` : "The item they opened is no longer there.");
    }
    if (request.option) said.push(`The person picked option ${request.option}. ${await carryOut(request.option)}`);
    if (current.hasDraft && request.draft && !request.option) said.push(`The draft on the page now reads:\n<draft>\n${request.draft}\n</draft>`);
    if (!opening) said.push(`<now>${new Intl.DateTimeFormat("en-US", { timeZone: request.timeZone, hour: "numeric", minute: "2-digit" }).format(new Date())}</now>`);
    said.push(`<person>${request.text}</person>`);

    current.messages.push({
      role: "user",
      // The long first part is kept for an hour, so that a pause to think or read doesn't mean paying for it again.
      content: [...current.owed, ...(opening ? [{ type: "text" as const, text: opening.lists, cache_control: { type: "ephemeral" as const, ttl: "1h" as const } }, { type: "text" as const, text: opening.session }] : []), { type: "text", text: said.join("\n\n") }],
    });

    const client = new Anthropic();
    let turn: Turn | null = null;
    for (let step = 0; !turn; step++) {
      if (step === MAX_STEPS) throw new Stopped("I went round in circles there. Could you say that another way?");
      emit({ type: "status", text: "Thinking" });
      const message = await ask(client, current.messages, emit, signal);
      current.spent = (current.spent ?? 0) + costOf(message.usage);
      const { input_tokens, cache_creation_input_tokens, cache_read_input_tokens, output_tokens } = message.usage;
      console.log(`Claude: ${input_tokens} new, ${cache_creation_input_tokens ?? 0} kept, ${cache_read_input_tokens ?? 0} remembered, ${output_tokens} written, $${costOf(message.usage).toFixed(3)}`);
      current.messages.push({ role: "assistant", content: message.content });
      if (message.stop_reason === "pause_turn") continue;

      const calls = message.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
      if (message.stop_reason !== "tool_use") {
        const say = message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("").trim();
        if (!say) throw new Stopped("I didn't manage to answer that. Could you try again?");
        turn = { say, sources: [], options: [], noted };
        Object.assign(current, { owed: [], offered: [], hasDraft: false });
        break;
      }

      const results: ToolResult[] = [];
      for (const call of calls) {
        const outcome = await run(call.name, call.input);
        results.push({ type: "tool_result", tool_use_id: call.id, content: outcome.text, is_error: outcome.failed });
      }
      const replyIndex = calls.findIndex((c) => c.name === "reply");
      if (replyIndex >= 0 && !results[replyIndex].is_error) {
        const reply = replySchema.parse(calls[replyIndex].input);
        const problems = check(reply, current);
        if (problems.length) {
          results[replyIndex] = { ...results[replyIndex], is_error: true, content: `Not shown. Fix this and reply again:\n${problems.join("\n")}` };
        } else {
          place = reply.place && withoutNames(reply.place);
          turn = show(reply, current, today, request.timeZone, noted);
          Object.assign(current, {
            owed: results,
            hasDraft: !!reply.draft,
            offered: (reply.options ?? []).map(({ label, actions = [] }) => ({ label, actions })),
          });
          break;
        }
      }
      current.messages.push({ role: "user", content: results });
    }
    current.missed = [];
    emit({ type: "turn", turn });
    emit({ type: "state", state: seal(current, secret, STATE), spent: current.spent ?? 0 });
  } catch (error) {
    // The failed turn is taken back, but whatever was already changed in Google is kept in mind.
    Object.assign(current, { messages: current.messages.slice(0, before), items: current.items.slice(0, itemsBefore) });
    current.missed.push(...happened);
    if (before > 0) emit({ type: "state", state: seal(current, secret, STATE), spent: current.spent ?? 0 });
    throw error;
  }

  if (place) {
    const last = { at: new Date().toISOString(), note: place };
    await store.change((memory) => void (memory.last = last)).catch((error: unknown) => console.error("Saving the place failed:", error instanceof Error ? error.message : error));
  }
}

/** Adds emails the conversation hasn't met yet, and returns all of them under their short names. */
function addEmails(items: Item[], found: InboxItem[]): Item[] {
  const known = (id: string) => items.find((i) => i.kind === "email" && i.id === id);
  items.push(...emailItems(found.filter((f) => !known(f.id)), items.filter((i) => i.kind === "email").length + 1));
  return found.map((f) => known(f.id)!);
}

/** Everything the assistant has read of one item, for checking a quote against. */
function readOf(ref: string, state: State): string {
  const item = state.items.find((i) => i.ref === ref);
  const opened = new Set<string>();
  const texts = [item?.title ?? "", item?.text ?? ""];
  for (const { content } of state.messages) {
    if (typeof content === "string") continue;
    for (const block of content) {
      if (block.type === "tool_use" && block.name === "open_item" && (block.input as { ref?: unknown }).ref === ref) opened.add(block.id);
      if (block.type === "tool_result" && opened.has(block.tool_use_id) && typeof block.content === "string") texts.push(block.content);
    }
  }
  return texts.map(plain).join("\n");
}
const plain = (text: string) => text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim().toLowerCase();

const nextRef = (items: Item[], kind: Item["kind"]) => `${kind[0]}${items.filter((i) => i.kind === kind).length + 1}`;

/**
 * Claude's earlier thinking only counts under the exact instructions and tools it was written with,
 * and an update to this app can change those while a conversation is open. The conversation then goes
 * on without that thinking. Everything that was said and done stays.
 */
async function ask(client: Anthropic, messages: Message[], emit: (event: TalkEvent) => void, signal?: AbortSignal) {
  try {
    return await askOnce(client, messages, emit, signal);
  } catch (error) {
    if (!(error instanceof Anthropic.BadRequestError) || !forgetThinking(messages)) throw error;
    return askOnce(client, messages, emit, signal);
  }
}

/** Takes the thinking out of a conversation, in place. Says whether there was any. */
export function forgetThinking(messages: Message[]): boolean {
  let found = false;
  messages.forEach((message, index) => {
    if (message.role !== "assistant" || typeof message.content === "string") return;
    const kept = message.content.filter((block) => block.type !== "thinking" && block.type !== "redacted_thinking");
    if (kept.length === message.content.length) return;
    found = true;
    messages[index] = { ...message, content: kept.length ? kept : [{ type: "text", text: "(Thinking.)" }] };
  });
  return found;
}

/** One request to Claude, streaming what it says as it writes it. */
async function askOnce(client: Anthropic, messages: Message[], emit: (event: TalkEvent) => void, signal?: AbortSignal) {
  for (let attempt = 0; ; attempt++) {
    const stream = client.messages.stream(
      {
        model: MODEL,
        max_tokens: 32_000,
        // Most of a reply's cost is thinking. Picking what to raise and asking one question needs little of it.
        output_config: { effort: "low" },
        cache_control: { type: "ephemeral" },
        system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral", ttl: "1h" } }],
        tools: TOOLS,
        messages,
      },
      { signal },
    );
    let calling = "";
    stream.on("streamEvent", (event) => {
      if (event.type === "content_block_start") calling = event.content_block.type === "tool_use" ? event.content_block.name : event.content_block.type;
      if (event.type === "content_block_start" && event.content_block.type === "server_tool_use") emit({ type: "status", text: "Reading the page" });
    });
    stream.on("inputJson", (_, snapshot) => {
      const say = calling === "reply" && (snapshot as { say?: unknown } | undefined)?.say;
      if (typeof say === "string" && say) emit({ type: "say", text: withoutNames(say) });
    });
    try {
      const message = await stream.finalMessage();
      if (message.stop_reason === "refusal") throw new Stopped("I can't help with that one. Shall we look at something else?");
      if (message.stop_reason === "max_tokens") throw new Stopped("That ran too long for me. Could we take a smaller piece?");
      if (message.stop_reason === "model_context_window_exceeded") throw new PageFull("This page is full. Please start a new session, and I'll pick up from here.");
      return message;
    } catch (error) {
      // Only unreadable JSON or a dropped connection is worth asking again; the SDK has already retried the rest.
      if (error instanceof Anthropic.APIError || error instanceof Stopped || signal?.aborted || attempt >= 1) throw error;
    }
  }
}

/** Everything a reply is about: what it lists, and what it names in passing. */
const sourcesOf = (reply: z.infer<typeof replySchema>) => [...new Set([...(reply.sources ?? []), ...splitNames(`${reply.say}\n${reply.ask ?? ""}`).flatMap((part) => part.ref ?? [])])];

function check(reply: z.infer<typeof replySchema>, state: State): string[] {
  const known = (ref: string) => state.items.some((i) => i.ref === ref);
  const problems = sourcesOf(reply).filter((ref) => !known(ref)).map((ref) => `${ref} doesn't exist`);
  if (sourcesOf(reply).length > GROUP) problems.push(`That is about more than ${GROUP} emails or tasks. Take fewer at a time`);
  if (reply.draft && state.items.find((i) => i.ref === reply.draft!.ref)?.kind !== "email") problems.push("draft.ref must be an email");
  for (const { ref, text } of reply.quotes ?? []) {
    if (!sourcesOf(reply).includes(ref)) problems.push(`quotes: ${ref} must be listed in sources`);
    else if (!readOf(ref, state).includes(plain(text))) problems.push(`quotes: those aren't the exact words of ${ref}. Open it and copy them, or leave the quote out`);
  }
  for (const option of reply.options ?? []) {
    if (new Set((option.actions ?? []).flatMap((a) => ("ref" in a ? [a.ref] : []))).size > GROUP) problems.push(`Option “${option.label}”: touches more than ${GROUP} emails or tasks. Take fewer at a time`);
    for (const action of option.actions ?? []) {
      const problem = problemWith(action, state.items, state.places, !!reply.draft);
      if (problem) problems.push(`Option “${option.label}”: ${problem}`);
      else if (action.do === "save_draft" && action.ref !== reply.draft?.ref) problems.push(`Option “${option.label}”: save_draft must use the same ref as the draft`);
    }
  }
  return problems;
}

function show(reply: z.infer<typeof replySchema>, state: State, today: string, timeZone: string, noted: string[]): Turn {
  const find = (ref: string) => state.items.find((i) => i.ref === ref)!;
  const sources = sourcesOf(reply);
  return {
    say: reply.say,
    ask: reply.ask || undefined,
    sources: sources.map((ref) => ({ ...sourceOf(find(ref), today, timeZone), quote: reply.quotes?.find((q) => q.ref === ref)?.text })),
    draft: reply.draft && { to: find(reply.draft.ref).where, text: reply.draft.text },
    options: (reply.options ?? []).map(({ label, actions = [] }) => ({ label, effect: describeAll(actions, state.items, today, sources.length === 1 ? sources[0] : undefined) })),
    noted,
  };
}

function sourceOf(item: Item, today: string, timeZone: string): Source {
  const day = sayPast(dayIn(timeZone, new Date(item.date)), today);
  const web = (url?: string) => (url && /^https?:\/\//.test(url) ? url : undefined);
  const link = web(item.link);
  const own = web(item.url);
  return {
    ref: item.ref,
    item: { kind: item.kind, id: item.id },
    kind: item.kind === "email" ? `Email from ${item.where}` : `Google Task, ${item.where}`,
    when: item.due ? `For ${sayDay(item.due, today)}` : item.kind === "email" ? capital(day) : `Last touched ${day}`,
    title: item.title,
    body: shorten(item.text, 280),
    links: [
      ...(link ? [{ name: `Open ${workPlace(item) ? `in ${workPlace(item)}` : new URL(link).hostname.replace(/^www\./, "")}`, url: link }] : []),
      ...(own ? [{ name: item.kind === "email" ? "Open in Gmail" : "Open in Google Tasks", url: own }] : []),
    ],
  };
}

const EMAIL_LIMIT = 6_000;
const LONG_LINK = 120;

/** Leaves out what only makes an email longer: tracking codes in links, and earlier emails quoted again below a reply. */
export function lean(text: string, isReply: boolean): string {
  const links = text.replace(/https?:\/\/[^\s<>"')\]]+/g, (url) => {
    if (url.length <= LONG_LINK) return url;
    const bare = url.replace(/[?#].*$/, "");
    return bare.length <= LONG_LINK ? bare : `${new URL(url).origin}/…`;
  });
  const own = isReply ? links.replace(/^[ \t]*>.*(\n|$)/gm, "") : links;
  return (own.trim() ? own : links).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n");
}

async function openItem(token: string, item: Item): Promise<string> {
  if (item.kind === "task") {
    return `<task>\n${item.title}\nList: ${item.where}\n${item.under ? `Part of: ${item.under}\n` : ""}${item.due ? `Due: ${item.due}\n` : ""}${item.link ? `Link: ${item.link}\n` : ""}Notes: ${item.text || "none"}\n</task>`;
  }
  const messages = await readThread(token, item.id);
  const recent = messages.slice(-4);
  return [
    messages.length > recent.length && `(${messages.length - recent.length} earlier messages left out)`,
    ...recent.map((m) => {
      const all = lean(m.text, messages.length > 1);
      const text = all.length > EMAIL_LIMIT ? `${all.slice(0, EMAIL_LIMIT)}\n(cut here, ${all.length - EMAIL_LIMIT} more characters)` : all;
      return `<email from=${JSON.stringify(m.from)} to=${JSON.stringify(m.to)} sent="${m.sentAt}">\n${text}\n${m.attachments.length ? `Attachments: ${m.attachments.join(", ")}\n` : ""}</email>`;
    }),
  ]
    .filter(Boolean)
    .join("\n");
}

/** Turns a failure into something the person can act on. */
export function explain(error: unknown): Extract<TalkEvent, { type: "problem" }> {
  const restart = (text: string) => ({ type: "problem" as const, problem: "restart" as const, text });
  const other = (text: string) => ({ type: "problem" as const, problem: "other" as const, text });
  const setup = (text: string) => ({ type: "problem" as const, problem: "setup" as const, text });
  if (error instanceof ReconnectError) return { type: "problem", problem: "reconnect", text: "Google needs you to sign in again." };
  if (error instanceof PageFull) return restart(error.message);
  if (error instanceof Stopped) return other(error.message);
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) return setup("The Anthropic key isn't accepted. Check ANTHROPIC_API_KEY.");
  if (error instanceof Anthropic.NotFoundError) return setup(`Your Anthropic account can't use ${MODEL}.`);
  if (error instanceof Anthropic.APIError && (error.type === "billing_error" || error.errorCode === "enforced_spend_limit_reached" || /credit balance/i.test(error.message)))
    return setup("Your Anthropic credit or payment needs attention, or you've reached your spending limit. Check Billing and Limits in the Claude Console (platform.claude.com), then try again.");
  if (error instanceof Anthropic.RateLimitError) return other("I've been asked to slow down. Give it a minute, then try again.");
  if (error instanceof Anthropic.APIConnectionError) return other("I couldn't reach Claude. Try again in a moment.");
  if (error instanceof Anthropic.APIError) {
    // The kind and the request number say what happened without showing anything from the conversation.
    const reference = [error.type ?? error.status, error.requestID].filter(Boolean).join(", ");
    if (error.status === 413) return restart("This page has grown too long for Claude. Please start a new session, and I'll pick up from here.");
    if (error.type === "overloaded_error") return other("Claude is very busy right now. Give it a minute, then try again.");
    if (error.type === "invalid_request_error" || error.status === 400) return restart(`Claude couldn't accept this conversation (${reference}). Trying again won't help, but a new session should.`);
    return other(`Claude had a problem on its side (${reference}). Try again in a minute.`);
  }
  return other("Something went wrong on my side. Try again in a moment.");
}
