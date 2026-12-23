/** The time a session was given. `asked` is in minutes, `ends` in milliseconds since 1970. */
export type Timer = { asked: number; ends: number };

const COUNTS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, five: 5, ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40, "forty-five": 45 };
const COUNT = `\\d+(?:\\.\\d+)?|${Object.keys(COUNTS).join("|")}`;
const count = (word: string) => COUNTS[word] ?? Number(word);

/** Finds a length of time in what a session is for, such as "25 minutes, personal" or "half an hour of work". */
export function minutesFromWords(text: string): number | null {
  const words = text.toLowerCase();
  const half = /\bhalf an hour\b|\bhalf hour\b/.test(words);
  const hours = !half && words.match(new RegExp(`(?<![\\w.])(${COUNT})(?: |-)?(?:hours?|hrs?)\\b( and a half)?`));
  const minutes = words.match(new RegExp(`(?<![\\w.])(${COUNT})(?: |-)?(?:minutes?|mins?)\\b`));
  const total = Math.round((half ? 30 : 0) + (hours ? count(hours[1]) * 60 + (hours[2] ? 30 : 0) : 0) + (minutes ? count(minutes[1]) : 0));
  return total >= 1 && total <= 240 ? total : null;
}

export const startTimer = (minutes: number): Timer => ({ asked: minutes, ends: Date.now() + minutes * 60_000 });

/** Whole minutes only: seconds ticking down would hurry the person. */
export function sayLeft(timer: Timer, now: number): string {
  const minutes = Math.ceil((timer.ends - now) / 60_000);
  if (minutes <= 0) return `${timer.asked === 1 ? "Your minute is" : `Your ${timer.asked} minutes are`} up.`;
  return minutes === 1 ? "The last minute" : `${minutes} minutes left`;
}
