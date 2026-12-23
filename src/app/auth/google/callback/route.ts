import { NextResponse, type NextRequest } from "next/server";
import { getConfig, normalizeEmail } from "@/lib/config";
import { GoogleApiError, readAccount } from "@/lib/google";
import { finishSignIn, revoke } from "@/lib/oauth";
import type { Problem } from "@/lib/problems";
import { saveRefreshToken, takePending } from "@/lib/session";

export async function GET(request: NextRequest) {
  const config = getConfig();
  const home = (problem?: Problem) =>
    NextResponse.redirect(new URL(problem ? `/?problem=${problem}` : "/", config.appUrl), 303);

  const params = request.nextUrl.searchParams;
  const pending = await takePending(config);
  if (!pending || params.get("state") !== pending.state) return home("expired");
  if (params.get("error")) return home("declined");
  const code = params.get("code");
  if (!code) return home("failed");

  try {
    const result = await finishSignIn(config, code, pending.verifier);
    if ("problem" in result) return home(result.problem);
    const account = await readAccount(result.accessToken);
    if (normalizeEmail(account) !== config.allowedEmail) {
      await revoke(result.refreshToken);
      return home("account");
    }
    await saveRefreshToken(config, result.refreshToken, account);
    return home();
  } catch (error) {
    console.error("Google sign-in failed:", error instanceof Error ? error.message : error);
    return home(error instanceof GoogleApiError ? "api" : "failed");
  }
}
