import { z } from "zod";
import * as changes from "../changes";
import type { Undo } from "../changes";
import { sayDay, type Item } from "../items";
import type { Memory } from "../memory/memory";

const ref = z.string().describe("The short name of an email or task, such as e3 or t12");
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("YYYY-MM-DD");

/** Everything an option can do once the person picks it. */
export const actionSchema = z.discriminatedUnion("do", [
  z.object({ do: z.literal("archive"), ref }).describe("Archive an email conversation"),
  z.object({ do: z.literal("trash"), ref }).describe("Move an email conversation to Trash"),
  z.object({ do: z.literal("label"), ref, label: z.string() }).describe("File an email under one of the person's existing labels"),
  z.object({ do: z.literal("save_draft"), ref }).describe("Save the draft the person asked for as a Gmail draft reply to this email. It isn't sent."),
  z.object({ do: z.literal("complete"), ref }).describe("Complete a task"),
  z.object({ do: z.literal("delete"), ref }).describe("Delete a task"),
  z.object({ do: z.literal("set_due"), ref, due: day.nullable() }).describe("Change a task's date, or clear it with null"),
  z.object({ do: z.literal("rename"), ref, title: z.string().min(1) }).describe("Reword a task"),
  z.object({ do: z.literal("move"), ref, list: z.string() }).describe("Move a task to another of the person's lists"),
  z
    .object({ do: z.literal("add_task"), title: z.string().min(1), notes: z.string().optional(), due: day.optional(), list: z.string().optional() })
    .describe("Add a task, to the first list unless one is named"),
  z
    .object({ do: z.literal("later"), ref, until: day, why: z.string() })
    .describe("Bring an email or task back on a day the person wants to see it again. Nothing changes in Google."),
  z.object({ do: z.literal("keep_idea"), text: z.string().min(1), from: z.string() }).describe("Keep a thought from something the person read"),
]);
export type Action = z.infer<typeof actionSchema>;

export type Places = { lists: { id: string; title: string }[]; labels: { id: string; name: string }[] };
export type Done = { text: string; undo?: Undo };

/** How many emails and tasks are taken together. More than this stops being one thought. */
export const GROUP = 5;

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Why an action can't be offered, or null when it can. Checked before the person sees the option. */
export function problemWith(action: Action, items: Item[], places: Places, hasDraft: boolean): string | null {
  if (action.do === "add_task") {
    if (!places.lists.length) return "There are no task lists to add to";
    return action.list && !places.lists.some((l) => sameName(l.title, action.list!)) ? `There is no list named ${action.list}` : null;
  }
  if (action.do === "keep_idea") return null;
  const item = items.find((i) => i.ref === action.ref);
  if (!item) return `${action.ref} doesn't exist`;
  if (action.do === "later") return null;
  const wants = ["archive", "trash", "label", "save_draft"].includes(action.do) ? "email" : "task";
  if (item.kind !== wants) return `${action.do} needs an ${wants}, and ${action.ref} isn't one`;
  if (action.do === "archive" && item.archived) return `${action.ref} is already archived`;
  if (action.do === "label" && !places.labels.some((l) => sameName(l.name, action.label))) return `There is no label named ${action.label}`;
  if (action.do === "move" && !places.lists.some((l) => sameName(l.title, action.list))) return `There is no list named ${action.list}`;
  if (action.do === "save_draft" && !hasDraft) return "save_draft needs a draft in the same reply";
  if (action.do === "delete" && item.assigned) return `${action.ref} was assigned from Docs or Chat, and deleting it would delete the original`;
  return null;
}

/**
 * What an option will really do, written by the app and not by the model, so the person can trust it.
 * `about` is the one item shown beside the words, which needs no name.
 */
export function describe(action: Action, items: Item[], today: string, about?: string): string {
  const item = "ref" in action ? items.find((i) => i.ref === action.ref) : undefined;
  const name = item && (item.ref === about ? `this ${item.kind}` : `“${item.title}”`);
  switch (action.do) {
    case "archive": return `archives ${name}`;
    case "trash": return `moves ${name} to Trash`;
    case "label": return `files ${name} under ${action.label}`;
    case "save_draft": return "saves a Gmail draft, not sent";
    case "complete": return `completes ${name}`;
    case "delete": return `deletes ${name}`;
    case "set_due": return action.due ? `dates ${name} ${sayDay(action.due, today)}` : `clears the date of ${name}`;
    case "rename": return `renames ${name} to “${action.title}”`;
    case "move": return `moves ${name} to ${action.list}`;
    case "add_task": return `adds “${action.title}”${action.due ? ` for ${sayDay(action.due, today)}` : ""}`;
    case "later": return `brings ${name} back ${sayDay(action.until, today)}`;
    case "keep_idea": return `keeps “${action.text}”`;
  }
}

