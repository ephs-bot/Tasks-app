import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { Getrdone } from "@/components/Getrdone";
import { Scene } from "@/components/Scene";
import { configProblems, getConfig } from "@/lib/config";
import { LOOK_COOKIE, lookFromCookie, slug } from "@/lib/looks";
import { describeProblem } from "@/lib/problems";
import { getRefreshToken } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: { searchParams: Promise<{ problem?: string }> }) {
  const look = lookFromCookie((await cookies()).get(LOOK_COOKIE)?.value);
  const alert = describeProblem((await searchParams).problem);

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
