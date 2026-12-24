"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Everything as Data } from "@/app/api/everything/route";
import { dayIn, type Item } from "@/lib/items";
import { BACKGROUNDS, LOOK_COOKIE, lookFromWords, lookToCookie, slug, TYPEFACES, wantsLookMenu, type Look } from "@/lib/looks";
import { ringOnce } from "@/lib/sound";
import { minutesFromWords } from "@/lib/timer";
import { useShownHeight } from "./useShownHeight";
import { Everything } from "./Everything";
import { Learned } from "./Learned";
import { fromItem, fromSource, Reader, type Reading } from "./Reader";
import { OneThing } from "./OneThing";
import { Scene } from "./Scene";
import { soundName, SoundPanel, useSound } from "./SoundPanel";
import { Talk } from "./Talk";
import { useTimer } from "./TimeLeft";
import { lastTurn, useTalk } from "./useTalk";
import { WriteLine } from "./WriteLine";

const STARTS = ["25 minutes, personal", "An hour of work", "Show me what I've forgotten", "Just explore"];
type Screen = "Talk" | "Everything" | "Learned";

export function Getrdone({ look: firstLook, alert }: { look: Look; alert?: string }) {
  /** What the last load learned of the inbox, and the load under way. A conversation waits for it rather than reading everything twice. */
  const known = useRef<string>(undefined);
  const loading = useRef<Promise<void>>(undefined);
  const talk = useTalk(
    useCallback(async () => {
      await loading.current;
      return known.current;
    }, []),
  );
  const [look, setLook] = useState(firstLook);
  const app = useShownHeight(look.background);
  const [screen, setScreen] = useState<Screen>("Talk");
  const [reading, setReading] = useState<{ items: Reading[]; all?: Reading[] } | null>(null);
  const [menu, setMenu] = useState<"look" | "sound" | null>(null);
  const [staying, setStaying] = useState<Reading | null>(null);
  const sound = useSound();
  const time = useTimer(ringOnce);
  const [typing, setTyping] = useState(false);
  const [now, setNow] = useState<Date | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [problem, setProblem] = useState<{ text: string; reconnect?: boolean } | null>(null);

  const readAll = useCallback(async () => {
    const response = await fetch("/api/everything", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ known: known.current }) }).catch(() => null);
    const body = (await response?.json().catch(() => null)) as (Data & { text?: string }) | null;
    if (response?.ok && body) {
      known.current = body.known;
      setData(body);
      setProblem(null);
    } else if (response?.status === 401) setProblem({ text: "Google needs you to sign in again.", reconnect: true });
    else setProblem({ text: body?.text ?? "I couldn't read from Google just now." });
  }, []);
  const load = useCallback(() => (loading.current = (loading.current ?? Promise.resolve()).then(readAll)), [readAll]);

  useEffect(() => {
    // The date depends on where the person is, so it is only known in the browser.
    setNow(new Date());
    void load();
  }, [load]);

  const changeLook = (change: Partial<Look>) => {
    const next = { ...look, ...change };
    setLook(next);
    document.cookie = `${LOOK_COOKIE}=${lookToCookie(next)}; path=/; max-age=31536000; samesite=lax`;
  };

  const go = (next: Screen) => {
    setScreen(next);
    setReading(null);
    setStaying(null);
    if (next !== "Talk") void load();
  };

  const pick = (number: number) => {
    const option = lastTurn(talk.entries)?.options[number - 1];
    if (option) void talk.ask({ text: option.label, option: number });
  };

  /** The first words say what the session is for, and often how long it may take. */
  const ask = (text: string) => {
    const minutes = talk.entries.length ? null : minutesFromWords(text);
    if (minutes) time.start(minutes);
    void talk.ask({ text });
  };

  const say = (text: string) => {
    setTyping(false);
    const change = lookFromWords(text);
    if (change) {
      changeLook(change);
      if (talk.entries.length) talk.note(text, `Changed to ${Object.values(change).join(", ")}.`);
      return;
    }
    if (wantsLookMenu(text)) return setMenu("look");
    const options = lastTurn(talk.entries)?.options ?? [];
    const number = options.findIndex((o) => o.label.toLowerCase() === text.toLowerCase()) + 1;
    if (options[number - 1]) return pick(number);
    ask(text);
  };

  const open = (item: Pick<Item, "kind" | "id" | "title">) => {
    setScreen("Talk");
    setReading(null);
    void talk.ask({ text: `Let's talk about “${item.title}”`, about: { kind: item.kind, id: item.id } });
  };

  const date = now ? new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric" }).format(now) : "\u00a0";
  const hour = now?.getHours() ?? 12;
  const part = hour < 5 || hour >= 17 ? "evening" : hour < 12 ? "morning" : "afternoon";
  const today = now ? dayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, now) : "";
  const back = data?.memory.later.filter((l) => l.until <= today) ?? [];

  const trouble = problem && (
    <div className="result" role="alert">
      <p>{problem.text}</p>
      {problem.reconnect ? (
        <form action="/auth/google/start" method="post">
          <button className="mine">Sign in again</button>
        </form>
      ) : (
        <button className="mine" onClick={load}>
          Try again
        </button>
      )}
    </div>
  );

  return (
    <div ref={app} className={`app bg-${slug(look.background)} f-${slug(look.typeface)} ${screen !== "Talk" || reading || staying ? "over" : talk.entries.length ? "busy" : ""}`} onMouseMove={() => typing && setTyping(false)}>
      <Scene background={look.background} />

      {reading && (
        <Reader
          key={reading.items.length}
          items={reading.items}
          all={reading.all}
          busy={talk.busy}
          onTalk={open}
          onFocus={(item) => {
            setReading(null);
            setStaying(item);
          }}
          onAll={() => setReading({ items: reading.all!, all: reading.all })}
          onClose={() => setReading(null)}
        />
      )}

      {staying && (
        <OneThing
          source={staying}
          time={time}
          busy={talk.busy}
          onClose={() => setStaying(null)}
          onDone={() => {
            setStaying(null);
            setScreen("Talk");
            void talk.ask({ text: `I did “${staying.title}”`, about: { kind: staying.kind, id: staying.id } });
          }}
        />
      )}

      {!reading && !staying && screen === "Talk" && talk.entries.length > 0 && <Talk talk={talk} date={date} onType={() => setTyping(true)} onSay={say} onPick={pick} onOpen={(source, all) => setReading({ items: [fromSource(source)], all: all.map(fromSource) })} time={time} />}

      {screen === "Talk" && talk.entries.length === 0 && (
        <main>
          <div className="page arrive">
            <h1>{date}</h1>
            {alert && <p role="alert">{alert}</p>}
            {trouble}
            <p>
              Good {part}.{data?.memory.last && ` ${data.memory.last.note}`}
              {back.length > 0 && ` ${back.length === 1 ? `“${back[0].title}” is` : `${back.length} things you set aside are`} back today.`}
            </p>
            <p>What would you like to do {part === "evening" ? "tonight" : "today"}?</p>
            <WriteLine id="goal" label="Your goal for this session" placeholder="Say it in your own words" go="Begin" busy={!talk.ready || talk.busy} onType={() => setTyping(true)} onSay={say} />
            <div className="starts choices">
              {STARTS.map((start) => (
                <button key={start} onClick={() => ask(start)}>
                  {start}
                </button>
              ))}
            </div>
          </div>
        </main>
      )}

      {!reading && screen !== "Talk" && (!data || problem) && (
        <main>
          <div className="page">
            <h1>{screen}</h1>
            {trouble || <p className="soft waiting">Reading your inbox and tasks…</p>}
          </div>
        </main>
      )}
      {!reading && !staying && screen === "Everything" && data && !problem && <Everything data={data} onOpen={open} onRead={(items) => setReading({ items: items.map(fromItem) })} />}
      {screen === "Learned" && data && !problem && <Learned data={data} spent={talk.spent} onMemory={(memory) => setData({ ...data, memory })} />}

      {menu === "look" && (
        <section className="bar" aria-label="Look">
          <div className="looks">
            <div>
              <h2>Background</h2>
              <div className="swatches">
                {BACKGROUNDS.map((name) => (
                  <button key={name} aria-pressed={name === look.background} onClick={() => changeLook({ background: name })}>
                    <i className={`sw-${slug(name)}`} />
                    <span>{name}</span>
                  </button>
                ))}
              </div>
            </div>
            <div>
              <h2>Typeface</h2>
              <div className="faces">
                {TYPEFACES.map((name) => (
                  <button key={name} className={`f-${slug(name)}`} aria-pressed={name === look.typeface} onClick={() => changeLook({ typeface: name })}>
                    {name}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {menu === "sound" && <SoundPanel sound={sound} />}

      <footer className={`bar${typing || (staying && !menu) ? " quiet" : ""}`}>
        <nav aria-label="Main">
          {(["Talk", "Everything", "Learned"] as const).map((name) => (
            <button key={name} aria-current={name === screen ? "page" : undefined} onClick={() => go(name)}>
              {name}
            </button>
          ))}
        </nav>
        <button aria-expanded={menu === "sound"} onClick={() => setMenu(menu === "sound" ? null : "sound")}>
          {soundName(sound)}
        </button>
        <button aria-expanded={menu === "look"} onClick={() => setMenu(menu === "look" ? null : "look")}>
          Look
        </button>
      </footer>
    </div>
  );
}
