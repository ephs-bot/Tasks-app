export type Config = {
  clientId: string;
  clientSecret: string;
  sessionSecret: string;
  appUrl: string;
  /** The one Google account that may use the app. */
  allowedEmail: string;
};

const REQUIRED = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "SESSION_SECRET", "APP_URL", "ALLOWED_EMAIL"] as const;

/** Names of settings that are missing or unusable, so the page can say what to fix. */
export function configProblems(env: Record<string, string | undefined> = process.env): string[] {
  const problems: string[] = REQUIRED.filter((name) => !env[name]);
  if (env.SESSION_SECRET && !/^[0-9a-f]{64}$/i.test(env.SESSION_SECRET)) {
    problems.push("SESSION_SECRET (must be 64 hex characters)");
  }
  if (env.APP_URL && !URL.canParse(env.APP_URL)) problems.push("APP_URL (must be a full URL)");
  if (env.ALLOWED_EMAIL && !/^\s*[^\s@]+@[^\s@]+\s*$/.test(env.ALLOWED_EMAIL)) {
    problems.push("ALLOWED_EMAIL (must be one email address)");
  }
  return problems;
}

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

export function getConfig(): Config {
  const problems = configProblems();
  if (problems.length) throw new Error(`Missing or invalid settings: ${problems.join(", ")}`);
  return {
    clientId: process.env.GOOGLE_CLIENT_ID!,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
    sessionSecret: process.env.SESSION_SECRET!,
    appUrl: new URL(process.env.APP_URL!).origin,
    allowedEmail: normalizeEmail(process.env.ALLOWED_EMAIL!),
  };
}
