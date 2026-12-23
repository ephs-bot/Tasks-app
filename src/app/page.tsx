import { readLabels, type Label } from "@/lib/changes";
import { configProblems, getConfig } from "@/lib/config";
import { GoogleApiError, readInbox, readTasks, type Inbox, type TaskList } from "@/lib/google";
import { getAccessToken, ReconnectError } from "@/lib/oauth";
import { getNotice, getRefreshToken } from "@/lib/session";
import { add, archive, complete, draft, move, remove, trash, undoLast } from "./actions";

export const dynamic = "force-dynamic";

// A plain page for trying the connection. The real screens replace it.

const PROBLEMS: Record<string, string> = {
  expired: "That sign-in took too long or was already used. Please try again.",
  declined: "Google access was not granted, so nothing was connected.",
  scopes: "Getrdone needs Gmail, Google Tasks and its own folder in Google Drive. Please try again and leave all three ticked.",
  failed: "Google sign-in did not finish. Check the client ID and secret, then try again.",
  revoke:
    "Disconnected here, but Google did not confirm it. You can remove Getrdone at myaccount.google.com/connections.",
};

type Result = { inbox: Inbox; labels: Label[]; lists: TaskList[] } | { reconnect: true } | { error: string };

async function load(refreshToken: string): Promise<Result> {
  try {
    const accessToken = await getAccessToken(getConfig(), refreshToken);
    const [inbox, labels, lists] = await Promise.all([
      readInbox(accessToken, { pageSize: 5 }),
      readLabels(accessToken),
      readTasks(accessToken),
    ]);
    return { inbox, labels, lists };
  } catch (error) {
    if (error instanceof ReconnectError) return { reconnect: true };
    console.error("Reading from Google failed:", error instanceof Error ? error.message : error);
    if (error instanceof GoogleApiError) {
      if (error.reason === "SERVICE_DISABLED" || error.reason === "accessNotConfigured") {
        return { error: `The ${error.service} API is not turned on in your Google Cloud project.` };
      }
      if (error.status === 429 || error.reason === "rateLimitExceeded" || error.reason === "userRateLimitExceeded") {
        return { error: `${error.service} asked us to slow down. Wait a minute, then reload.` };
      }
      return { error: `${error.service} returned an error (${error.status}). Reload to try again.` };
    }
    return { error: "Could not reach Google. Reload to try again." };
  }
}

const Connect = ({ label }: { label: string }) => (
  <form action="/auth/google/start" method="post">
    <button>{label}</button>
  </form>
);

export default async function Home({ searchParams }: { searchParams: Promise<{ problem?: string }> }) {
  const missing = configProblems();
  if (missing.length) {
    return (
      <main>
        <h1>Getrdone</h1>
        <p>Setup is not finished. Check these settings, as described in the README:</p>
        <ul>{missing.map((name) => <li key={name}>{name}</li>)}</ul>
      </main>
    );
  }

  const { problem } = await searchParams;
  const refreshToken = await getRefreshToken(getConfig());
  const notice = refreshToken ? await getNotice(getConfig()) : null;
  const result = refreshToken ? await load(refreshToken) : null;

  return (
    <main>
      <h1>Getrdone</h1>
      {problem && Object.hasOwn(PROBLEMS, problem) && <p role="alert">{PROBLEMS[problem]}</p>}

      {!result && (
        <>
          <p>Connect Gmail, Google Tasks and a private folder in Google Drive. Getrdone changes something only when you press its button, and never sends email.</p>
          <Connect label="Connect Google" />
        </>
      )}

      {result && "reconnect" in result && (
        <>
          <p role="alert">Google needs you to sign in again.</p>
          <Connect label="Reconnect Google" />
        </>
      )}

      {result && "error" in result && <p role="alert">{result.error}</p>}

      {result && "inbox" in result && (
        <>
          <p>Connected to {result.inbox.account}.</p>
          {notice && (
            <form action={undoLast} role="status">
              {notice.text} {notice.undo && <button>Undo</button>}
            </form>
          )}

          <h2>Gmail</h2>
          <p>
            {result.inbox.total} conversations in the inbox, {result.inbox.unread} unread. The newest:
          </p>
          <ul>
            {result.inbox.items.map((item) => (
              <li key={item.id} style={{ marginBottom: "1rem" }}>
                <a href={item.url}>{item.subject}</a>, from {item.from}
                <form>
                  <input type="hidden" name="threadId" value={item.id} />
                  <button formAction={archive}>Archive</button> <button formAction={trash}>Delete</button>{" "}
                  {result.labels.length > 0 && (
                    <>
                      <select name="labelId" aria-label="Label">
                        {result.labels.map((label) => (
                          <option key={label.id} value={label.id}>
                            {label.name}
                          </option>
                        ))}
                      </select>{" "}
                      <button formAction={move}>Move</button>
                    </>
                  )}
                </form>
                <details>
                  <summary>Draft a reply</summary>
                  <form action={draft}>
                    <input type="hidden" name="threadId" value={item.id} />
                    <textarea name="text" aria-label="Reply" rows={4} required style={{ width: "100%" }} />
                    <button>Save draft</button>
                  </form>
                </details>
              </li>
            ))}
          </ul>

          <h2>Google Tasks</h2>
          <form action={add}>
            <input name="title" aria-label="New task" placeholder="New task" maxLength={1024} required />{" "}
            <input name="due" type="date" aria-label="Date" />{" "}
            <select name="listId" aria-label="List">
              {result.lists.map((list) => (
                <option key={list.id} value={list.id}>
                  {list.title}
                </option>
              ))}
            </select>{" "}
            <button>Add</button>
          </form>
          <p>
            Open tasks: {result.lists.reduce((sum, list) => sum + list.tasks.length, 0)}. Lists: {result.lists.length}.
          </p>
          {result.lists.map((list) => (
            <details key={list.id}>
              <summary>
                {list.title} ({list.tasks.length})
              </summary>
              <ul>
                {list.tasks.map((task) => (
                  <li key={task.id}>
                    {task.title}
                    {task.due && `, ${task.due}`}
                    <form>
                      <input type="hidden" name="listId" value={list.id} />
                      <input type="hidden" name="taskId" value={task.id} />
                      <button formAction={complete}>Complete</button>{" "}
                      {!task.assigned && <button formAction={remove}>Delete</button>}
                    </form>
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </>
      )}

      {refreshToken && (
        <form action="/auth/disconnect" method="post">
          <button>Disconnect Google</button>
        </form>
      )}
    </main>
  );
}
