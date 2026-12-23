import { call, get, GMAIL, header, TASKS, type GmailMessage } from "./google";

/** What it takes to reverse a change. */
export type Undo =
  | { kind: "archive"; threadId: string }
  | { kind: "move"; threadId: string; labelId: string; alreadyLabelled: boolean }
  | { kind: "trash"; threadId: string }
  | { kind: "add-task" | "complete-task" | "delete-task"; listId: string; taskId: string }
  | { kind: "update-task"; listId: string; taskId: string; before: TaskFields }
  | { kind: "move-task"; listId: string; taskId: string; from: { listId: string; parentId?: string } };

const threadPath = (id: string, action = "") => `threads/${encodeURIComponent(id)}${action}`;
const taskPath = (listId: string, taskId?: string) =>
  `lists/${encodeURIComponent(listId)}/tasks${taskId === undefined ? "" : `/${encodeURIComponent(taskId)}`}`;

const relabel = (token: string, threadId: string, addLabelIds: string[], removeLabelIds: string[]) =>
  call(token, GMAIL, threadPath(threadId, "/modify"), { method: "POST", body: { addLabelIds, removeLabelIds } });

const patchTask = (token: string, listId: string, taskId: string, body: object) =>
  call(token, TASKS, taskPath(listId, taskId), { method: "PATCH", body });

export type Label = { id: string; name: string };

