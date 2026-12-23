/** What to tell the person when the page opens with `?problem=...` after signing in or out. */
export const PROBLEMS = {
  expired: "That sign-in took too long or was already used. Please try again.",
  declined: "Google access was not granted, so nothing was connected.",
  scopes: "Getrdone needs Gmail, Google Tasks and its own folder in Google Drive. Please try again and leave all three ticked.",
  failed: "Google sign-in did not finish. Check the client ID and secret, then try again.",
  revoke:
    "Disconnected here, but Google did not confirm it. You can remove Getrdone at myaccount.google.com/connections.",
  account: "This app belongs to someone else's Google account. If it is yours, check ALLOWED_EMAIL.",
  api: "Google signed you in, but Gmail did not answer. Check that the Gmail API is turned on, then try again.",
};

export type Problem = keyof typeof PROBLEMS;

export function describeProblem(code: string | undefined): string | undefined {
  return code !== undefined && Object.hasOwn(PROBLEMS, code) ? PROBLEMS[code as Problem] : undefined;
}
