import { z } from "zod";
import { currentToken, fromOurPages, refuse } from "@/lib/access";
import { explain, talk } from "@/lib/assistant/talk";
import type { TalkEvent } from "@/lib/assistant/types";
import { getConfig } from "@/lib/config";
import { openMemory } from "@/lib/memory";
import { ReconnectError } from "@/lib/oauth";

export const maxDuration = 300;

const isTimeZone = (value: string) => {
  try {
    return !!new Intl.DateTimeFormat("en-US", { timeZone: value });
  } catch {
    return false;
  }
};

const requestSchema = z.object({
  state: z.string().optional(),
  text: z.string().trim().min(1).max(20_000),
  option: z.number().int().min(1).max(9).optional(),
  draft: z.string().max(50_000).optional(),
  undone: z.array(z.string().max(500)).max(50).optional(),
  about: z.object({ kind: z.enum(["email", "task"]), id: z.string() }).optional(),
  timeZone: z.string().refine(isTimeZone),
  known: z.string().optional(),
});

export async function POST(request: Request) {
  if (!fromOurPages(request)) return refuse(403);
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ problem: "other" }, { status: 400 });

  let token: string | null;
  try {
    token = await currentToken();
  } catch (error) {
    if (error instanceof ReconnectError) return refuse(401);
    throw error;
  }
  if (!token) return refuse(401);
  const signedIn = token;

  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: TalkEvent) => {
        if (!request.signal.aborted) controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };
      try {
        if (!process.env.ANTHROPIC_API_KEY) {
          emit({ type: "problem", problem: "setup", text: "The conversation needs an Anthropic key. Set ANTHROPIC_API_KEY, as described in the README." });
        } else {
          await talk(parsed.data, { token: signedIn, secret: getConfig().sessionSecret, store: openMemory(signedIn), emit, signal: request.signal });
        }
      } catch (error) {
        console.error("The conversation failed:", error instanceof Error ? error.message : error);
        emit(explain(error));
      }
      if (!request.signal.aborted) controller.close();
    },
  });
  return new Response(body, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
}
