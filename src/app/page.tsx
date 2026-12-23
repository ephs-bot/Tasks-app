import { configProblems, getConfig } from "@/lib/config";
import { GoogleApiError, readInbox, readTasks, type Inbox, type TaskList } from "@/lib/google";
import { getAccessToken, ReconnectError } from "@/lib/oauth";
import { getRefreshToken } from "@/lib/session";

export const dynamic = "force-dynamic";

// A plain page that proves the connection works. The real screens replace it.

const PROBLEMS: Record<string, string> = {
  expired: "That sign-in took too long or was already used. Please try again.",
  declined: "Google access was not granted, so nothing was connected.",
  scopes: "Getrdone needs both Gmail and Google Tasks. Please try again and leave both ticked.",
  failed: "Google sign-in did not finish. Check the client ID and secret, then try again.",
  revoke:
    "Disconnected here, but Google did not confirm it. You can remove Getrdone at myaccount.google.com/connections.",
};

type Result = { inbox: Inbox; lists: TaskList[] } | { reconnect: true } | { error: string };

async function load(refreshToken: string): Promise<Result> {
  try {
    const accessToken = await getAccessToken(getConfig(), refreshToken);
    const [inbox, lists] = await Promise.all([readInbox(accessToken, { pageSize: 5 }), readTasks(accessToken)]);
    return { inbox, lists };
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
  const result = refreshToken ? await load(refreshToken) : null;

  return (
    <main>
      <h1>Getrdone</h1>
      {problem && Object.hasOwn(PROBLEMS, problem) && <p role="alert">{PROBLEMS[problem]}</p>}

      {!result && (
        <>
          <p>Connect Gmail and Google Tasks. Getrdone can read them but cannot change anything.</p>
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
          <p>Connected to {result.inbox.account}, read-only.</p>
          <h2>Gmail</h2>
          <p>
            {result.inbox.total} conversations in the inbox, {result.inbox.unread} unread. Newest five:
          </p>
          <ul>
            {result.inbox.items.map((item) => (
              <li key={item.id}>
                <a href={item.url}>{item.subject}</a>, from {item.from}
              </li>
            ))}
          </ul>
          <h2>Google Tasks</h2>
          <p>
            {result.lists.reduce((sum, list) => sum + list.tasks.length, 0)} open tasks in {result.lists.length} lists:
          </p>
          <ul>
            {result.lists.map((list) => (
              <li key={list.id}>
                {list.title}: {list.tasks.length}
              </li>
            ))}
          </ul>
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
