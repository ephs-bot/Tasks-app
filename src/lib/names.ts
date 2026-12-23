/**
 * The assistant names an email or task as [the paint order](e3), which becomes words the person can tap.
 * Safe to import from the browser and the server.
 */
const NAME = /\[([^\]\n]+)\]\(([^)\s]*)\)/g;

export type Words = { text: string; ref?: string };

export function splitNames(text: string): Words[] {
  const parts: Words[] = [];
  let from = 0;
  for (const found of text.matchAll(NAME)) {
    if (found.index > from) parts.push({ text: text.slice(from, found.index) });
    parts.push(/^[et]\d+$/.test(found[2]) ? { text: found[1], ref: found[2] } : { text: found[1] });
    from = found.index + found[0].length;
  }
  if (from < text.length) parts.push({ text: text.slice(from) });
  return parts;
}

/** The words alone. Also tidies a name that is still being written. */
export const withoutNames = (text: string) => text.replace(NAME, "$1").replace(/\[([^\]\n]*)(?:\](?:\([^)\s]*)?)?$/, "$1");
