"use client";

import { useCallback, useEffect, useState } from "react";
import type { Everything as Data } from "@/app/api/everything/route";
import { dayIn, type Item } from "@/lib/items";
import { BACKGROUNDS, LOOK_COOKIE, lookFromWords, lookToCookie, slug, TYPEFACES, wantsLookMenu, type Look } from "@/lib/looks";
import { chooseKeys, KEYS, listenForTyping, play, SOUNDS, type Keys, type Sound } from "@/lib/sound";
import { Everything } from "./Everything";
import { Learned } from "./Learned";
import { fromItem, fromSource, Reader, type Reading } from "./Reader";
import { Scene } from "./Scene";
import { Talk } from "./Talk";
import { lastTurn, useTalk } from "./useTalk";
import { WriteLine } from "./WriteLine";

const STARTS = ["25 minutes, personal", "An hour of work", "Show me what I've forgotten", "Just explore"];
const KEYS_CHOICE = "getrdone-keys";
type Screen = "Talk" | "Everything" | "Learned";

export function Getrdone({ look: firstLook, alert }: { look: Look; alert?: string }) {
  const talk = useTalk();
  const [look, setLook] = useState(firstLook);
  const [screen, setScreen] = useState<Screen>("Talk");
  const [reading, setReading] = useState<Reading[] | null>(null);
  const [menu, setMenu] = useState<"look" | "sound" | null>(null);
  const [sound, setSound] = useState<Sound>("Quiet");
  const [keys, setKeys] = useState<Keys>("Off");
  const [typing, setTyping] = useState(false);
  const [now, setNow] = useState<Date | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [problem, setProblem] = useState<{ text: string; reconnect?: boolean } | null>(null);

  const load = useCallback(async () => {
    const response = await fetch("/api/everything").catch(() => null);
    const body = (await response?.json().catch(() => null)) as (Data & { text?: string }) | null;
    if (response?.ok && body) {
      setData(body);
      setProblem(null);
    } else if (response?.status === 401) setProblem({ text: "Google needs you to sign in again.", reconnect: true });
    else setProblem({ text: body?.text ?? "I couldn't read from Google just now." });
  }, []);

  useEffect(() => {
    // The date depends on where the person is, so it is only known in the browser.
    setNow(new Date());
    void load();
    const stopListening = listenForTyping();
    const kept = KEYS.find((name) => name === localStorage.getItem(KEYS_CHOICE));
    if (kept && kept !== "Off") void chooseKeys(kept).then((loaded) => loaded && setKeys(kept));
    return () => {
      stopListening();
      void play("Quiet");
    };
  }, [load]);

  const changeSound = (name: Sound) => {
    setSound(name);
    void play(name).then((loaded) => loaded || setSound("Quiet"));
  };

  const changeKeys = (name: Keys) => {
    setKeys(name);
    localStorage.setItem(KEYS_CHOICE, name);
    void chooseKeys(name).then((loaded) => loaded || setKeys("Off"));
  };

  const changeLook = (change: Partial<Look>) => {
    const next = { ...look, ...change };
    setLook(next);
    document.cookie = `${LOOK_COOKIE}=${lookToCookie(next)}; path=/; max-age=31536000; samesite=lax`;
  };

  const go = (next: Screen) => {
    setScreen(next);
    setReading(null);
    if (next !== "Talk") void load();
  };

  const pick = (number: number) => {
    const option = lastTurn(talk.entries)?.options[number - 1];
    if (option) void talk.ask({ text: option.label, option: number });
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
    const number = /^\d$/.test(text) ? Number(text) : options.findIndex((o) => o.label.toLowerCase() === text.toLowerCase()) + 1;
    if (options[number - 1]) return pick(number);
    void talk.ask({ text });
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
    <div className={`app bg-${slug(look.background)} f-${slug(look.typeface)} ${screen !== "Talk" || reading ? "over" : talk.entries.length ? "busy" : ""}`} onMouseMove={() => typing && setTyping(false)}>
      <Scene background={look.background} />

      {reading && <Reader items={reading} busy={talk.busy} onTalk={open} onClose={() => setReading(null)} />}

      {!reading && screen === "Talk" && talk.entries.length > 0 && <Talk talk={talk} date={date} onType={() => setTyping(true)} onSay={say} onPick={pick} onRead={(sources) => setReading(sources.map(fromSource))} />}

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
            <p>What is this page for {part === "evening" ? "tonight" : "today"}?</p>
            <WriteLine id="goal" label="Your goal for this session" placeholder="Start typing" go="Begin" busy={!talk.ready || talk.busy} onType={() => setTyping(true)} onSay={say} />
            <div className="starts">
              {STARTS.map((start) => (
                <button key={start} onClick={() => talk.ask({ text: start })}>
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
      {!reading && screen === "Everything" && data && !problem && <Everything data={data} onOpen={open} onRead={(items) => setReading(items.map(fromItem))} />}
      {screen === "Learned" && data && !problem && <Learned data={data} onMemory={(memory) => setData({ ...data, memory })} />}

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

      {menu === "sound" && (
        <section className="bar" aria-label="Sound">
          <div className="looks">
            <div>
              <h2>Background</h2>
              <div className="faces">
                {SOUNDS.map((name) => (
                  <button key={name} aria-pressed={name === sound} onClick={() => changeSound(name)}>
                    {name}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <h2>Typing</h2>
              <div className="faces">
                {KEYS.map((name) => (
                  <button key={name} aria-pressed={name === keys} onClick={() => changeKeys(name)}>
                    {name}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      <footer className={`bar${typing ? " quiet" : ""}`}>
        <nav aria-label="Main">
          {(["Talk", "Everything", "Learned"] as const).map((name) => (
            <button key={name} aria-current={name === screen ? "page" : undefined} onClick={() => go(name)}>
              {name}
            </button>
          ))}
        </nav>
        <button aria-expanded={menu === "sound"} onClick={() => setMenu(menu === "sound" ? null : "sound")}>
          {sound !== "Quiet" ? sound : keys !== "Off" ? "Keys" : "Sound off"}
        </button>
        <button aria-expanded={menu === "look"} onClick={() => setMenu(menu === "look" ? null : "look")}>
          Look
        </button>
      </footer>
    </div>
  );
}
