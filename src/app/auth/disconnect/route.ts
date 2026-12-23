import { NextResponse } from "next/server";
import { getConfig } from "@/lib/config";
import { revoke } from "@/lib/oauth";
import { clearNotice, clearSession, getRefreshToken } from "@/lib/session";

export async function POST() {
  const config = getConfig();
  const refreshToken = await getRefreshToken(config);
  const revoked = refreshToken ? await revoke(refreshToken) : true;
  await clearSession();
  await clearNotice();
  return NextResponse.redirect(new URL(revoked ? "/" : "/?problem=revoke", config.appUrl), 303);
}
