import { z } from "zod";
import { currentToken, fromOurPages, refuse } from "@/lib/access";
import { openMemory } from "@/lib/memory";
import { ReconnectError } from "@/lib/oauth";

const text = z.string().trim().min(1).max(1000);
const changeSchema = z.discriminatedUnion("do", [
  z.object({ do: z.literal("correct"), id: z.string(), text }),
  z.object({ do: z.literal("forget"), id: z.string() }),
  z.object({ do: z.literal("bring_back"), fact: z.object({ id: z.string(), text, from: z.string().max(200), at: z.string() }) }),
  z.object({ do: z.literal("drop_idea"), id: z.string() }),
  z.object({ do: z.literal("drop_later"), kind: z.enum(["email", "task"]), id: z.string() }),
]);

/** Corrections the person makes to what the app has learned. */
export async function POST(request: Request) {
  if (!fromOurPages(request)) return refuse(403);
  const parsed = changeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ problem: "other" }, { status: 400 });
  const change = parsed.data;
  try {
    const token = await currentToken();
    if (!token) return refuse(401);
    const memory = await openMemory(token).change((m) => {
      switch (change.do) {
        case "correct":
          m.facts = m.facts.map((f) => (f.id === change.id ? { ...f, text: change.text, from: "Corrected by you" } : f));
          break;
        case "forget":
          m.facts = m.facts.filter((f) => f.id !== change.id);
          break;
        case "bring_back":
          if (!m.facts.some((f) => f.id === change.fact.id)) m.facts.push(change.fact);
          break;
        case "drop_idea":
          m.ideas = m.ideas.filter((i) => i.id !== change.id);
          break;
        case "drop_later":
          m.later = m.later.filter((l) => !(l.kind === change.kind && l.id === change.id));
          break;
      }
    });
    return Response.json({ memory });
  } catch (error) {
    if (error instanceof ReconnectError) return refuse(401);
    console.error("Saving memory failed:", error instanceof Error ? error.message : error);
    return Response.json({ problem: "other" }, { status: 502 });
  }
}
