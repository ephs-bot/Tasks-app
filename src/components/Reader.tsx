"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ReadEmail } from "@/app/api/read/route";
import type { Source } from "@/lib/assistant/types";
import { dayIn, sayPast, type Item } from "@/lib/items";

/** Something to read, from the conversation or from Everything. */
export type Reading = { kind: "email" | "task"; id: string; title: string; from: string; body: string; quote?: string; links: { name: string; url: string }[] };

const web = (url?: string) => !!url && /^https?:\/\//.test(url);

export const fromSource = (source: Source): Reading => ({
  ...source.item,
  title: source.title,
  from: `${source.kind}, ${source.when}`,
  body: source.body,
  quote: source.quote,
  links: source.links,
});

export function fromItem(item: Item): Reading {
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  const day = sayPast(dayIn(timeZone, new Date(item.date)), dayIn(timeZone));
  const links = [
    { name: "Open the page", url: item.link },
    { name: item.kind === "email" ? "Open in Gmail" : "Open in Google Tasks", url: item.url },
  ];
  return {
    kind: item.kind,
    id: item.id,
    title: item.title,
    from: item.kind === "email" ? `Email from ${item.where}, ${day}` : `Google Task, ${item.where}, last touched ${day}`,
    body: item.text,
    links: links.filter((link): link is { name: string; url: string } => web(link.url)),
  };
}

const AT_ONCE = 5;

/** One email or task, or several laid out one after another to scroll through. `all` is the group an opened one belongs to. */
export function Reader({ items, all, busy, onTalk, onFocus, onAll, onClose }: { items: Reading[]; all?: Reading[]; busy: boolean; onTalk: (item: Reading) => void; onFocus: (item: Reading) => void; onAll: () => void; onClose: () => void }) {
  const [shown, setShown] = useState(AT_ONCE);
  const [emails, setEmails] = useState<Record<string, ReadEmail>>({});
  const [problem, setProblem] = useState<"reconnect" | "other" | null>(null);
  const asked = useRef(new Set<string>());
  const end = useRef<HTMLParagraphElement>(null);

  const load = useCallback(async () => {
    const ids = items.slice(0, shown).flatMap((i) => (i.kind === "email" && !asked.current.has(i.id) ? [i.id] : [])).slice(0, AT_ONCE);
    if (!ids.length) return;
    ids.forEach((id) => asked.current.add(id));
    const response = await fetch("/api/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids }) }).catch(() => null);
    const body = response?.ok ? ((await response.json().catch(() => null)) as { emails: ReadEmail[] } | null) : null;
    if (!body) {
      ids.forEach((id) => asked.current.delete(id));
      return setProblem(response?.status === 401 ? "reconnect" : "other");
    }
    setProblem(null);
    setEmails((known) => ({ ...known, ...Object.fromEntries(body.emails.map((e) => [e.id, e])) }));
  }, [items, shown]);

  useEffect(() => void load(), [load]);

  // The next few arrive as the end comes near.
  useEffect(() => {
    if (!end.current || shown >= items.length) return;
    const watcher = new IntersectionObserver(([entry]) => entry.isIntersecting && setShown((n) => n + AT_ONCE), { rootMargin: "300px" });
    watcher.observe(end.current);
    return () => watcher.disconnect();
  }, [shown, items.length, emails]);

  return (
    <main>
      <div className="page reader">
        <button className="mine" onClick={onClose}>
          Back{all && " to the conversation"}
        </button>
        {!all && <h1>{items.length} to read</h1>}
        {items.slice(0, shown).map((item) => {
          const email = emails[item.id];
          const text = item.kind === "task" ? item.body : email?.failed ? item.body : email?.text;
          return (
            <article key={`${item.kind}-${item.id}`}>
              <p className="small soft">{item.from}</p>
              <h2>{item.title}</h2>
              {item.quote && <q>{item.quote}</q>}
              {item.kind === "email" && !email && !problem ? <p className="soft waiting">Opening…</p> : <p className="body">{text}</p>}
              {email?.failed && <p className="small soft">I couldn&apos;t open this one in full. This is how it starts.</p>}
              {!!email?.attachments.length && <p className="small soft">Attached: {email.attachments.join(", ")}</p>}
              {!!email?.earlier && <p className="small soft">{email.earlier === 1 ? "One earlier message is" : `${email.earlier} earlier messages are`} in Gmail.</p>}
              <div className="tools">
                {!all && (
                  <button className="mine" disabled={busy} onClick={() => onTalk(item)}>
                    Talk about this
                  </button>
                )}
                <button onClick={() => onFocus(item)}>Focus on this</button>
                {item.links.map((link) => (
                  <a key={link.url} href={link.url} target="_blank" rel="noreferrer">
                    {link.name}
                  </a>
                ))}
              </div>
            </article>
          );
        })}
        {problem && (
          <div className="result" role="alert">
            <p>{problem === "reconnect" ? "Google needs you to sign in again." : "I couldn't read from Google just now."}</p>
            {problem === "reconnect" ? (
              <form action="/auth/google/start" method="post">
                <button className="mine">Sign in again</button>
              </form>
            ) : (
              <button className="mine" onClick={load}>
                Try again
              </button>
            )}
          </div>
        )}
        {all ? (
          all.length > 1 &&
          items.length === 1 && (
            <button className="mine group" onClick={onAll}>
              Read all {all.length} on one page
            </button>
          )
        ) : (
          <p ref={end} className="small soft group">
            {shown < items.length ? "More below…" : "That's all of them."}
          </p>
        )}
      </div>
    </main>
  );
}