/** The labels a person made, which are the places an email can be moved to. */
export async function readLabels(token: string): Promise<Label[]> {
  const { labels = [] } = await get<{ labels?: (Label & { type?: string })[] }>(token, GMAIL, "labels");
  return labels
    .filter((label) => label.type === "user")
    .map(({ id, name }) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function archiveThread(token: string, threadId: string): Promise<Undo> {
  await relabel(token, threadId, [], ["INBOX"]);
  return { kind: "archive", threadId };
}

export async function moveThread(token: string, threadId: string, labelId: string): Promise<Undo> {
  const { messages = [] } = await get<{ messages?: GmailMessage[] }>(token, GMAIL, threadPath(threadId), {
    format: "minimal",
  });
  // Remembered so that undo doesn't strip a label the email had before.
  const alreadyLabelled = messages.some((message) => message.labelIds?.includes(labelId));
  await relabel(token, threadId, [labelId], ["INBOX"]);
  return { kind: "move", threadId, labelId, alreadyLabelled };
}

/** Moves to Trash, which Gmail empties after 30 days. */
export async function trashThread(token: string, threadId: string): Promise<Undo> {
  await call(token, GMAIL, threadPath(threadId, "/trash"), { method: "POST" });
  return { kind: "trash", threadId };
}

const addresses = (value = "") => value.replace(/"(?:\\.|[^"\\])*"/g, "").match(/[^\s<>,;:"]+@[^\s<>,;:"]+/g) ?? [];
const oneLine = (value: string) => value.replace(/[\r\n]+/g, " ").trim();

/** Mail headers are ASCII, so other text is encoded in chunks that fit the 75-character limit. */
function encodeHeader(value: string): string {
  if (/^[\x20-\x7e]*$/.test(value)) return value;
  const words: string[] = [];
  let chunk = "";
  for (const character of value) {
    if (Buffer.byteLength(chunk + character) > 45) {
      words.push(chunk);
      chunk = "";
    }
    chunk += character;
  }
  words.push(chunk);
  return words.map((word) => `=?UTF-8?B?${Buffer.from(word).toString("base64")}?=`).join("\r\n ");
}

/** Saves a reply as a Gmail draft in the same conversation. It is never sent from here. */
export async function draftReply(token: string, threadId: string, text: string): Promise<{ to: string }> {
  const [{ emailAddress }, thread] = await Promise.all([
    get<{ emailAddress: string }>(token, GMAIL, "profile"),
    get<{ messages?: GmailMessage[] }>(token, GMAIL, threadPath(threadId), {
      format: "metadata",
      metadataHeaders: ["Subject", "From", "To", "Reply-To", "Message-ID", "References"],
    }),
  ]);
  const latest = thread.messages?.filter((message) => !message.labelIds?.includes("DRAFT")).at(-1);
  if (!latest) throw new Error("There is no message to reply to");

  // After your own message, a follow-up goes to the people you wrote to.
  const mine = addresses(header(latest, "from")).some((a) => a.toLowerCase() === emailAddress.toLowerCase());
  const to = addresses(mine ? header(latest, "to") : header(latest, "reply-to") || header(latest, "from")).join(", ");
  const subject = oneLine(header(latest, "subject") ?? "");
  const messageId = oneLine(header(latest, "message-id") ?? "");
  const references = [oneLine(header(latest, "references") ?? ""), messageId].filter(Boolean).join(" ");

  const mime = [
    ...(to ? [`To: ${to}`] : []),
    `Subject: ${encodeHeader(/^re:/i.test(subject) ? subject : `Re: ${subject}`)}`,
    ...(messageId ? [`In-Reply-To: ${messageId}`, `References: ${references.split(/\s+/).join("\r\n ")}`] : []),
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(text.replace(/\r?\n/g, "\r\n")).toString("base64").replace(/.{76}/g, "$&\r\n"),
  ].join("\r\n");

  await call(token, GMAIL, "drafts", {
    method: "POST",
    body: { message: { threadId, raw: Buffer.from(mime).toString("base64url") } },
  });
  return { to };
}

export type NewTask = { title: string; notes?: string; /** YYYY-MM-DD */ due?: string };

export async function addTask(token: string, listId: string, task: NewTask): Promise<Undo> {
  const { id } = await call<{ id: string }>(token, TASKS, taskPath(listId), {
    method: "POST",
    body: { title: task.title, notes: task.notes, due: task.due && `${task.due}T00:00:00.000Z` },
  });
  return { kind: "add-task", listId, taskId: id };
}

export async function completeTask(token: string, listId: string, taskId: string): Promise<Undo> {
  await patchTask(token, listId, taskId, { status: "completed" });
  return { kind: "complete-task", listId, taskId };
}

export async function deleteTask(token: string, listId: string, taskId: string): Promise<Undo> {
  await call(token, TASKS, taskPath(listId, taskId), { method: "DELETE" });
  return { kind: "delete-task", listId, taskId };
}

/** Leave a field out to keep it. An empty `notes` or a null `due` clears it. */
export type TaskFields = { title?: string; notes?: string; /** YYYY-MM-DD */ due?: string | null };

const toApi = ({ due, ...rest }: TaskFields) => ({
  ...rest,
  ...(due !== undefined && { due: due && `${due}T00:00:00.000Z` }),
});

export async function updateTask(token: string, listId: string, taskId: string, fields: TaskFields): Promise<Undo> {
  const current = await get<{ title?: string; notes?: string; due?: string }>(token, TASKS, taskPath(listId, taskId));
  const before: TaskFields = {
    ...(fields.title !== undefined && { title: current.title ?? "" }),
    ...(fields.notes !== undefined && { notes: current.notes ?? "" }),
    ...(fields.due !== undefined && { due: current.due?.slice(0, 10) ?? null }),
  };
  await patchTask(token, listId, taskId, toApi(fields));
  return { kind: "update-task", listId, taskId, before };
}

const relocate = (token: string, listId: string, taskId: string, destinationTasklist: string, parent?: string) =>
  call<{ id: string }>(token, TASKS, `${taskPath(listId, taskId)}/move`, {
    method: "POST",
    params: { destinationTasklist, parent },
  });

/** Moves a task to the top of another list. Undo returns it to its old list and parent, but not its old position. */
export async function moveTask(token: string, listId: string, taskId: string, toListId: string): Promise<Undo> {
  const { parent } = await get<{ parent?: string }>(token, TASKS, taskPath(listId, taskId));
  const moved = await relocate(token, listId, taskId, toListId);
  return { kind: "move-task", listId: toListId, taskId: moved.id, from: { listId, parentId: parent } };
}

export async function undo(token: string, change: Undo): Promise<void> {
  switch (change.kind) {
    case "archive":
      await relabel(token, change.threadId, ["INBOX"], []);
      break;
    case "move":
      await relabel(token, change.threadId, ["INBOX"], change.alreadyLabelled ? [] : [change.labelId]);
      break;
    case "trash":
      await call(token, GMAIL, threadPath(change.threadId, "/untrash"), { method: "POST" });
      await relabel(token, change.threadId, ["INBOX"], []);
      break;
    case "add-task":
      await deleteTask(token, change.listId, change.taskId);
      break;
    case "complete-task":
      await patchTask(token, change.listId, change.taskId, { status: "needsAction" });
      break;
    case "delete-task":
      await patchTask(token, change.listId, change.taskId, { deleted: false });
      break;
    case "update-task":
      await patchTask(token, change.listId, change.taskId, toApi(change.before));
      break;
    case "move-task":
      await relocate(token, change.listId, change.taskId, change.from.listId, change.from.parentId);
      break;
  }
}
