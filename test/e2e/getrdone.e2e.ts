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
const pick = (page: Page, label: string) => page.getByRole("button", { name: new RegExp(`^${label}`) }).click();
const heard = (page: Page, text: string | RegExp) => expect(page.getByText(text).last()).toBeVisible();

async function nothingSpills(page: Page) {
  expect(await page.evaluate(() => {
    const wide = [...document.querySelectorAll<HTMLElement>(".app main *, .app footer *, .looks *")].filter((e) => !e.closest("svg") && !e.closest(".sr") && !e.classList.contains("sr") && e.getBoundingClientRect().right > innerWidth + 1);
    return [document.documentElement.scrollWidth > innerWidth, wide.map((e) => e.outerHTML.slice(0, 80))];
  })).toEqual([false, []]);
}

/** Puts a meter in front of the speakers, and notes which key recordings were started. */
async function listen(page: Page) {
  await page.addInitScript(() => {
    const heard = ((window as never as { heard: object }).heard = { presses: [] as number[], meters: [] as AnalyserNode[] });
    const connect = AudioNode.prototype.connect as (this: AudioNode, to: AudioNode) => AudioNode;
    AudioNode.prototype.connect = function (this: AudioNode, to: AudioNode) {
      if (to === this.context.destination) {
        const meter = this.context.createAnalyser();
        connect.call(this, meter);
        heard.meters.push(meter);
      }
      return connect.call(this, to);
    } as never;
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (when, offset, duration) {
      if (duration) heard.presses.push(Math.round((offset ?? 0) / 0.15));
      start.call(this, when, offset, ...(duration ? [duration] : []));
    };
  });
  await page.reload();
}
type Heard = { heard: { presses: number[]; meters: AnalyserNode[] } };
const presses = (page: Page) => page.evaluate(() => (window as never as Heard).heard.presses);
const clear = (page: Page) => page.evaluate(() => void ((window as never as Heard).heard.presses.length = 0));
const loudness = (page: Page) =>
  page.evaluate(() =>
    Math.max(
      ...(window as never as Heard).heard.meters.slice(-1).map((meter) => {
        const wave = new Float32Array(meter.fftSize);
        meter.getFloatTimeDomainData(wave);
        return Math.sqrt(wave.reduce((sum, x) => sum + x * x, 0) / wave.length);
      }),
    ),
  );

