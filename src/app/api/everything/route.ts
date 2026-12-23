import { currentToken, refuse } from "@/lib/access";
import { loadItems } from "@/lib/assistant/load";
import { GoogleApiError } from "@/lib/google";
import type { Item } from "@/lib/items";
import { emptyMemory, openMemory, type Memory } from "@/lib/memory";
import { ReconnectError } from "@/lib/oauth";

export type Everything = { items: Item[]; inboxTotal: number; memory: Memory; memoryFailed: boolean };

/** Every open task and the newest emails, with what the app has learned. */
export async function GET() {
  try {
    const token = await currentToken();
    if (!token) return refuse(401);
    let memoryFailed = false;
    const [{ items, inboxTotal }, memory] = await Promise.all([
      loadItems(token),
      openMemory(token)
        .read()
        .catch((error: unknown) => {
          if (error instanceof ReconnectError) throw error;
          console.error("Reading memory failed:", error instanceof Error ? error.message : error);
          memoryFailed = true;
          return emptyMemory();
        }),
    ]);
    return Response.json({ items, inboxTotal, memory, memoryFailed } satisfies Everything);
  } catch (error) {
    if (error instanceof ReconnectError) return refuse(401);
    console.error("Reading from Google failed:", error instanceof Error ? error.message : error);
    const off = error instanceof GoogleApiError && ["SERVICE_DISABLED", "accessNotConfigured"].includes(error.reason ?? "");
    const text = off ? `The ${error.service} API isn't turned on in your Google Cloud project.` : "I couldn't read from Google just now.";
    return Response.json({ problem: "other", text }, { status: 502 });
  }
}
