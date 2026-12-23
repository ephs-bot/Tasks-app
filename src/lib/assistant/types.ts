/** What the browser and the server say to each other during a conversation. Safe to import from either side. */

export type Source = {
  ref: string;
  item: { kind: "email" | "task"; id: string };
  kind: string;
  when: string;
  title: string;
  body: string;
  /** The exact words an answer rests on, checked by the app against the original. */
  quote?: string;
  links: { name: string; url: string }[];
};
export type Turn = {
  /** Emails and tasks are named as [words](ref), here and in ask. */
  say: string;
  ask?: string;
  sources: Source[];
  draft?: { to: string; text: string };
  options: { label: string; effect: string }[];
  /** What the assistant wrote down about the person during this turn. */
  noted: string[];
};
export type Result = { text: string; undo?: string; failed?: boolean };

export type TalkRequest = {
  /** The conversation so far, sealed by the server. Missing at the start of a session. */
  state?: string;
  text: string;
  /** Which offered option was picked, counted from 1. */
  option?: number;
  /** The draft as the person left it. */
  draft?: string;
  /** Things that were undone since the last turn. */
  undone?: string[];
  /** An email or task the person opened from Everything. */
  about?: { kind: "email" | "task"; id: string };
  timeZone: string;
  /** What is already known of the inbox, sealed by the server, so that it needn't all be read again. */
  known?: string;
};

export type TalkEvent =
  | { type: "status"; text: string }
  | { type: "result"; result: Result }
  | { type: "say"; text: string }
  | { type: "turn"; turn: Turn }
  | { type: "state"; state: string; /** What the session has cost so far, in dollars. */ spent: number }
  | { type: "problem"; problem: "reconnect" | "setup" | "restart" | "other"; text: string };