/** Several of the same kind read as one line: "archives 13 emails". */
export function describeAll(actions: Action[], items: Item[], today: string, about?: string): string {
  const kinds = new Map<string, Action[]>();
  for (const action of actions) kinds.set(action.do, [...(kinds.get(action.do) ?? []), action]);
  const many: Partial<Record<Action["do"], (n: number) => string>> = {
    archive: (n) => `archives ${n} emails`,
    trash: (n) => `moves ${n} emails to Trash`,
    label: (n) => `files ${n} emails`,
    complete: (n) => `completes ${n} tasks`,
    delete: (n) => `deletes ${n} tasks`,
    set_due: (n) => `changes the date of ${n} tasks`,
    later: (n) => `brings ${n} things back later`,
  };
  return [...kinds].flatMap(([kind, list]) =>
    list.length > 2 && many[kind as Action["do"]] ? [many[kind as Action["do"]]!(list.length)] : list.map((a) => describe(a, items, today, about)),
  ).join(", ");
}

type Context = {
  token: string;
  items: Item[];
  places: Places;
  draft?: string;
  today: string;
  remember: (edit: (memory: Memory) => void) => Promise<unknown>;
};

/** Carries out one action the person picked. */
export async function perform(action: Action, context: Context): Promise<Done> {
  const { token, items, places, draft, today, remember } = context;
  const problem = problemWith(action, items, places, !!draft?.trim());
  if (problem) throw new Error(problem);
  const at = new Date().toISOString();
  if (action.do === "keep_idea") {
    await remember((m) => m.ideas.unshift({ id: crypto.randomUUID(), text: action.text, from: action.from, at }));
    return { text: "Kept under Learned." };
  }
  if (action.do === "add_task") {
    const list = places.lists.find((l) => action.list && sameName(l.title, action.list)) ?? places.lists[0];
    const undo = await changes.addTask(token, list.id, { title: action.title, notes: action.notes, due: action.due });
    return { text: `Added “${action.title}” to ${list.title}.`, undo };
  }
  const item = items.find((i) => i.ref === action.ref)!;
  const name = `“${item.title}”`;
  switch (action.do) {
    case "archive": return { text: `Archived ${name}.`, undo: await changes.archiveThread(token, item.id) };
    case "trash": return { text: `Moved ${name} to Trash.`, undo: await changes.trashThread(token, item.id) };
    case "label": {
      const label = places.labels.find((l) => sameName(l.name, action.label))!;
      return { text: `Filed ${name} under ${label.name}.`, undo: await changes.moveThread(token, item.id, label.id) };
    }
    case "save_draft": {
      const { to } = await changes.draftReply(token, item.id, draft!);
      return { text: `Saved a draft to ${to || "nobody yet"} in Gmail. It hasn't been sent.` };
    }
    case "complete": return { text: `Completed ${name}.`, undo: await changes.completeTask(token, item.listId!, item.id) };
    case "delete": return { text: `Deleted ${name}.`, undo: await changes.deleteTask(token, item.listId!, item.id) };
    case "set_due":
      return {
        text: action.due ? `Dated ${name} ${sayDay(action.due, today)}.` : `Cleared the date of ${name}.`,
        undo: await changes.updateTask(token, item.listId!, item.id, { due: action.due }),
      };
    case "rename":
      return { text: `Renamed ${name} to “${action.title}”.`, undo: await changes.updateTask(token, item.listId!, item.id, { title: action.title }) };
    case "move": {
      const list = places.lists.find((l) => sameName(l.title, action.list))!;
      const undo = await changes.moveTask(token, item.listId!, item.id, list.id);
      if (undo.kind === "move-task") Object.assign(item, { listId: undo.listId, id: undo.taskId, where: list.title });
      return { text: `Moved ${name} to ${list.title}.`, undo };
    }
    case "later":
      await remember((m) => {
        m.later = m.later.filter((l) => !(l.kind === item.kind && l.id === item.id));
        m.later.push({ kind: item.kind, id: item.id, title: item.title, until: action.until, why: action.why });
      });
      return { text: `${name} will come back ${sayDay(action.until, today)}.` };
  }
}
