import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { Getrdone } from "@/components/Getrdone";
import { Scene } from "@/components/Scene";
import { configProblems, getConfig } from "@/lib/config";
import { LOOK_COOKIE, lookFromCookie, slug } from "@/lib/looks";
import { getRefreshToken } from "@/lib/session";

export const dynamic = "force-dynamic";

const PROBLEMS: Record<string, string> = {
  expired: "That sign-in took too long or was already used. Please try again.",
  declined: "Google access was not granted, so nothing was connected.",
  scopes: "Getrdone needs Gmail, Google Tasks and its own folder in Google Drive. Please try again and leave all three ticked.",
  failed: "Google sign-in did not finish. Check the client ID and secret, then try again.",
  revoke: "Disconnected here, but Google did not confirm it. You can remove Getrdone at myaccount.google.com/connections.",
};

export default async function Home({ searchParams }: { searchParams: Promise<{ problem?: string }> }) {
  const look = lookFromCookie((await cookies()).get(LOOK_COOKIE)?.value);
  const { problem } = await searchParams;
  const alert = problem && Object.hasOwn(PROBLEMS, problem) ? PROBLEMS[problem] : undefined;

  const sheet = (children: ReactNode) => (
    <div className={`app bg-${slug(look.background)} f-${slug(look.typeface)}`}>
      <Scene background={look.background} />
      <main>
        <div className="page arrive">
          <h1>Getrdone</h1>
          {alert && <p role="alert">{alert}</p>}
          {children}
        </div>
      </main>
    </div>
  );

  const missing = configProblems();
  if (missing.length) {
    return sheet(
      <>
        <p>Setup isn&apos;t finished. Check these settings, as described in the README:</p>
        <ul>{missing.map((name) => <li key={name}>{name}</li>)}</ul>
      </>,
    );
  }

  if (!(await getRefreshToken(getConfig()))) {
    return sheet(
      <>
        <p>A quiet page for your inbox and your tasks. It reads Gmail and Google Tasks, brings up what has slipped, and talks it through with you.</p>
        <p>It changes nothing unless you say so, and it never sends email. What it learns about you stays in a private folder in your own Google Drive.</p>
        <form action="/auth/google/start" method="post">
          <button className="mine">Connect Google</button>
        </form>
      </>,
    );
  }

  return <Getrdone look={look} alert={alert} />;
}
