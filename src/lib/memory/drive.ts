import { ReconnectError } from "../oauth";
import { emptyMemory, type Memory, type MemoryStore } from "./memory";

const FILES = "https://www.googleapis.com/drive/v3/files";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const NAME = "getrdone-memory.json";

export class DriveError extends Error {
  constructor(readonly status: number) {
    super(`Google Drive request failed: ${status}`);
  }
}

async function request(token: string, url: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(url, {
    ...init,
    headers: { ...init.headers, Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (response.status === 401) throw new ReconnectError("Google rejected the access token");
  if (!response.ok) throw new DriveError(response.status);
  return response;
}

/** Keeps memory in the hidden folder that Google Drive gives this app. The app can see no other files. */
export function driveStore(token: string): MemoryStore {
  async function load(): Promise<{ id?: string; memory: Memory }> {
    const query = new URLSearchParams({
      spaces: "appDataFolder",
      q: `name = '${NAME}'`,
      orderBy: "createdTime",
      fields: "files(id)",
    });
    const { files = [] } = (await (await request(token, `${FILES}?${query}`)).json()) as { files?: { id: string }[] };
    const id = files[0]?.id;
    if (!id) return { memory: emptyMemory() };
    const saved = (await (await request(token, `${FILES}/${encodeURIComponent(id)}?alt=media`)).json()) as Partial<Memory>;
    return { id, memory: { ...emptyMemory(), ...saved } };
  }

  return {
    read: async () => (await load()).memory,
    async change(edit) {
      const { id, memory } = await load();
      edit(memory);
      const body = JSON.stringify(memory);
      if (id) {
        await request(token, `${UPLOAD}/${encodeURIComponent(id)}?uploadType=media`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body,
        });
      } else {
        const boundary = "getrdone-part";
        const part = (json: string) => `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${json}\r\n`;
        await request(token, `${UPLOAD}?uploadType=multipart`, {
          method: "POST",
          headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
          body: `${part(JSON.stringify({ name: NAME, parents: ["appDataFolder"] }))}${part(body)}--${boundary}--`,
        });
      }
      return memory;
    },
  };
}
