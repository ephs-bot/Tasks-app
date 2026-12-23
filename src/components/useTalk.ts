"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Result, TalkEvent, TalkRequest, Turn } from "@/lib/assistant/types";

export type ShownResult = Result & { undone?: boolean | "failed" };
export type Entry =
  | { who: "me"; text: string }
  | {
      who: "app";
      results: ShownResult[];
      status?: string;
      say?: string;
      turn?: Turn;
      problem?: { kind: "reconnect" | "setup" | "restart" | "other"; text: string };
      /** What to send if the person tries again. */
      retry?: Ask;
    };
type Ask = Pick<TalkRequest, "text" | "option" | "about">;

type Saved = { entries: Entry[]; state?: string; draft: string; undone: string[]; spent?: number };
const KEY = "getrdone_session";
const EMPTY: Saved = { entries: [], draft: "", undone: [] };

/** Forgets the conversation held in this tab. */
export const clearTalk = () => sessionStorage.removeItem(KEY);

/** Holds the conversation, and keeps it across a reload of this tab. */
export function useTalk(knownInbox: () => Promise<string | undefined>) {
  const [session, setSession] = useState<Saved>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const latest = useRef(session);
  const running = useRef<AbortController | null>(null);

  const update = useCallback((change: (session: Saved) => Saved) => {
    latest.current = change(latest.current);
    setSession(latest.current);
  }, []);

  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Saved | null;
      if (saved) update(() => saved);
    } catch {
      clearTalk();
    }
    setReady(true);
    return () => running.current?.abort();
  }, [update]);

  useEffect(() => {
    if (!ready || busy) return;
    try {
      if (session.entries.length) sessionStorage.setItem(KEY, JSON.stringify(session));
      else clearTalk();
    } catch {
      // The tab's storage is full. The conversation still works, but a reload would lose it.
      clearTalk();
    }
  }, [session, ready, busy]);

  type AppEntry = Extract<Entry, { who: "app" }>;
  const patchLast = useCallback(
    (change: (entry: AppEntry) => AppEntry) =>
      update((s) => ({ ...s, entries: s.entries.map((e, i) => (i === s.entries.length - 1 && e.who === "app" ? change(e) : e)) })),
    [update],
  );

  const ask = useCallback(
    async (what: Ask, again = false) => {
      if (running.current) return;
      const controller = (running.current = new AbortController());
      setBusy(true);
      const { state, draft, undone, entries } = latest.current;
      const last = entries.at(-1);
      const hasDraft = !!lastTurn(entries)?.draft;
      const fresh: Entry = { who: "app", results: [], status: state ? "Thinking" : "Reading your inbox and tasks" };
      update((s) => ({
        ...s,
        entries: again && last?.who === "app" ? [...s.entries.slice(0, -1), { ...fresh, results: last.results }] : [...s.entries, { who: "me", text: what.text }, fresh],
      }));

      const fail = (kind: "reconnect" | "setup" | "restart" | "other", text: string) =>
        patchLast((e) => ({
          ...e,
          status: undefined,
          say: undefined,
          problem: { kind, text },
          // A picked option may already have been carried out, so it must not be picked twice.
          retry: e.results.length ? { text: "Go on from here." } : what,
        }));

      try {
        const known = !state || what.about ? await knownInbox() : undefined;
        if (controller.signal.aborted) return;
        const body: TalkRequest = {
          ...what,
          known,
          state,
          draft: hasDraft ? draft : undefined,
          undone: undone.length ? undone : undefined,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        };
        const response = await fetch("/api/talk", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        if (response.status === 401) return fail("reconnect", "Google needs you to sign in again.");
        if (response.status === 413) return fail("restart", "This page has grown too long. Please start a new session, and I'll pick up from here.");
        if (!response.ok || !response.body) return fail("other", "Something went wrong on my side. Try again in a moment.");

        let finished = false;
        const handle = (event: TalkEvent) => {
          switch (event.type) {
            case "status":
              return patchLast((e) => ({ ...e, status: event.text }));
            case "result":
              return patchLast((e) => ({ ...e, results: [...e.results, event.result] }));
            case "say":
              return patchLast((e) => ({ ...e, say: event.text }));
            case "turn":
              finished = true;
              patchLast((e) => ({ ...e, turn: event.turn, say: undefined, status: undefined }));
              return update((s) => ({ ...s, draft: event.turn.draft?.text ?? "", undone: [] }));
            case "state":
              return update((s) => ({ ...s, state: event.state, spent: event.spent }));
            case "problem":
              finished = true;
              return fail(event.problem, event.text);
          }
        };
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        let rest = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          const lines = (rest + value).split("\n");
          rest = lines.pop()!;
          for (const line of lines) if (line) handle(JSON.parse(line) as TalkEvent);
        }
        if (!finished) fail("other", "The connection dropped before I finished. Try again?");
      } catch {
        if (!controller.signal.aborted) fail("other", "The connection dropped before I finished. Try again?");
      } finally {
        if (running.current === controller) {
          running.current = null;
          setBusy(false);
        }
      }
    },
    [patchLast, update, knownInbox],
  );

  const undo = useCallback(
    async (entryIndex: number, resultIndex: number) => {
      const entry = latest.current.entries[entryIndex];
      const result = entry?.who === "app" ? entry.results[resultIndex] : undefined;
      if (!result?.undo) return;
      const response = await fetch("/api/undo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ undo: result.undo }),
      }).catch(() => null);
      const undone = response?.ok ? true : ("failed" as const);
      update((s) => ({
        ...s,
        undone: undone === true ? [...s.undone, result.text] : s.undone,
        entries: s.entries.map((e, i) =>
          i === entryIndex && e.who === "app" ? { ...e, results: e.results.map((r, k) => (k === resultIndex ? { ...r, undone } : r)) } : e,
        ),
      }));
    },
    [update],
  );

  const startOver = useCallback(() => {
    running.current?.abort();
    running.current = null;
    setBusy(false);
    update(() => EMPTY);
  }, [update]);

  return {
    entries: session.entries,
    draft: session.draft,
    /** What this session has cost, in dollars. */
    spent: session.spent ?? 0,
    setDraft: useCallback((draft: string) => update((s) => ({ ...s, draft })), [update]),
    /** Adds something to the page without involving the assistant. */
    note: useCallback((me: string, app: string) => update((s) => ({ ...s, entries: [...s.entries, { who: "me", text: me }, { who: "app", results: [{ text: app }] }] })), [update]),
    busy,
    ready,
    ask,
    undo,
    startOver,
  };
}

/** The last full reply, whose options and draft are the ones that count. */
export function lastTurn(entries: Entry[]): Turn | undefined {
  const entry = entries.findLast((e) => e.who === "app" && e.turn);
  return entry?.who === "app" ? entry.turn : undefined;
}
