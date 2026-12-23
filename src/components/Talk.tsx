"use client";

import { useEffect, useRef } from "react";
import type { Source, Turn } from "@/lib/assistant/types";
import { shorten } from "@/lib/items";
import { splitNames } from "@/lib/names";
import { lastTurn, type Entry, type useTalk } from "./useTalk";
import { TimeLeft, type useTimer } from "./TimeLeft";
import { WriteLine } from "./WriteLine";

type Props = { talk: ReturnType<typeof useTalk>; date: string; onType: () => void; onSay: (text: string) => void; onPick: (number: number) => void; onOpen: (source: Source, all: Source[]) => void; time: ReturnType<typeof useTimer> };

export function Talk({ talk, date, onType, onSay, onPick, onOpen, time }: Props) {
  const { entries, draft, setDraft, busy } = talk;
  const named = (text: string, turn: Turn) =>
    splitNames(text).map((part, k) => {
      const source = turn.sources.find((s) => s.ref === part.ref);
      return source ? (
        <button key={k} className="name" onClick={() => onOpen(source, turn.sources)}>
          {part.text}
        </button>
      ) : (
        part.text
      );
    });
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
    <>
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
              <div key={index} className={`turn${past}`}>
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
            <div key={index} className={`turn${past}`}>
              <div className="words" aria-live={index === entries.length - 1 ? "polite" : undefined} aria-busy={busy && index === entries.length - 1}>
                {entry.results.map((result, k) => (
                  <div key={k} className="result soft first">
                    <p>{result.text}</p>
                    {result.undone === true && <p>Undone.</p>}
                    {result.undone === "failed" && <p role="alert">I couldn&apos;t undo that. Check it in Google.</p>}
                    {result.undo && !result.undone && <button onClick={() => talk.undo(index, k)}>Undo</button>}
                  </div>
                ))}
                {turn ? <p className="first">{named(turn.say, turn)}</p> : say && <p className="first">{say}</p>}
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
                {turn?.ask && <p>{named(turn.ask, turn)}</p>}
                {turn && <Unnamed turn={turn} onOpen={onOpen} />}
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
            </div>
          );
        })}
      </div>
    </main>
    {/* Outside the part that scrolls, so that there is always a place to answer. */}
    <div className="bar dock">
        <WriteLine id="talk" label="Keep writing" placeholder={live(current) ? "Or say it in your own words" : "Write back"} go="Say it" busy={busy} onType={onType} onSay={onSay} />
        <TimeLeft time={time} />
    </div>
    </>
  );
}

const live = (turn: ReturnType<typeof lastTurn>) => !!turn?.options.length;

/** What a reply is about but doesn't name, such as four newsletters, kept to one quiet line. */
function Unnamed({ turn, onOpen }: { turn: Turn; onOpen: Props["onOpen"] }) {
  const named = new Set(splitNames(`${turn.say}\n${turn.ask ?? ""}`).flatMap((part) => part.ref ?? []));
  const rest = turn.sources.filter((source) => !named.has(source.ref));
  if (!rest.length) return null;
  return (
    <p className="small soft">
      <button className="name" onClick={() => onOpen(rest[0], turn.sources)}>
        {rest.length === 1 ? shorten(rest[0].title, 60) : `See the ${rest.length} I mean`}
      </button>
    </p>
  );
}
