import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { BACKGROUNDS, slug } from "../src/lib/looks";

const css = readFileSync("src/app/styles.css", "utf8");

/** The colours a background sets, by name. */
function colours(selector: string): Record<string, string> {
  const rule = css.match(new RegExp(`^\\${selector} \\{ (--bg.*) \\}$`, "m"));
  expect(rule, selector).not.toBeNull();
  return Object.fromEntries([...rule![1].matchAll(/--(\w+): (#\w{6})/g)].map((m) => [m[1], m[2]]));
}

function light(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [low, high] = [light(a), light(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

// 7 to 1 is the strictest level of the web accessibility guidelines.
test.each(BACKGROUNDS)("text is strong on %s", (name) => {
  const c = colours(name === "Oat paper" ? ".app" : `.bg-${slug(name)}`);
  for (const ground of [c.bg, c.panel]) {
    expect(contrast(c.ink, ground)).toBeGreaterThan(9.5);
    expect(contrast(c.soft, ground)).toBeGreaterThan(7);
    expect(contrast(c.me, ground)).toBeGreaterThan(7);
  }
});
