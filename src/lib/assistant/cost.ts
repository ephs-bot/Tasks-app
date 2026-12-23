import type Anthropic from "@anthropic-ai/sdk";

export const MODEL = "claude-opus-5-6";

/** Dollars per million tokens for that model, from platform.claude.com/docs/en/about-claude/pricing. */
const PRICE = { input: 4, keptFiveMinutes: 5, keptAnHour: 8, remembered: 0.2, output: 20 };

/** What one request cost, in dollars. */
export function costOf(usage: Anthropic.Usage): number {
  const kept = usage.cache_creation_input_tokens ?? 0;
  const hour = usage.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const tokens =
    usage.input_tokens * PRICE.input +
    (kept - hour) * PRICE.keptFiveMinutes +
    hour * PRICE.keptAnHour +
    (usage.cache_read_input_tokens ?? 0) * PRICE.remembered +
    usage.output_tokens * PRICE.output;
  return tokens / 1_000_000;
}