test("a session: goal, draft, archive, task steps and undo", async ({ page, google }) => {
  await heard(page, /Good (morning|afternoon|evening)/);
  await page.getByRole("button", { name: "25 minutes, personal" }).click();
  await heard(page, "Something that slipped.");
  // Only the conversation shows, until the person taps the name of an email.
  await expect(page.getByText("Priya Raman")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Open in Gmail" })).toHaveCount(0);
  await page.getByRole("button", { name: "your paint order" }).click();
  await expect(page.getByRole("heading", { name: "Hallway paint: Harbor Grey or Fog?" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open in Gmail" })).toHaveAttribute("href", /mail\.google\.com.*m-paint/);
  await nothingSpills(page);
  await page.getByRole("button", { name: "Back to the conversation" }).click();
  await expect(page.getByText("archives this email")).toBeVisible();
  expect(labels(google(), "m-paint")).toContain("INBOX");

  // Choices are plain buttons, big enough for a finger, and writing is always open.
  await expect(page.getByPlaceholder("Or say it in your own words")).toBeVisible();
  const choice = page.getByRole("button", { name: /^Fog/ });
  await expect(choice).toHaveCSS("border-top-style", "solid");
  expect((await choice.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await choice.click();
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
  await heard(page, "Two things belong to the hallway");
  await expect(page.getByText("All six.")).toHaveCount(0);
  await page.getByRole("button", { name: "the paint" }).click();
  await expect(page.locator("article")).toHaveCount(1);
  await page.getByRole("button", { name: "Read all 2 on one page" }).click();
  await expect(page.locator("article")).toHaveCount(2);
  await heard(page, "Harbor Grey or Fog for the hallway?");
  await heard(page, "Move the hallway shelf before painting");
  await nothingSpills(page);
  await page.getByRole("button", { name: "Back to the conversation" }).click();
  await heard(page, "Two things belong to the hallway");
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
  await heard(page, "In March 2027, going by Sam's email.");
  await page.getByRole("button", { name: "Sam's email" }).click();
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
  await page.getByRole("button", { name: "That one" }).click();
  await expect(page.getByRole("link", { name: "Open in SharePoint" })).toBeVisible();
  await page.getByRole("button", { name: "Back to the conversation" }).click();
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
  await expect(page.getByText(/^This session has used about \$0\.\d\d of Claude\.$/)).toBeVisible();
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
  for (const background of ["Misty hills", "Dusk", "Forest", "Still water", "Raked sand", "First light", "Enso", "Candle", "Oat paper"]) {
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
});

test("a failed reply can be tried again, and a reload keeps the conversation", async ({ page, google }) => {
  void google;
  await say(page, "Hello");
  await heard(page, "Something that slipped.");
  await say(page, "please fail: invalid_request_error");
  await heard(page, "Claude couldn't accept this conversation (invalid_request_error, req_standin).");
  await expect(page.getByRole("button", { name: "Start a new session" })).toBeVisible();
  await say(page, "please fail: billing_error");
  await heard(page, "Your Anthropic credit or payment needs attention");
  await page.reload();
  await heard(page, "Your Anthropic credit or payment needs attention");
  await say(page, "Any newsletters?");
  await heard(page, "Four newsletters came in this week.");
  await expect(page.getByRole("button", { name: "See the 4 I mean" })).toBeVisible();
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
    expect((await page.request.post("/api/everything", { headers: { origin: "http://localhost:3100" } })).status()).toBe(401);
  });
});

test("another site can't make changes", async ({ request }) => {
  for (const path of ["/api/talk", "/api/undo", "/api/memory", "/api/read", "/api/everything"]) {
    expect((await request.post(path, { data: {}, headers: { origin: "https://elsewhere.example" } })).status()).toBe(403);
    expect((await request.post(path, { data: { text: "hi", timeZone: "UTC", undo: "x", do: "forget", id: "x" }, headers: { origin: "http://localhost:3100" } })).status()).toBeGreaterThanOrEqual(400);
  }
  expect((await request.post("/api/everything", { headers: { origin: "http://localhost:3100" } })).status()).toBe(401);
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

test("background sounds play, repeat and stop", async ({ page, google }) => {
  void google;
  await listen(page);
  await page.getByRole("button", { name: "Sound", exact: true }).click();
  const panel = page.getByRole("region", { name: "Sound" });
  await nothingSpills(page);
  for (const sound of ["Rain", "Wind", "Coffee shop", "Bell", "Slow chords"]) {
    await panel.getByRole("button", { name: sound }).click();
    await expect(page.locator("footer").getByRole("button", { name: sound })).toBeVisible();
    await expect.poll(() => loudness(page), sound).toBeGreaterThan(0.002);
    await panel.getByRole("button", { name: sound }).click();
    await expect(page.getByRole("button", { name: "Sound", exact: true })).toBeVisible();
  }

  // Two together, each with its own volume, which is kept.
  await panel.getByRole("button", { name: "Bell" }).click();
  await panel.getByRole("button", { name: "Rain" }).click();
  await expect(page.locator("footer").getByRole("button", { name: "2 sounds" })).toBeVisible();
  await nothingSpills(page);
  await expect.poll(() => loudness(page)).toBeGreaterThan(0.01);
  await page.waitForTimeout(2000);
  const usual = await loudness(page);
  await panel.getByRole("slider", { name: "Rain volume" }).fill("10");
  await expect.poll(() => loudness(page)).toBeLessThan(usual / 4);
  await panel.getByRole("button", { name: "Rain" }).click();
  await panel.getByRole("button", { name: "Rain" }).click();
  await expect(panel.getByRole("slider", { name: "Rain volume" })).toHaveValue("10");
  await panel.getByRole("button", { name: "Quiet" }).click();
  await expect(page.getByRole("button", { name: "Sound", exact: true })).toBeVisible();
  await expect.poll(() => loudness(page)).toBeLessThan(0.0001);

  await page.route("**/sounds/rain.mp3", (route) => route.fulfill({ body: "not a sound" }));
  await panel.getByRole("button", { name: "Rain" }).click();
  await expect(page.getByRole("button", { name: "Sound", exact: true })).toBeVisible();
});

test("typing sounds like the chosen keyboard, and the choice is kept", async ({ page, google }) => {
  void google;
  await listen(page);
  const line = page.getByRole("textbox").last();
  await line.pressSequentially("quiet");
  expect(await presses(page)).toEqual([]);

  await page.getByRole("button", { name: "Sound", exact: true }).click();
  for (const keys of ["Crisp", "Clicky", "Typewriter", "Soft"]) {
    const loaded = page.waitForResponse(`**/sounds/keys-${keys.toLowerCase()}.wav`);
    await page.getByRole("region", { name: "Sound" }).getByRole("button", { name: keys }).click();
    expect((await loaded).ok()).toBe(true);
  }
  await expect(page.locator("footer").getByRole("button", { name: "Keys" })).toBeVisible();
  await line.fill("");
  await expect.poll(async () => {
    await line.press("a");
    return (await presses(page)).length;
  }).toBeGreaterThan(0);

  // Fast typing: one sound for every key, none lost.
  await clear(page);
  await line.pressSequentially("the hallway shelf", { delay: 25 });
  await line.press("Backspace");
  const fast = await presses(page);
  expect(fast).toHaveLength(18);
  expect(fast.filter((slot) => slot === 8)).toHaveLength(2);
  expect(fast.at(-1)).toBe(10);

  // On-screen keyboards put text in without saying which key it was.
  await clear(page);
  const keyboard = await page.context().newCDPSession(page);
  for (const text of ["h", "i", " "]) await keyboard.send("Input.insertText", { text });
  expect((await presses(page)).length).toBe(3);
  expect((await presses(page)).at(-1)).toBe(8);

  await page.reload();
  await expect(page.locator("footer").getByRole("button", { name: "Keys" })).toBeVisible();
  await page.getByRole("textbox").last().click();
  await expect.poll(async () => {
    await page.getByRole("textbox").last().press("a");
    return (await presses(page)).length;
  }).toBeGreaterThan(0);
});

test("the time given to a session is shown quietly, and the bell marks its end", async ({ page, google }) => {
  void google;
  await page.clock.install();
  await listen(page);
  await page.getByRole("button", { name: "Sound", exact: true }).click();
  await page.getByRole("region", { name: "Sound" }).getByRole("button", { name: "Soft" }).click();
  await page.locator("footer").getByRole("button", { name: "Keys" }).click();
  await page.getByRole("button", { name: "25 minutes, personal" }).click();
  await heard(page, "Something that slipped.");
  await expect(page.getByText("25 minutes left")).toBeVisible();
  await page.clock.runFor("05:00");
  await expect(page.getByText("20 minutes left")).toBeVisible();
  await page.reload();
  await expect(page.getByText("20 minutes left")).toBeVisible();
  // Nothing is said about time later in a session.
  await say(page, "Any newsletters? I have an hour");
  await expect(page.getByText("20 minutes left")).toBeVisible();
  await page.clock.fastForward("20:01");
  await expect(page.getByText("Your 25 minutes are up.")).toBeVisible();
  await page.getByRole("button", { name: "5 more minutes" }).click();
  await expect(page.getByText("5 minutes left")).toBeVisible();
  await page.getByRole("button", { name: "Stop the clock" }).click();
  await expect(page.getByText(/minutes left/)).toHaveCount(0);
});

test("staying with one thing, then saying it is done", async ({ page, google }) => {
  await say(page, "An hour of work");
  await heard(page, "Something that slipped.");
  await expect(page.getByText("60 minutes left")).toBeVisible();
  await page.getByRole("button", { name: "Stop the clock" }).click();
  await say(page, "The hallway together");
  await heard(page, "Two things belong to the hallway");
  await page.getByRole("button", { name: "the shelf" }).click();
  await page.getByRole("button", { name: "Focus on this" }).click();
  await expect(page.getByRole("heading", { name: "Move the hallway shelf before painting" })).toBeVisible();
  await expect(page.getByText(/^Two things belong to the hallway/)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Open in Google Tasks" })).toBeVisible();
  await nothingSpills(page);
  await page.getByRole("button", { name: "Give it 10 minutes" }).click();
  await expect(page.getByText("10 minutes left")).toBeVisible();
  await page.getByRole("button", { name: "Back to the page" }).click();
  await heard(page, "Two things belong to the hallway");
  await expect(page.getByText("10 minutes left")).toBeVisible();

  // Saying so completes nothing until the person picks it.
  await page.getByRole("button", { name: "the shelf" }).click();
  await page.getByRole("button", { name: "Focus on this" }).click();
  await page.getByRole("button", { name: "I did it" }).click();
  await heard(page, "Well done.");
  expect(task(google(), "k-shelf").status).toBe("needsAction");
  await pick(page, "Complete it");
  await expect.poll(() => task(google(), "k-shelf").status).toBe("completed");
});

test("a conversation goes on after the app is updated", async ({ page, google }) => {
  void google;
  await say(page, "Hello");
  await heard(page, "Something that slipped.");
  await say(page, "update the app");
  await heard(page, "Good place to stop.");
  await say(page, "Any newsletters?");
  await heard(page, "Four newsletters came in this week.");
  await say(page, "Fog");
  await heard(page, "Priya only needs the one word.");
});

for (const [name, width, height] of [["a tablet on its side", 1180, 688], ["a tablet upright", 820, 1050], ["a small phone", 360, 600], ["a tablet with its keyboard up", 1180, 300], ["a phone with its keyboard up", 390, 380]] as const) {
  test(`there is always a place to answer on ${name}`, async ({ page, google }) => {
    void google;
    await page.setViewportSize({ width, height });
    const goal = page.getByRole("textbox", { name: "Your goal for this session" });
    await goal.click();
    await expect(goal).toBeInViewport({ ratio: 1 });
    const line = page.getByRole("textbox", { name: "Keep writing" });
    for (const words of ["25 minutes, the long version", "the long version again"]) {
      await say(page, words);
      await expect(page.getByRole("button", { name: /^Wait for the painter/ })).toBeEnabled();
      await expect(line).toBeInViewport({ ratio: 1 });
    }
    await page.locator("main").evaluate((main) => (main.scrollTop = 0));
    await expect(line).toBeInViewport({ ratio: 1 });
    await line.fill("one\ntwo\nthree\nfour\nfive\nsix\nseven\neight");
    await expect(page.getByRole("button", { name: "Say it" })).toBeInViewport({ ratio: 1 });
    await nothingSpills(page);
  });
}

test.describe("on an iPad", () => {
  /** Stands in for what Safari says can be seen, which a desktop browser never changes for a keyboard. */
  const seen = (page: Page, height: number, offsetTop = 0, tell = true) =>
    page.evaluate(([height, offsetTop, tell]) => {
      Object.assign(window.visualViewport!, { height, offsetTop });
      if (tell) window.visualViewport!.dispatchEvent(new Event("resize"));
    }, [height, offsetTop, tell] as const);
  const bottomOf = (page: Page) => page.getByRole("textbox", { name: "Keep writing" }).evaluate((line) => line.getBoundingClientRect().bottom);
  /** The app reaches every edge of the window, and the page behind it is the same color. */
  const nothingWhite = async (page: Page) =>
    expect(await page.evaluate(() => {
      const app = document.querySelector(".app")!;
      const { top, bottom } = app.getBoundingClientRect();
      return [top, bottom >= innerHeight, getComputedStyle(document.documentElement).backgroundColor === getComputedStyle(app).backgroundColor];
    })).toEqual([0, true, true]);

  test.beforeEach(async ({ page, google }) => {
    void google;
    await page.setViewportSize({ width: 1180, height: 688 });
    await page.addInitScript(() => {
      const view = Object.assign(new EventTarget(), { height: innerHeight, offsetTop: 0, scale: 1 });
      window.addEventListener("resize", () => (view.height = innerHeight));
      Object.defineProperty(window, "visualViewport", { value: view });
    });
    await page.reload();
    await say(page, "25 minutes, the long version");
    await expect(page.getByRole("button", { name: /^Wait for the painter/ })).toBeEnabled();
    await page.getByRole("textbox", { name: "Keep writing" }).click();
  });

  test("an on-screen keyboard opens and closes", async ({ page }) => {
    await seen(page, 280);
    await expect.poll(() => bottomOf(page)).toBeLessThanOrEqual(280);
    await nothingWhite(page);
    // Safari may move the page as well.
    await seen(page, 280, 150);
    await expect.poll(() => bottomOf(page)).toBeGreaterThan(280);
    expect(await bottomOf(page)).toBeLessThanOrEqual(430);
    await nothingWhite(page);
    // It closes, and Safari changes its numbers without saying so.
    await seen(page, 688, 0, false);
    await page.getByRole("textbox", { name: "Keep writing" }).blur();
    await expect.poll(() => bottomOf(page)).toBeGreaterThan(560);
    await nothingWhite(page);
  });

  test("a keyboard that is said to be there but isn't", async ({ page }) => {
    const line = page.getByRole("textbox", { name: "Keep writing" });
    await seen(page, 280);
    await expect.poll(() => bottomOf(page)).toBeLessThanOrEqual(280);
    await line.press("Shift+I");
    await expect.poll(() => bottomOf(page)).toBeGreaterThan(560);
    // Coming back to the line doesn't bring the gap back.
    await line.blur();
    await line.focus();
    await seen(page, 280);
    await page.waitForTimeout(1100);
    expect(await bottomOf(page)).toBeGreaterThan(560);
    await nothingWhite(page);
    // An on-screen keyboard does open later, and Safari moves the page for it.
    await seen(page, 280, 100);
    await expect.poll(() => bottomOf(page)).toBeLessThanOrEqual(380);
    // A touch below it shows that it has gone.
    await page.mouse.click(20, 600);
    await expect.poll(() => bottomOf(page)).toBeGreaterThan(560);
  });

  test("without a place to write chosen, and after turning or sharing the screen", async ({ page }) => {
    await page.getByRole("textbox", { name: "Keep writing" }).blur();
    await seen(page, 280);
    await page.waitForTimeout(1100);
    expect(await bottomOf(page)).toBeGreaterThan(560);
    for (const [width, height] of [[820, 1050], [507, 688], [1180, 688]] as const) {
      await page.setViewportSize({ width, height });
      await expect.poll(async () => Math.abs((await bottomOf(page)) - height + 65)).toBeLessThanOrEqual(65);
      await nothingWhite(page);
    }
  });
});
