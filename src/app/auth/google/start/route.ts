import { NextResponse } from "next/server";
import { getConfig } from "@/lib/config";
import { beginSignIn } from "@/lib/oauth";
import { savePending } from "@/lib/session";

// A POST, so that nothing can start a sign-in by prefetching a link.
export async function POST() {
  const config = getConfig();
  const { url, pending } = beginSignIn(config);
  await savePending(config, pending);
  return NextResponse.redirect(url, 303);
}
