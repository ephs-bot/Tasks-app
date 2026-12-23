/** Something the app has learned about how the person works. */
export type Fact = { id: string; text: string; from: string; at: string };

/** Something put aside until a day, or until someone answers. */
export type Later = { kind: "email" | "task"; id: string; title: string; until: string; why: string };

/** A thought kept from something the person read. */
export type Idea = { id: string; text: string; from: string; at: string };

export type Memory = {
  facts: Fact[];
  later: Later[];
  ideas: Idea[];
  /** Where the last session stopped, in one sentence. */
  last?: { at: string; note: string };
};

export const emptyMemory = (): Memory => ({ facts: [], later: [], ideas: [] });

/** Where memory is kept. Swap the implementation in ./index.ts to keep it somewhere else. */
export type MemoryStore = {
  read(): Promise<Memory>;
  /** Reads the newest copy, applies the change and saves it. */
  change(edit: (memory: Memory) => void): Promise<Memory>;
};
