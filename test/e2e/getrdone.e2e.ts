import { readFileSync } from "node:fs";
import { expect, test as base, type Page } from "@playwright/test";

type Person = { threads: { id: string; labels: string[] }[]; lists: Record<string, { tasks: { id: string; title: string; status: string; due?: string; deleted?: boolean }[] }>; drafts: string[]; memory: string | null };

/** Signs in as a new person and gives access to what the stand-in Google holds for them. */
const test = base.extend<{ kind: string; google: () => Person }>({
  kind: ["person", { option: true }],
  google: async ({ page, kind }, use, info) => {
    const name = `${kind}-${info.testId}-${info.retry}`;
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => message.type() === "error" && !message.text().includes("401") && errors.push(message.text()));
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Connect Google" })).toBeVisible();
    // Stands in for the person agreeing on Google's own page, which then sends them back with a code.
    const start = await page.request.post("/auth/google/start", { maxRedirects: 0 });
    const asked = new URL(start.headers().location);
    expect(asked.hostname).toBe("accounts.google.com");
    await page.goto(`/auth/google/callback?${new URLSearchParams({ code: name, state: asked.searchParams.get("state")! })}`);
    await use(() => JSON.parse(readFileSync(`test-results/stand-ins/${name}.json`, "utf8")) as Person);
    expect(errors).toEqual([]);
  },
});

const labels = (person: Person, id: string) => person.threads.find((t) => t.id === id)!.labels;
const task = (person: Person, id: string) => Object.values(person.lists).flatMap((l) => l.tasks).find((t) => t.id === id)!;
const memory = (person: Person) => JSON.parse(person.memory ?? "{}");

async function say(page: Page, text: string) {
  const box = page.getByRole("textbox", { name: /Your goal|Keep writing/ });
  await box.fill(text);
  await box.press("Enter");
}
const pick = (page: Page, label: string) => page.getByRole("button", { name: new RegExp(`^\\d ${label}`) }).click();
const heard = (page: Page, text: string | RegExp) => expect(page.getByText(text).last()).toBeVisible();

async function nothingSpills(page: Page) {
  expect(await page.evaluate(() => {
    const wide = [...document.querySelectorAll<HTMLElement>(".app main *, .app footer *, .looks *")].filter((e) => !e.closest("svg") && !e.closest(".sr") && !e.classList.contains("sr") && e.getBoundingClientRect().right > innerWidth + 1);
    return [document.documentElement.scrollWidth > innerWidth, wide.map((e) => e.outerHTML.slice(0, 80))];
  })).toEqual([false, []]);
}

