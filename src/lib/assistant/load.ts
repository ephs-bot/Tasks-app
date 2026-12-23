import { readLabels } from "../changes";
import { type InboxItem, readInbox, readTasks } from "../google";
import { emailItems, taskItems, type Item } from "../items";
import type { Memory } from "../memory";
import { seal, unseal } from "../seal";
import type { Places } from "./actions";

export type Loaded = { account: string; items: Item[]; places: Places; inboxTotal: number; /** For the next load, so that it only asks Gmail for what is new. */ known: InboxItem[] };

/** Every email in the inbox and every open task. */
export async function loadItems(token: string, known: InboxItem[] = []): Promise<Loaded> {
  const [inbox, lists, labels] = await Promise.all([readInbox(token, known), readTasks(token), readLabels(token)]);
  return {
    account: inbox.account,
    items: [...emailItems(inbox.items), ...taskItems(lists)],
    places: { lists: lists.map(({ id, title }) => ({ id, title })), labels },
    inboxTotal: inbox.total,
    known: inbox.items,
  };
}

const KNOWN = "getrdone_known";
export const sealKnown = (known: InboxItem[], secret: string) => seal(known, secret, KNOWN);
export const openKnown = (sealed: string | undefined, secret: string) => unseal<InboxItem[]>(sealed, secret, KNOWN) ?? [];

export const gmailUrl = (account: string, threadId: string) =>
  `https://mail.google.com/mail/?authuser=${encodeURIComponent(account)}#all/${encodeURIComponent(threadId)}`;

/** An email that was set aside may have left the inbox since, but it still needs to be reachable. */
export function addSetAside({ items, account }: Loaded, memory: Memory): void {
  let count = items.filter((i) => i.kind === "email").length;
  for (const later of memory.later) {
    if (later.kind !== "email" || items.some((i) => i.kind === "email" && i.id === later.id)) continue;
    items.push({ ref: `e${++count}`, kind: "email", id: later.id, title: later.title, where: "set aside", text: "", date: new Date().toISOString(), url: gmailUrl(account, later.id) });
  }
}
