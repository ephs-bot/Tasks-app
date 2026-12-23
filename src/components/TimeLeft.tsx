"use client";

import { useEffect, useState } from "react";
import { sayLeft, startTimer, type Timer } from "@/lib/timer";

const KEY = "getrdone_timer";

/** Keeps the time given to a session, across a reload of this tab. */
export function useTimer(onEnd: () => void) {
  const [timer, setTimer] = useState<Timer | null>(null);
  const [now, setNow] = useState(0);

  const change = (next: Timer | null) => {
    setTimer(next);
    setNow(Date.now());
    if (next) sessionStorage.setItem(KEY, JSON.stringify(next));
    else sessionStorage.removeItem(KEY);
  };

  useEffect(() => {
    const kept = sessionStorage.getItem(KEY);
    if (!kept) return;
    setTimer(JSON.parse(kept) as Timer);
    setNow(Date.now());
  }, []);

  const running = !!timer && timer.ends > now;
  useEffect(() => {
    if (!timer || !running) return;
    const tick = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= timer.ends) onEnd();
    }, 1000);
    return () => clearInterval(tick);
  }, [timer, running, onEnd]);

  return { left: timer && sayLeft(timer, now), running, start: (minutes: number) => change(startTimer(minutes)), clear: () => change(null) };
}

export function TimeLeft({ time }: { time: ReturnType<typeof useTimer> }) {
  if (!time.left) return null;
  return (
    <div className="time small soft">
      <span role={time.running ? undefined : "status"}>{time.left}</span>
      {time.running ? (
        <button onClick={time.clear}>Stop the clock</button>
      ) : (
        <>
          <button onClick={() => time.start(5)}>5 more minutes</button>
          <button onClick={time.clear}>That&apos;s fine</button>
        </>
      )}
    </div>
  );
}
