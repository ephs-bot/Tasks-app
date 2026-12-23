import { z } from "zod";
import { currentToken, fromOurPages, refuse } from "@/lib/access";
import { readThread } from "@/lib/google";
import { ReconnectError } from "@/lib/oauth";

/** How many emails one request returns. The page asks for the next ones as the person scrolls. */
const MOST = 5;
const requestSchema = z.object({ ids: z.array(z.string().min(1).max(100)).min(1).max(MOST) });

export type ReadEmail = { id: string; text: string; earlier: number; attachments: string[]; failed?: boolean };

/** The newest message of each conversation in full, for reading on one page. */
export async function POST(request: Request) {
  if (!fromOurPages(request)) return refuse(403);
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ problem: "other" }, { status: 400 });
  try {
    const token = await currentToken();
    if (!token) return refuse(401);
    const emails = await Promise.all(
      parsed.data.ids.map(async (id): Promise<ReadEmail> => {
        try {
          const messages = await readThread(token, id);
          const latest = messages.at(-1);
          return { id, text: latest?.text ?? "", earlier: Math.max(0, messages.length - 1), attachments: latest?.attachments ?? [] };
        } catch (error) {
          if (error instanceof ReconnectError) throw error;
          console.error("Reading an email failed:", error instanceof Error ? error.message : error);
          return { id, text: "", earlier: 0, attachments: [], failed: true };
        }
      }),
    );
    return Response.json({ emails });
  } catch (error) {
    if (error instanceof ReconnectError) return refuse(401);
    throw error;
  }
}
