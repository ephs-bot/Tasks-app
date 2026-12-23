export const BACKGROUNDS = ["Oat paper", "Misty hills", "Dusk", "Forest", "Still water", "Raked sand", "First light", "Enso", "Candle"] as const;
export const TYPEFACES = ["Typewriter", "Book", "Soft", "Letter"] as const;
export type Background = (typeof BACKGROUNDS)[number];
export type Typeface = (typeof TYPEFACES)[number];
export type Look = { background: Background; typeface: Typeface };

export const LOOK_COOKIE = "getrdone_look";
export const slug = (name: string) => name.toLowerCase().replace(" ", "-");
export const lookToCookie = (look: Look) => `${slug(look.background)}.${slug(look.typeface)}`;

export function lookFromCookie(value: string | undefined): Look {
  const [background, typeface] = (value ?? "").split(".");
  return {
    background: BACKGROUNDS.find((name) => slug(name) === background) ?? "Oat paper",
    typeface: TYPEFACES.find((name) => slug(name) === typeface) ?? "Typewriter",
  };
}

const FILLER = /\b(please|the|a|an|with|and|in|to|use|try|switch|change|set|make|it|go|back|look|background|font|typeface|now)\b|[^a-z]/g;

/**
 * Reads "candle please, with the book font" as a change of look. Returns null for anything that says more than that,
 * so "buy a candle for the book club" still reaches the conversation.
 */
export function lookFromWords(words: string): Partial<Look> | null {
  let rest = words.toLowerCase();
  const take = <T extends string>(names: readonly T[]): T | undefined => {
    const name = names.find((n) => new RegExp(`\\b${n.toLowerCase()}\\b`).test(rest));
    if (name) rest = rest.replace(name.toLowerCase(), " ");
    return name;
  };
  const background = take(BACKGROUNDS);
  const typeface = take(TYPEFACES);
  if ((!background && !typeface) || rest.replace(FILLER, "")) return null;
  // "Book" or "letter" alone could be the start of a thought.
  if (!background && !/\b(font|typeface)\b/.test(rest)) return null;
  return { ...(background && { background }), ...(typeface && { typeface }) };
}

export const wantsLookMenu = (words: string) => /^\s*(please\s+)?(change|pick|choose)\s+(the\s+|my\s+)?(look|background|font|typeface)\W*$/i.test(words);
