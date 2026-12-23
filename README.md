# Getrdone

A calm, conversation-first app for reaching inbox zero and acting on tasks.

So far it connects to Gmail and Google Tasks and shows a plain page for trying each action. The real screens come later.

- **Emails:** archive, move to a label, delete (to Trash), and draft a reply
- **Tasks:** add, complete and delete

Nothing happens until you press a button, and the page can undo the last action (except a saved draft).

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

## Run it

You need Node.js 22.12 or later.

```sh
npm install
cp .env.example .env.local   # then fill it in
npm run dev
```

In `.env.local`, paste the client ID and secret, set `ALLOWED_EMAIL` to your own Google address, and set `SESSION_SECRET` to the output of `openssl rand -hex 32`. Open <http://localhost:3000> and choose **Connect Google**.

**This repository is public.** Never commit `.env.local` or the client file Google lets you download. Both are ignored by git.

If you host the app, set `APP_URL` to its https address and add `<APP_URL>/auth/google/callback` as another redirect URI.

## How it handles your data

- It asks for `gmail.modify`, `tasks` and `drive.appdata`. The Drive permission reaches only a hidden folder that belongs to this app, not your files. It is where the app will keep what it learns. Google's Gmail permission also covers sending, but the app has no code that sends email. It can't delete email for good, only move it to Trash.
- Only the account in `ALLOWED_EMAIL` can use the app. Anyone else who signs in is turned away, and the access they gave is withdrawn.
- Mail and tasks are read when the page loads and are not stored.
- The sign-in is kept in an encrypted cookie in your browser. **Disconnect Google** withdraws the access at Google and deletes the cookie.

## Code

- `src/lib/google.ts`: reads the inbox and tasks
- `src/lib/changes.ts`: every change to an email or task, and how to undo it
- `src/lib/oauth.ts`: Google sign-in and tokens
- `src/app/page.tsx`: the temporary page for trying the connection, with its actions in `src/app/actions.ts`

Checks: `npm test`, `npm run typecheck`, `npm run build`.
