import { currentToken, fromOurPages, refuse } from "@/lib/access";
import { loadItems, openKnown, sealKnown } from "@/lib/assistant/load";
import { getConfig } from "@/lib/config";
import { GoogleApiError } from "@/lib/google";
import type { Item } from "@/lib/items";
import { emptyMemory, openMemory, type Memory } from "@/lib/memory";
import { ReconnectError } from "@/lib/oauth";

export type Everything = { items: Item[]; inboxTotal: number; memory: Memory; memoryFailed: boolean; /** To send with the next load. */ known: string };

/** Every open task and every email in the inbox, with what the app has learned. */
export async function POST(request: Request) {
  if (!fromOurPages(request)) return refuse(403);
  try {
    const { known: before } = (await request.json().catch(() => ({}))) as { known?: unknown };
    const secret = getConfig().sessionSecret;
    const token = await currentToken();
    if (!token) return refuse(401);
    let memoryFailed = false;
    const [{ items, inboxTotal, known }, memory] = await Promise.all([
      loadItems(token, openKnown(typeof before === "string" ? before : undefined, secret)),
      openMemory(token)
        .read()
        .catch((error: unknown) => {
          if (error instanceof ReconnectError) throw error;
          console.error("Reading memory failed:", error instanceof Error ? error.message : error);
          memoryFailed = true;
          return emptyMemory();
        }),
    ]);
    return Response.json({ items, inboxTotal, memory, memoryFailed, known: sealKnown(known, secret) } satisfies Everything);
  } catch (error) {
    if (error instanceof ReconnectError) return refuse(401);
    console.error("Reading from Google failed:", error instanceof Error ? error.message : error);
    const off = error instanceof GoogleApiError && ["SERVICE_DISABLED", "accessNotConfigured"].includes(error.reason ?? "");
    const text = off ? `The ${error.service} API isn't turned on in your Google Cloud project.` : "I couldn't read from Google just now.";
    return Response.json({ problem: "other", text }, { status: 502 });
  }
}
