"use client";

import type { Source } from "@/lib/assistant/types";
import { TimeLeft, type useTimer } from "./TimeLeft";

/** Only the thing being done, for the while it takes to do it. */
export function OneThing({ source, time, busy, onDone, onClose }: { source: Source; time: ReturnType<typeof useTimer>; busy: boolean; onDone: () => void; onClose: () => void }) {
  return (
    <main>
      <div className="page one">
        <p className="small soft">{source.kind}</p>
        <h1>{source.title}</h1>
        <div className="tools">
          {source.links.map((link) => (
            <a key={link.url} href={link.url} target="_blank" rel="noreferrer">
              {link.name}
            </a>
          ))}
        </div>
        {time.left ? (
          <TimeLeft time={time} />
        ) : (
          <div className="time small soft">
            {[10, 25].map((minutes) => (
              <button key={minutes} onClick={() => time.start(minutes)}>
                Give it {minutes} minutes
              </button>
            ))}
          </div>
        )}
        <div className="after">
          <button className="mine" disabled={busy} onClick={onDone}>
            I did it
          </button>
          <button className="soft" onClick={onClose}>
            Back to the page
          </button>
        </div>
      </div>
    </main>
  );
}
