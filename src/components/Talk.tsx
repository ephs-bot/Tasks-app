"use client";

import { useEffect, useRef } from "react";
import type { Source } from "@/lib/assistant/types";
import { lastTurn, type Entry, type useTalk } from "./useTalk";
import { TimeLeft, type useTimer } from "./TimeLeft";
import { WriteLine } from "./WriteLine";

type Props = { talk: ReturnType<typeof useTalk>; date: string; onType: () => void; onSay: (text: string) => void; onPick: (number: number) => void; onRead: (sources: Source[]) => void; onStay: (source: Source) => void; time: ReturnType<typeof useTimer> };

export function Talk({ talk, date, onType, onSay, onPick, onRead, onStay, time }: Props) {
  const { entries, draft, setDraft, busy } = talk;
  const startOver = () => {
    talk.startOver();
    time.clear();
  };
  const scroller = useRef<HTMLElement>(null);
  const current = lastTurn(entries);
  const lastEntry = entries.at(-1);
  const settled = lastEntry?.who === "app" && !!lastEntry.turn;

  // New words come into view from what the person said, not from the end of the reply.
  useEffect(() => {
    const main = scroller.current;
    const newest = [...(main?.querySelectorAll(".turn") ?? [])].at(-2);
    if (!main || !newest) return;
    main.scrollTop = main.scrollHeight;
    const above = main.getBoundingClientRect().top + 44 - newest.getBoundingClientRect().top;
    if (above > 0) main.scrollTop -= above;
  }, [entries.length, settled]);

  return (
    <main ref={scroller}>
      <div className="page talk">
        <div className="dateline">
          <h1>{date}</h1>
          <button className="small" onClick={startOver}>
            New session
          </button>
        </div>
        {entries.map((entry, index) => {
          const past = index < entries.length - 2 ? " past" : "";
          if (entry.who === "me") {
            return (
              <div key={index} className={`turn columns${past}`}>
                <div className="words">
                  <p className="mine first">{entry.text}</p>
                </div>
              </div>
            );
          }
          const { turn } = entry;
          const live = turn && turn === current;
          const say = turn?.say ?? entry.say;
          return (
            <div key={index} className={`turn columns${past}`}>
              <div className="words" aria-live={index === entries.length - 1 ? "polite" : undefined} aria-busy={busy && index === entries.length - 1}>
                {entry.results.map((result, k) => (
                  <div key={k} className="result soft first">
                    <p>{result.text}</p>
                    {result.undone === true && <p>Undone.</p>}
                    {result.undone === "failed" && <p role="alert">I couldn&apos;t undo that. Check it in Google.</p>}
                    {result.undo && !result.undone && <button onClick={() => talk.undo(index, k)}>Undo</button>}
                  </div>
                ))}
                {say && <p className="first">{say}</p>}
                {entry.status && !say && <p className="soft waiting">{entry.status}…</p>}
                {turn?.draft &&
                  (live ? (
                    <div className="draft">
                      <label htmlFor="draft" className="small soft">
                        Reply to {turn.draft.to}, not sent. Edit it right here.
                      </label>
                      <textarea id="draft" rows={5} value={draft} onChange={(e) => setDraft(e.target.value)} />
                    </div>
                  ) : (
                    <p className="small soft">A draft reply to {turn.draft.to} was here.</p>
                  ))}
                {turn?.ask && <p>{turn.ask}</p>}
                {live && turn.options.length > 0 && (
                  <div className="choices">
                    {turn.options.map((option, k) => (
                      <button key={k} onClick={() => onPick(k + 1)} disabled={busy}>
                        {option.label}
                        {option.effect && <small>{option.effect}</small>}
                      </button>
                    ))}
                  </div>
                )}
                {turn?.noted.map((note, k) => (
                  <p key={k} className="small soft">
                    I wrote down: {note}
                  </p>
                ))}
                {entry.problem && (
                  <div className="result" role="alert">
                    <p>{entry.problem.text}</p>
                    {entry.problem.kind === "reconnect" ? (
                      <form action="/auth/google/start" method="post">
                        <button className="mine">Sign in again</button>
                      </form>
                    ) : entry.problem.kind === "restart" ? (
                      <button className="mine" onClick={startOver}>
                        Start a new session
                      </button>
                    ) : (
                      index === entries.length - 1 && (
                        <button className="mine" onClick={() => talk.ask(entry.retry!, true)}>
                          Try again
                        </button>
                      )
                    )}
                  </div>
                )}
              </div>
              {turn && <Margin sources={turn.sources.filter((source) => !shownLater(entries, index, source))} onRead={onRead} onStay={onStay} />}
            </div>
          );
        })}
        <WriteLine id="talk" label="Keep writing" placeholder={live(current) ? "Or say it in your own words" : "Write back"} go="Say it" busy={busy} onType={onType} onSay={onSay} />
        <TimeLeft time={time} />
      </div>
    </main>
  );
}

const live = (turn: ReturnType<typeof lastTurn>) => !!turn?.options.length;

/** An item stays beside the newest words about it only. */
const shownLater = (entries: Entry[], index: number, source: Source) =>
  entries.slice(index + 1).some((e) => e.who === "app" && e.turn?.sources.some((s) => s.item.kind === source.item.kind && s.item.id === source.item.id));

function Margin({ sources, onRead, onStay }: { sources: Source[]; onRead: (sources: Source[]) => void; onStay: (source: Source) => void }) {
  if (!sources.length) return null;
  const read = sources.length > 1 && (
    <button className="mine" onClick={() => onRead(sources)}>
      Read these on one page
    </button>
  );
  if (sources.length > 3) {
    return (
      <aside className="margin">
        <div className="source">
          <p className="soft">{sources.length} items</p>
          <ul className="many">
            {sources.map((source, k) => (
              <li key={k}>
                {source.title} <span className="soft">{source.kind.replace(/^Email from |^Google Task, /, "")}</span>
                {source.quote && <q>{source.quote}</q>}
              </li>
            ))}
          </ul>
        </div>
        {read}
      </aside>
    );
  }
  return (
    <aside className="margin">
      {sources.map((source, k) => (
        <div key={k} className="source">
          <p className="soft">{source.kind}</p>
          <p className="soft">{source.when}</p>
          <h2>{source.title}</h2>
          {source.quote ? <q>{source.quote}</q> : source.body && <p>{source.body}</p>}
          {source.links.map((link) => (
            <a key={link.url} href={link.url} target="_blank" rel="noreferrer">
              {link.name}
            </a>
          ))}
          <button onClick={() => onStay(source)}>Focus on this</button>
        </div>
      ))}
      {read}
    </aside>
  );
}
