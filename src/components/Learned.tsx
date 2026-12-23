"use client";

import { useState } from "react";
import type { Everything } from "@/app/api/everything/route";
import { capital, dayIn, sayDay } from "@/lib/items";
import type { Fact, Memory } from "@/lib/memory/memory";
import { clearTalk } from "./useTalk";

export function Learned({ data, spent, onMemory }: { data: Everything; spent: number; onMemory: (memory: Memory) => void }) {
  const { memory } = data;
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [forgotten, setForgotten] = useState<{ fact: Fact; at: number }[]>([]);
  const [failed, setFailed] = useState(false);
  const today = dayIn(Intl.DateTimeFormat().resolvedOptions().timeZone);

  async function change(body: object): Promise<boolean> {
    const response = await fetch("/api/memory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    setFailed(!response?.ok);
    if (!response?.ok) return false;
    onMemory(((await response.json()) as { memory: Memory }).memory);
    return true;
  }

  // A forgotten note stays in its place, crossed out, until the person leaves this page.
  const shown: { fact: Fact; gone: boolean }[] = memory.facts.map((fact) => ({ fact, gone: false }));
  for (const { fact, at } of [...forgotten].sort((a, b) => a.at - b.at)) {
    if (!memory.facts.some((f) => f.id === fact.id)) shown.splice(at, 0, { fact, gone: true });
  }

  return (
    <main>
      <div className="page columns learned">
        <div>
          <h1>What I&apos;ve learned about how you work</h1>
          {failed && <p role="alert">I couldn&apos;t save that. Try again in a moment.</p>}
          {data.memoryFailed && <p role="alert">I can&apos;t reach my notes in Google Drive right now, so they aren&apos;t shown.</p>}
          {!data.memoryFailed && !shown.length && <p>Nothing yet. As we talk, I&apos;ll write down what helps me here, and you can correct any of it.</p>}
          {shown.map(({ fact, gone }, index) => {
            const edit = editing?.id === fact.id ? editing : null;
            return (
              <div key={fact.id} className={`fact${gone ? " gone" : ""}`}>
                {edit ? (
                  <textarea aria-label="Correct this" rows={3} autoFocus value={edit.text} onChange={(e) => setEditing({ id: fact.id, text: e.target.value })} />
                ) : (
                  <p>{fact.text}</p>
                )}
                <div className="tools">
                  <span>{fact.from}</span>
                  {edit ? (
                    <>
                      <button onClick={() => setEditing(null)}>Cancel</button>
                      <button
                        disabled={!edit.text.trim()}
                        onClick={async () => {
                          if (await change({ do: "correct", id: fact.id, text: edit.text })) setEditing(null);
                        }}
                      >
                        Save
                      </button>
                    </>
                  ) : gone ? (
                    <button
                      onClick={async () => {
                        if (await change({ do: "bring_back", fact })) setForgotten((all) => all.filter((f) => f.fact.id !== fact.id));
                      }}
                    >
                      Bring back
                    </button>
                  ) : (
                    <>
                      <button onClick={() => setEditing({ id: fact.id, text: fact.text })}>Correct</button>
                      <button
                        onClick={async () => {
                          if (await change({ do: "forget", id: fact.id })) setForgotten((all) => [...all, { fact, at: index }]);
                        }}
                      >
                        Forget
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <aside className="margin">
          {memory.later.length > 0 && (
            <div className="source">
              <p className="soft">Coming back later</p>
              {memory.later.map((later) => (
                <div key={later.kind + later.id} className="fact">
                  <h2>{later.title}</h2>
                  <p>{later.why}</p>
                  <div className="tools">
                    <span>{later.until <= today ? "Ready now" : capital(sayDay(later.until, today))}</span>
                    <button onClick={() => change({ do: "drop_later", kind: later.kind, id: later.id })}>Don&apos;t remind me</button>
                  </div>
                </div>
              ))}
            </div>
          )}
          {memory.ideas.length > 0 && (
            <div className="source">
              <p className="soft">Ideas you kept</p>
              {memory.ideas.map((idea) => (
                <div key={idea.id} className="fact">
                  <p>{idea.text}</p>
                  <div className="tools">
                    <span>{idea.from}</span>
                    <button onClick={() => change({ do: "drop_idea", id: idea.id })}>Remove</button>
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="source">
            <p>These notes live in a private folder in your Google Drive. Your emails and tasks stay in Google.</p>
            {spent > 0 && <p>This session has used about ${Math.max(0.01, spent).toFixed(2)} of Claude.</p>}
            <form action="/auth/disconnect" method="post" onSubmit={clearTalk}>
              <button>Disconnect Google</button>
            </form>
          </div>
        </aside>
      </div>
    </main>
  );
}
