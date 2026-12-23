import { NextResponse, type NextRequest } from "next/server";
import { getConfig } from "@/lib/config";
import { finishSignIn } from "@/lib/oauth";
import { saveRefreshToken, takePending } from "@/lib/session";

export async function GET(request: NextRequest) {
  const config = getConfig();
  const home = (problem?: string) =>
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
    await saveRefreshToken(config, result.refreshToken);
    return home();
  } catch (error) {
    console.error("Google sign-in failed:", error instanceof Error ? error.message : error);
    return home("failed");
  }
}
