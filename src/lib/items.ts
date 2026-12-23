import type { InboxItem, TaskList } from "./google";

/** One email conversation or task, in the shape both the screens and the assistant use. */
export type Item = {
  /** A short name for this session, such as e3 or t12. Real ids stay on the server side. */
  ref: string;
  kind: "email" | "task";
  id: string;
  title: string;
  /** Who an email is from, or which list a task is in. */
  where: string;
  /** Email snippet or task notes. */
  text: string;
  /** Arrival of the latest message, or the last edit of a task. */
  date: string;
  due?: string;
  unread?: boolean;
  /** An email found outside the inbox. */
  archived?: boolean;
  listId?: string;
  assigned?: boolean;
  /** The task this one is a step of. */
  under?: string;
  /** Opens it in Gmail or Google Tasks. */
  url?: string;
  /** The first web address in a task. */
  link?: string;
};

const WORK_HOSTS: [RegExp, string][] = [
  [/(^|\.)sharepoint\.com$/, "SharePoint"],
  [/(^|\.)slack\.com$/, "Slack"],
  [/(^|\.)(office|office365|microsoft365|teams\.microsoft)\.com$/, "Microsoft 365"],
  [/(^|\.)atlassian\.net$/, "Atlassian"],
];

const hostOf = (link?: string) => (link && URL.canParse(link) ? new URL(link).hostname.toLowerCase() : "");

/** The work system a link belongs to, which may not open away from work. */
export const workPlace = (item: Pick<Item, "link">): string | undefined =>
  WORK_HOSTS.find(([host]) => host.test(hostOf(item.link)))?.[1];

const NOT_READING = /(^|\.)(google\.com|goo\.gl|zoom\.us|github\.com|amazon\.[a-z.]+)$/;

/** A task that is mostly a saved link: something to read or watch rather than do. */
export function isReading(item: Pick<Item, "kind" | "title" | "text" | "link" | "assigned">): boolean {
  if (item.kind !== "task" || !item.link || item.assigned || workPlace(item)) return false;
  if (NOT_READING.test(hostOf(item.link))) return false;
  const besideLink = `${item.text}`.replace(/https?:\/\/\S+/g, "").trim();
  return besideLink.length < 200;
}

export const shorten = (text: string, length: number) => (text.length > length ? `${text.slice(0, length - 1).trimEnd()}…` : text);
const firstLink = (text: string) => text.match(/https?:\/\/[^\s<>"')\]]+/)?.[0].replace(/[.,;:!?]+$/, "");
const senderName = (from: string) => from.replace(/\s*<[^>]*>\s*$/, "").replace(/^"(.*)"$/, "$1") || from;

export function emailItems(items: InboxItem[], startAt = 1): Item[] {
  return items.map((email, index) => ({
    ref: `e${startAt + index}`,
    kind: "email",
    id: email.id,
    title: email.subject,
    where: senderName(email.from),
    text: shorten(email.snippet, 280),
    date: email.receivedAt,
    unread: email.unread,
    archived: !email.inInbox,
    url: email.url,
  }));
}

export function taskItems(lists: TaskList[]): Item[] {
  let count = 0;
  return lists.flatMap((list) =>
    list.tasks.map((task) => ({
      ref: `t${++count}`,
      kind: "task" as const,
      id: task.id,
      title: task.title,
      where: list.title,
      text: shorten(task.notes ?? "", 4000),
      date: task.updatedAt,
      due: task.due,
      listId: list.id,
      assigned: task.assigned,
      under: list.tasks.find((t) => t.id === task.parentId)?.title,
      url: task.url,
      link: firstLink(`${task.title}\n${task.notes ?? ""}`),
    })),
  );
}

/** YYYY-MM-DD in the person's own time zone. */
export const dayIn = (timeZone: string, date = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(date);

/** "today", "Monday" within the coming or past week, otherwise "October 2" with the year when it differs. */
export function sayDay(day: string, today: string): string {
  const at = (value: string) => Date.parse(`${value}T12:00:00Z`);
  const days = Math.round((at(day) - at(today)) / 86_400_000);
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  const show = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...options }).format(at(day));
  if (Math.abs(days) < 7) return days < 0 ? `last ${show({ weekday: "long" })}` : show({ weekday: "long" });
  return show({ month: "long", day: "numeric", ...(day.slice(0, 4) !== today.slice(0, 4) && { year: "numeric" }) });
}

/** The same for something that has already happened, where "Monday" can only mean the last one. */
export const sayPast = (day: string, today: string) => sayDay(day, today).replace(/^last /, "");
export const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

export type Filter = "All" | "Inbox" | "Tasks" | "Reading";
export type Group = { name: string; items: Item[] };

/** Everything, sorted into a few plain groups. */
export function groupItems(items: Item[], filter: Filter, find: string, today: string): Group[] {
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const groups = new Map<string, Item[]>();
  const put = (name: string, item: Item) => groups.set(name, [...(groups.get(name) ?? []), item]);
  for (const name of ["Due", "Inbox", "When you're at work"]) groups.set(name, []);
  for (const item of items) {
    const reading = isReading(item);
    if (filter === "Inbox" && item.kind !== "email") continue;
    if (filter === "Tasks" && (item.kind !== "task" || reading)) continue;
    if (filter === "Reading" && !reading) continue;
    const haystack = `${item.title} ${item.where} ${item.text}`.toLowerCase();
    if (!words.every((word) => haystack.includes(word))) continue;
    if (item.kind === "email") put("Inbox", item);
    else if (item.due && item.due <= today) put("Due", item);
    else if (reading) put("To read", item);
    else if (workPlace(item)) put("When you're at work", item);
    else put(item.where, item);
  }
  const reading = groups.get("To read");
  if (reading) {
    groups.delete("To read");
    groups.set("To read", reading);
  }
  return [...groups].filter(([, list]) => list.length).map(([name, list]) => ({ name, items: list }));
}
