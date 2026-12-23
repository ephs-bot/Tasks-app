import { ReconnectError } from "./oauth";

export type InboxItem = {
  id: string;
  subject: string;
  from: string;
  receivedAt: string;
  snippet: string;
  unread: boolean;
  url: string;
};

export type Inbox = {
  account: string;
  total: number;
  unread: number;
  items: InboxItem[];
  nextPageToken?: string;
};

export type Task = {
  id: string;
  title: string;
  notes?: string;
  /** The day it is planned for, as YYYY-MM-DD. Google keeps no time of day. */
  due?: string;
  parentId?: string;
  updatedAt: string;
  url?: string;
  /** Assigned from Docs or Chat. Deleting it here would delete the original there too. */
  assigned: boolean;
};

export type TaskList = { id: string; title: string; tasks: Task[] };

export class GoogleApiError extends Error {
  constructor(
    readonly service: "Gmail" | "Google Tasks",
    readonly status: number,
    readonly reason?: string,
  ) {
    super(`${service} request failed: ${status} ${reason ?? ""}`.trim());
  }
}

export const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me/";
export const TASKS = "https://tasks.googleapis.com/tasks/v1/";

type Params = Record<string, string | string[] | undefined>;

type Request = { method?: "GET" | "POST" | "PATCH" | "DELETE"; params?: Params; body?: unknown };

export async function call<T>(accessToken: string, base: string, path: string, request: Request = {}): Promise<T> {
  const url = new URL(path, base);
  for (const [name, value] of Object.entries(request.params ?? {})) {
    for (const each of [value ?? []].flat()) url.searchParams.append(name, each);
  }
  const response = await fetch(url, {
    method: request.method ?? "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(request.body !== undefined && { "Content-Type": "application/json" }),
    },
    body: request.body === undefined ? undefined : JSON.stringify(request.body),
    cache: "no-store",
  });
  if (response.ok) return (response.status === 204 ? undefined : await response.json()) as T;
  if (response.status === 401) throw new ReconnectError("Google rejected the access token");
  const body = (await response.json().catch(() => ({}))) as {
    error?: { details?: { reason?: string }[]; errors?: { reason?: string }[] };
  };
  const reason = body.error?.details?.find((d) => d.reason)?.reason ?? body.error?.errors?.[0]?.reason;
  throw new GoogleApiError(base === GMAIL ? "Gmail" : "Google Tasks", response.status, reason);
}

export const get = <T>(accessToken: string, base: string, path: string, params: Params = {}) =>
  call<T>(accessToken, base, path, { params });

/** Runs a few requests at a time, to stay inside Google's per-user rate limits. */
async function mapLimited<T, R>(items: T[], fn: (item: T) => Promise<R>, limit = 8): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

export type GmailMessage = {
  labelIds?: string[];
  snippet?: string;
  internalDate: string;
  payload?: { headers?: { name: string; value: string }[] };
};

export const header = (message: GmailMessage, name: string) =>
  message.payload?.headers?.find((h) => h.name.toLowerCase() === name)?.value;

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
const decode = (text: string) => text.replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity]);

/** One page of inbox conversations, newest first. */
export async function readInbox(
  accessToken: string,
  { pageSize = 25, pageToken }: { pageSize?: number; pageToken?: string } = {},
): Promise<Inbox> {
  const [profile, label, page] = await Promise.all([
    get<{ emailAddress: string }>(accessToken, GMAIL, "profile"),
    get<{ threadsTotal?: number; threadsUnread?: number }>(accessToken, GMAIL, "labels/INBOX"),
    get<{ threads?: { id: string }[]; nextPageToken?: string }>(accessToken, GMAIL, "threads", {
      labelIds: "INBOX",
      maxResults: String(pageSize),
      pageToken,
    }),
  ]);

  const items = await mapLimited(page.threads ?? [], async ({ id }) => {
    const thread = await get<{ messages?: GmailMessage[] }>(accessToken, GMAIL, `threads/${id}`, {
      format: "metadata",
      metadataHeaders: ["Subject", "From"],
    });
    // An unsent draft reply is not something that was received.
    const messages = (thread.messages ?? []).filter((m) => !m.labelIds?.includes("DRAFT"));
    const latest = messages.at(-1);
    if (!latest) return null;
    return {
      id,
      subject: header(messages[0], "subject") || "(no subject)",
      from: header(latest, "from") ?? "",
      receivedAt: new Date(Number(latest.internalDate)).toISOString(),
      snippet: decode(latest.snippet ?? ""),
      unread: messages.some((m) => m.labelIds?.includes("UNREAD")),
      url: `https://mail.google.com/mail/?authuser=${encodeURIComponent(profile.emailAddress)}#all/${id}`,
    };
  });

  return {
    account: profile.emailAddress,
    total: label.threadsTotal ?? 0,
    unread: label.threadsUnread ?? 0,
    items: items.filter((item) => item !== null),
    nextPageToken: page.nextPageToken,
  };
}

async function allPages<T>(accessToken: string, path: string, params: Params): Promise<T[]> {
  const items: T[] = [];
  let pageToken: string | undefined;
  do {
    const page = await get<{ items?: T[]; nextPageToken?: string }>(accessToken, TASKS, path, {
      ...params,
      pageToken,
    });
    items.push(...(page.items ?? []));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return items;
}

type ApiTask = {
  id: string;
  title?: string;
  notes?: string;
  due?: string;
  parent?: string;
  position: string;
  updated: string;
  webViewLink?: string;
  assignmentInfo?: unknown;
};

/** Every list with its open tasks, in the order Google Tasks stores them. */
export async function readTasks(accessToken: string): Promise<TaskList[]> {
  const lists = await allPages<{ id: string; title: string }>(accessToken, "users/@me/lists", {});
  return mapLimited(lists, async ({ id, title }) => {
    const tasks = await allPages<ApiTask>(accessToken, `lists/${encodeURIComponent(id)}/tasks`, {
      maxResults: "100",
      showCompleted: "false",
      // Tasks assigned from Docs and Chat are left out unless asked for.
      showAssigned: "true",
    });
    tasks.sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0));
    return {
      id,
      title,
      tasks: tasks.map((task) => ({
        id: task.id,
        title: task.title || "(untitled)",
        notes: task.notes,
        due: task.due?.slice(0, 10),
        parentId: task.parent,
        updatedAt: task.updated,
        url: task.webViewLink,
        assigned: task.assignmentInfo !== undefined,
      })),
    };
  });
}
