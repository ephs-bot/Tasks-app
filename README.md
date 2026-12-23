# Getrdone

A calm, conversation-first app for reaching inbox zero and acting on tasks.

You say what a session is for. Getrdone reads Gmail and Google Tasks, brings up what has slipped, and talks each thing through until it is removed, filed or acted on.

- **Talk:** the conversation. Every option says underneath what it will really do, nothing happens until you pick one, and most changes can be undone.
- **Groups:** things that belong to one pursuit come up together, five at most. You can read them, or your whole inbox, on one scrolling page.
- **Answers:** ask about anything in your mail. Tap the name of an email or task to open it, with the exact words the answer rests on.
- **Everything:** every open task and every email in your inbox, sorted into a few plain groups.
- **Learned:** what it has noticed about how you work. Correct or forget any of it.
- **Time:** start with "25 minutes, personal" and the minutes left are shown quietly. "Focus on this" leaves only one thing on the page while you do it.
- **Sound:** rain, wind, a coffee shop, a meditation bell and slow chords, alone or together, and four keyboard sounds for typing. [Credits](public/sounds/CREDITS.md).
- **Look:** five backgrounds and four typefaces. You can also type "candle please, with the book font".

It writes a reply only when you ask, saves it as a Gmail draft, and has no code that sends email.

## Set up Google (once)

Do all of this signed in to the Google account whose mail and tasks you want to use.

1. **Create a project and client together** on Google's [personal setup page](https://console.cloud.google.com/auth/overview/personal). Choose a new project and the type **Web application**. In this mode [only the account that created it can sign in](https://support.google.com/cloud/answer/15544987), and Google asks for no review.
2. **Copy the client ID and client secret** before closing the window. Google shows the full secret only once.
3. **Set the redirect URI** exactly as below. If the setup page doesn't ask for it, open the client under [Clients](https://console.cloud.google.com/auth/clients) and add it there:
   `http://localhost:3000/auth/google/callback`
4. **Turn on three APIs** in that project: [Gmail](https://console.cloud.google.com/apis/library/gmail.googleapis.com), [Google Tasks](https://console.cloud.google.com/apis/library/tasks.googleapis.com) and [Google Drive](https://console.cloud.google.com/apis/library/drive.googleapis.com).

Use a project of its own. Disconnecting Getrdone withdraws access for [every client in the same project](https://developers.google.com/identity/protocols/oauth2/web-server).

### If the personal setup page doesn't work for you

[Create a project](https://console.cloud.google.com/projectcreate), then open [Google Auth platform](https://console.cloud.google.com/auth/overview) > Get started and choose **External**. Add your own address as a test user under [Audience](https://console.cloud.google.com/auth/audience), create a **Web application** client, and follow steps 2 to 4 above.

While the app's status is Testing, Google asks you to sign in again [every seven days](https://support.google.com/cloud/answer/15549945). Publishing it is meant to end that, but [some people find the Publish app button disabled](https://discuss.google.dev/t/google-auth-platform-publish-app-disabled-for-external-testing-personal-use-oauth-app/402925).

## Set up Claude (once)

The conversation uses Claude Opus 5.6 through the Claude API, which needs its own key.

1. If you have a Claude Max, Ultra or Team plan, [claim its monthly API credits](https://support.claude.com/en/articles/17154008-monthly-api-credits-for-max-ultra-and-team-plans) first. On other plans, add credit in the [Claude Console](https://platform.claude.com/settings/billing).
2. Create a key under [API keys](https://platform.claude.com/settings/keys), in the organization that holds the credits. You can set a monthly spending limit there too.

## Run it

You need Node.js 22.12 or later.

```sh
npm install
cp .env.example .env.local   # then fill it in
npm run dev
```

In `.env.local`, paste the client ID and secret and the Claude key, set `ALLOWED_EMAIL` to your own Google address, and set `SESSION_SECRET` to the output of `openssl rand -hex 32`. Open <http://localhost:3000> and choose **Connect Google**.

**This repository is public.** Never commit `.env.local` or the client file Google lets you download. Both are ignored by git.

If you host the app, set `APP_URL` to its https address and add `<APP_URL>/auth/google/callback` as another redirect URI.

## How it handles your data

- It asks for `gmail.modify`, `tasks` and `drive.appdata`. The Drive permission reaches only a hidden folder that belongs to this app, not your files. It is where the app keeps what it learns. Google's Gmail permission also covers sending, but the app has no code that sends email. It can't delete email for good, only move it to Trash.
- Only the account in `ALLOWED_EMAIL` can use the app. Anyone else who signs in is turned away, and the access they gave is withdrawn.
- To hold the conversation, it sends Anthropic the senders, subjects and ages of the emails in your inbox with a short preview of recent ones, your open tasks, and the full text of anything you discuss. Web pages you ask about are read through Anthropic too.
- No server or database keeps your mail. The conversation is held in your browser tab, and closing the tab ends it.
- Emails and web pages can try to trick an assistant. Claude can therefore only offer changes. The app checks each one, describes it in its own words, and carries it out after you pick it or agree to it.
- The sign-in is kept in an encrypted cookie in your browser. **Disconnect Google** withdraws the access at Google and deletes the cookie.

## Code

- `src/lib/google.ts`: reads the inbox and tasks
- `src/lib/changes.ts`: every change to an email or task, and how to undo it
- `src/lib/oauth.ts`: Google sign-in and tokens
- `src/lib/assistant`: the conversation, what it can offer, and the instructions Claude gets
- `src/lib/memory`: what the app has learned, kept in Google Drive
- `src/components`: the screens

Checks: `npm test`, `npm run typecheck`, and `npm run test:e2e`, which builds the app and uses it in a browser at desktop and phone sizes with stand-ins for Google and Claude. For the last one, run `npx playwright install chromium` once.
