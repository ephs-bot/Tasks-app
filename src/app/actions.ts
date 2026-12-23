"use server";

import { redirect } from "next/navigation";
import * as changes from "@/lib/changes";
import { getConfig } from "@/lib/config";
import { getAccessToken, ReconnectError } from "@/lib/oauth";
import { getNotice, getRefreshToken, saveNotice, type Notice } from "@/lib/session";

function field(form: FormData, name: string): string {
  const value = form.get(name);
  if (typeof value !== "string" || !value.trim()) throw new Error(`Missing ${name}`);
  return value.trim();
}

/** Runs one change, then reloads the page with a note of what happened. */
async function run(change: (token: string) => Promise<Notice>): Promise<never> {
  const config = getConfig();
  const refreshToken = await getRefreshToken(config);
  if (!refreshToken) redirect("/");
  let notice: Notice;
  try {
    notice = await change(await getAccessToken(config, refreshToken));
  } catch (error) {
    console.error("Change failed:", error instanceof Error ? error.message : error);
    notice = {
      text: error instanceof ReconnectError ? "Nothing changed. Sign in again first." : "That didn't work. Check Google before trying again.",
    };
  }
  await saveNotice(config, notice);
  redirect("/");
}

export const archive = async (form: FormData) =>
  run(async (token) => ({ text: "Archived.", undo: await changes.archiveThread(token, field(form, "threadId")) }));

export const move = async (form: FormData) =>
  run(async (token) => ({
    text: "Moved out of the inbox.",
    undo: await changes.moveThread(token, field(form, "threadId"), field(form, "labelId")),
  }));

export const trash = async (form: FormData) =>
  run(async (token) => ({ text: "Moved to Trash.", undo: await changes.trashThread(token, field(form, "threadId")) }));

export const draft = async (form: FormData) =>
  run(async (token) => {
    const { to } = await changes.draftReply(token, field(form, "threadId"), field(form, "text"));
    return { text: `Draft to ${to || "nobody yet"} saved in Gmail. It has not been sent.` };
  });

export const add = async (form: FormData) =>
  run(async (token) => {
    const due = form.get("due");
    return {
      text: "Task added.",
      undo: await changes.addTask(token, field(form, "listId"), {
        title: field(form, "title"),
        due: typeof due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : undefined,
      }),
    };
  });

export const complete = async (form: FormData) =>
  run(async (token) => ({
    text: "Task completed.",
    undo: await changes.completeTask(token, field(form, "listId"), field(form, "taskId")),
  }));

export const remove = async (form: FormData) =>
  run(async (token) => ({
    text: "Task deleted.",
    undo: await changes.deleteTask(token, field(form, "listId"), field(form, "taskId")),
  }));

export const undoLast = async () =>
  run(async (token) => {
    const notice = await getNotice(getConfig());
    if (!notice?.undo) return { text: "There is nothing to undo." };
    await changes.undo(token, notice.undo);
    return { text: "Undone." };
  });
