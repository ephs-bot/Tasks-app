# Getrdone

A calm, conversation-first app for reaching inbox zero and acting on tasks.

You say what a session is for. Getrdone reads Gmail and Google Tasks, brings up what has slipped, and talks each thing through until it is removed, filed or acted on.

- **Talk:** the conversation. Every option says underneath what it will really do, nothing happens until you pick one, and most changes can be undone.
- **Everything:** every open task and your newest emails, sorted into a few plain groups.
- **Learned:** what it has noticed about how you work. Correct or forget any of it.
- **Look:** five backgrounds and four typefaces. You can also type "candle please, with the book font".

It saves reply drafts in Gmail and has no code that sends email.

## Set up Google (once)

Do all of this signed in to the Google account whose mail and tasks you want to use.

1. **Create a project** in the [Google Cloud console](https://console.cloud.google.com/projectcreate).
2. **Turn on three APIs** in that project: [Gmail](https://console.cloud.google.com/apis/library/gmail.googleapis.com), [Google Tasks](https://console.cloud.google.com/apis/library/tasks.googleapis.com) and [Google Drive](https://console.cloud.google.com/apis/library/drive.googleapis.com).
3. **Describe the app** under [Google Auth platform](https://console.cloud.google.com/auth/overview) > Get started. For the audience, choose **Personal**. Only the account that created the app can then sign in, and Google asks for no review. [This choice can't be changed later](https://support.google.com/cloud/answer/15549945).
   If Personal isn't offered, choose External and add yourself as a test user. Google will then ask you to sign in again every seven days.
4. **Create a client** under [Clients](https://console.cloud.google.com/auth/clients) > Create client, with the type **Web application**. Add this authorized redirect URI exactly:
   `http://localhost:3000/auth/google/callback`
5. Keep the client ID and client secret for the next part.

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

In `.env.local`, paste the client ID and secret and the Claude key, and set `SESSION_SECRET` to the output of `openssl rand -hex 32`. Open <http://localhost:3000> and choose **Connect Google**.

**This repository is public.** Never commit `.env.local` or the client file Google lets you download. Both are ignored by git.

If you host the app, set `APP_URL` to its https address and add `<APP_URL>/auth/google/callback` as another redirect URI.

## How it handles your data

- It asks for `gmail.modify`, `tasks` and `drive.appdata`. The Drive permission reaches only a hidden folder that belongs to this app, not your files. It is where the app keeps what it learns. Google's Gmail permission also covers sending, but the app has no code that sends email. It can't delete email for good, only move it to Trash.
- To hold the conversation, it sends Anthropic the senders, subjects and previews of your newest emails, your open tasks, and the full text of anything you discuss. Web pages you ask about are read through Anthropic too.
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
