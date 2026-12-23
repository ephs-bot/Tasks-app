import { currentToken, fromOurPages, refuse } from "@/lib/access";
import { undo, type Undo } from "@/lib/changes";
import { getConfig } from "@/lib/config";
import { ReconnectError } from "@/lib/oauth";
import { unseal } from "@/lib/seal";

export async function POST(request: Request) {
  if (!fromOurPages(request)) return refuse(403);
  const body = (await request.json().catch(() => null)) as { undo?: unknown } | null;
  const change = typeof body?.undo === "string" ? unseal<Undo>(body.undo, getConfig().sessionSecret, "undo") : null;
  if (!change) return Response.json({ problem: "other" }, { status: 400 });
  try {
    const token = await currentToken();
    if (!token) return refuse(401);
    await undo(token, change);
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof ReconnectError) return refuse(401);
    console.error("Undo failed:", error instanceof Error ? error.message : error);
    return Response.json({ problem: "other" }, { status: 502 });
  }
}