test("a session: goal, draft, archive, task steps and undo", async ({ page, google }) => {
  await heard(page, /Good (morning|afternoon|evening)/);
  await page.getByRole("button", { name: "25 minutes, personal" }).click();
  await heard(page, "Something that slipped.");
  await expect(page.getByRole("heading", { name: "Hallway paint: Harbor Grey or Fog?" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open in Gmail" })).toHaveAttribute("href", /mail\.google\.com.*m-paint/);
  await expect(page.getByText("archives this email")).toBeVisible();
  expect(labels(google(), "m-paint")).toContain("INBOX");

  await say(page, "1");
  await heard(page, "Priya only needs the one word.");
  await expect(page.getByRole("textbox", { name: /Reply to/ })).toHaveCount(0);
  await pick(page, "Draft it for me");
  await heard(page, "Here is a reply in your words.");
  const draft = page.getByRole("textbox", { name: /Reply to Priya/ });
  await draft.fill("Hi Priya, Fog please. Thanks, E");
  expect(google().drafts).toHaveLength(0);
  await pick(page, "Save it and archive");
  await heard(page, "Saved a draft to priya@example.com in Gmail. It hasn't been sent.");
  await heard(page, "Next, your passport.");
  expect(Buffer.from(google().drafts[0].split("\r\n\r\n")[1], "base64").toString()).toBe("Hi Priya, Fog please. Thanks, E");
  expect(labels(google(), "m-paint")).not.toContain("INBOX");

  await page.getByRole("button", { name: "Undo" }).click();
  await heard(page, "Undone.");
  expect(labels(google(), "m-paint")).toContain("INBOX");
  await say(page, "What did I undo?");
  await heard(page, "You undid that, and I know.");
  await say(page, "Save it for a moment");
  await pick(page, "Break it down");
  await heard(page, "Added “Post the passport form” to Personal.");
  await heard(page, "Good place to stop.");
  expect(task(google(), "k-passport").title).toBe("Finish the passport form");
  expect(memory(google()).last.note).toBe("You stopped at the passport form.");
  await nothingSpills(page);

  await page.getByRole("button", { name: "Everything" }).click();
  await page.getByRole("button", { name: /^Post the passport form/ }).click();
  await heard(page, "The first small step.");

  await page.getByRole("button", { name: "New session" }).click();
  await page.reload();
  await heard(page, "You stopped at the passport form.");
});

test("a group is archived after agreeing in words", async ({ page, google }) => {
  await say(page, "Any newsletters?");
  await heard(page, "archives 4 emails");
  await say(page, "Yes, archive the lot");
  await heard(page, "All four are out of the way.");
  expect(google().threads.filter((t) => t.id.startsWith("m-news") && t.labels.includes("INBOX"))).toHaveLength(0);
  await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(4);
});

test("a group stays small and can be read on one page", async ({ page, google }) => {
  await say(page, "The hallway together");
  await heard(page, "Two things belong to the hallway.");
  await expect(page.getByText("All six.")).toHaveCount(0);
  await page.getByRole("button", { name: "Read these on one page" }).click();
  await heard(page, "2 to read");
  await expect(page.locator("article")).toHaveCount(2);
  await heard(page, "Harbor Grey or Fog for the hallway?");
  await heard(page, "Move the hallway shelf before painting");
  await nothingSpills(page);
  await page.getByRole("button", { name: "Back" }).click();
  await heard(page, "Two things belong to the hallway.");
  expect(google().threads.every((t) => t.id === "m-plumber" || t.labels.includes("INBOX"))).toBe(true);
});

test("the whole inbox reads as one scroll", async ({ page, google }) => {
  void google;
  await page.getByRole("button", { name: "Everything" }).click();
  await page.getByRole("button", { name: "Read these on one page" }).click();
  await expect(page.locator("article").first()).toContainText("The painter can start on January 5");
  await page.locator("article").last().scrollIntoViewIfNeeded();
  await heard(page, "That's all of them.");
  await expect(page.locator("article")).toHaveCount(6);
  await expect(page.getByText("Opening…")).toHaveCount(0);
  await page.locator("article").first().getByRole("button", { name: "Talk about this" }).click();
  await heard(page, "Something that slipped.");
});

test("an answer shows the words it rests on", async ({ page, google }) => {
  void google;
  await say(page, "When is the boiler due?");
  await heard(page, "In March 2027.");
  await expect(page.locator("q")).toHaveText("The next service is due in March 2027.");
  await expect(page.getByRole("link", { name: "Open in Gmail" })).toHaveAttribute("href", /m-plumber/);
  await nothingSpills(page);
});

test("agreeing to nothing changes nothing", async ({ page, google }) => {
  await say(page, "Yes, archive everything");
  await heard(page, "All four are out of the way.");
  expect(google().threads.every((t) => t.id === "m-plumber" || t.labels.includes("INBOX"))).toBe(true);
  await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
});

test("completing, deleting and dating tasks", async ({ page, google }) => {
  await say(page, "Save it");
  await pick(page, "It's done");
  await heard(page, "Completed “Renew passport”.");
  await heard(page, "Good place to stop.");
  expect(task(google(), "k-passport").status).toBe("completed");
  await page.getByRole("button", { name: "Undo" }).click();
  await heard(page, "Undone.");
  expect(task(google(), "k-passport").status).toBe("needsAction");
  await say(page, "Save it");
  await pick(page, "Let it go");
  await heard(page, "Deleted “Renew passport”.");
  expect(task(google(), "k-passport").deleted).toBe(true);
  await heard(page, "Good place to stop.");
  await say(page, "I'm away from work");
  await expect(page.getByRole("link", { name: "Open in SharePoint" })).toBeVisible();
  await pick(page, "Leave it for Monday");
  await heard(page, /Dated “Comment on the Q1 roadmap deck”/);
  expect(task(google(), "k-deck").due).toBeTruthy();
});

test("an assigned task is never offered for deletion", async ({ page, google }) => {
  await say(page, "The budget");
  await heard(page, "This one was assigned to you in a document");
  await expect(page.getByRole("button", { name: /Delete it/ })).toHaveCount(0);
  expect(task(google(), "k-doc").deleted).toBeFalsy();
});

test("what it learns can be corrected, forgotten and brought back", async ({ page, google }) => {
  await say(page, "Evenings are for personal things");
  await heard(page, "I wrote down: Evenings are for personal things.");
  await say(page, "The shorter list");
  await pick(page, "Keep the idea, archive it");
  await heard(page, "Kept under Learned.");
  await heard(page, "Good place to stop.");
  await page.getByRole("button", { name: "Learned" }).click();
  await heard(page, "A short list has already decided.");
  await page.getByRole("button", { name: "Correct" }).click();
  await page.getByRole("textbox", { name: "Correct this" }).fill("Weekday evenings are for personal things.");
  await page.getByRole("button", { name: "Save" }).click();
  await heard(page, "Weekday evenings are for personal things.");
  await page.getByRole("button", { name: "Forget" }).click();
  await expect(page.getByRole("button", { name: "Bring back" })).toBeVisible();
  expect(memory(google()).facts).toHaveLength(0);
  await page.getByRole("button", { name: "Bring back" }).click();
  await expect(page.getByRole("button", { name: "Forget" })).toBeVisible();
  expect(memory(google()).facts[0].text).toBe("Weekday evenings are for personal things.");
  await nothingSpills(page);
});

test("something set aside is listed and can be dropped", async ({ page, google }) => {
  await say(page, "Hello");
  await pick(page, "Ask me tomorrow");
  await heard(page, "will come back tomorrow.");
  await heard(page, "Good place to stop.");
  await page.getByRole("button", { name: "Learned" }).click();
  await heard(page, "You wanted to sleep on the colour");
  await page.getByRole("button", { name: "Don't remind me" }).click();
  await expect(page.getByText("You wanted to sleep on the colour")).toHaveCount(0);
  expect(memory(google()).later).toHaveLength(0);
});

test("Everything filters, finds and opens items", async ({ page, google }) => {
  void google;
  await page.getByRole("button", { name: "Everything" }).click();
  await expect(page.locator(".row")).toHaveCount(11);
  await expect(page.getByRole("heading", { name: "When you're at work" })).toBeVisible();
  await page.getByRole("button", { name: "Reading", exact: true }).click();
  await expect(page.locator(".row")).toHaveCount(1);
  await page.getByRole("button", { name: "Inbox", exact: true }).click();
  await expect(page.locator(".row")).toHaveCount(6);
  await page.getByRole("button", { name: "All", exact: true }).click();
  await page.getByRole("textbox", { name: "Find" }).fill("zzz");
  await heard(page, "Nothing by that name.");
  await page.getByRole("textbox", { name: "Find" }).fill("roadmap");
  await page.locator(".row").click();
  await heard(page, "That one lives at work.");
});

test("the look changes by menu and by words, and is remembered", async ({ page, google }) => {
  void google;
  await page.getByRole("button", { name: "Look" }).click();
  for (const background of ["Raked sand", "First light", "Enso", "Candle", "Oat paper"]) {
    await page.getByRole("button", { name: background }).click();
    for (const typeface of ["Book", "Soft", "Letter", "Typewriter"]) {
      await page.getByRole("button", { name: typeface, exact: true }).click();
      await nothingSpills(page);
    }
  }
  await say(page, "candle please, with the book font");
  await expect(page.locator(".app")).toHaveClass(/bg-candle f-book/);
  await page.reload();
  await expect(page.locator(".app")).toHaveClass(/bg-candle f-book/);
  await page.getByRole("button", { name: "Sound off" }).click();
  for (const sound of ["Rain", "Wind", "Slow chords", "Quiet"]) await page.getByRole("button", { name: sound, exact: true }).first().click();
  await expect(page.getByRole("button", { name: "Sound off" })).toBeVisible();
});

test("a failed reply can be tried again, and a reload keeps the conversation", async ({ page, google }) => {
  void google;
  await say(page, "Hello");
  await heard(page, "Something that slipped.");
  await say(page, "please fail");
  await heard(page, "Claude had trouble answering.");
  await page.reload();
  await heard(page, "Claude had trouble answering.");
  await say(page, "Any newsletters?");
  await heard(page, "Four newsletters came in this week.");
});

test("disconnecting forgets the conversation", async ({ page, google }) => {
  void google;
  await say(page, "Hello");
  await heard(page, "Something that slipped.");
  await page.getByRole("button", { name: "Learned" }).click();
  await page.getByRole("button", { name: "Disconnect Google" }).click();
  await expect(page.getByRole("button", { name: "Connect Google" })).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
});

test.describe("without Google Drive", () => {
  test.use({ kind: "nodrive" });
  test("the conversation still works", async ({ page, google }) => {
    void google;
    await say(page, "Hello");
    await heard(page, "Something that slipped.");
    await page.getByRole("button", { name: "Learned" }).click();
    await heard(page, "I can't reach my notes in Google Drive right now");
  });
});

test.describe("with someone else's Google account", () => {
  test.use({ kind: "stranger" });
  test("signing in is refused and nothing is shown", async ({ page, google }) => {
    void google;
    await expect(page.getByText("This app belongs to someone else's Google account.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Connect Google" })).toBeVisible();
    expect((await page.request.get("/api/everything")).status()).toBe(401);
  });
});

test("another site can't make changes", async ({ request }) => {
  for (const path of ["/api/talk", "/api/undo", "/api/memory", "/api/read"]) {
    expect((await request.post(path, { data: {}, headers: { origin: "https://elsewhere.example" } })).status()).toBe(403);
    expect((await request.post(path, { data: { text: "hi", timeZone: "UTC", undo: "x", do: "forget", id: "x" }, headers: { origin: "http://localhost:3100" } })).status()).toBeGreaterThanOrEqual(400);
  }
  expect((await request.get("/api/everything")).status()).toBe(401);
});

test("when Google ends the sign-in, it asks to sign in again", async ({ page, google }) => {
  void google;
  await say(page, "Hello");
  await heard(page, "Something that slipped.");
  await page.context().clearCookies({ name: "getrdone_session" });
  await say(page, "Any newsletters?");
  await heard(page, "Google needs you to sign in again.");
  await expect(page.getByRole("button", { name: "Sign in again" })).toBeVisible();
});
