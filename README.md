# Getrdone

A calm, conversation-first app for reaching inbox zero and acting on tasks.

So far it connects to Gmail and Google Tasks, read-only, and shows a plain page that proves the connection works. The real screens come later.

## Set up Google (once)

Do all of this signed in to the Google account whose mail and tasks you want to use.

1. **Create a project** in the [Google Cloud console](https://console.cloud.google.com/projectcreate).
2. **Turn on both APIs** in that project: [Gmail](https://console.cloud.google.com/apis/library/gmail.googleapis.com) and [Google Tasks](https://console.cloud.google.com/apis/library/tasks.googleapis.com).
3. **Describe the app** under [Google Auth platform](https://console.cloud.google.com/auth/overview) > Get started. For the audience, choose **Personal**. Only the account that created the app can then sign in, and Google asks for no review. [This choice can't be changed later](https://support.google.com/cloud/answer/15549945).
   If Personal isn't offered, choose External and add yourself as a test user. Google will then ask you to sign in again every seven days.
4. **Create a client** under [Clients](https://console.cloud.google.com/auth/clients) > Create client, with the type **Web application**. Add this authorized redirect URI exactly:
   `http://localhost:3000/auth/google/callback`
5. Keep the client ID and client secret for the next part.

## Run it

You need Node.js 22.12 or later.

```sh
npm install
cp .env.example .env.local   # then fill it in
npm run dev
```

In `.env.local`, paste the client ID and secret, and set `SESSION_SECRET` to the output of `openssl rand -hex 32`. Open <http://localhost:3000> and choose **Connect Google**.

**This repository is public.** Never commit `.env.local` or the client file Google lets you download. Both are ignored by git.

If you host the app, set `APP_URL` to its https address and add `<APP_URL>/auth/google/callback` as another redirect URI.

## How it handles your data

- It asks for `gmail.readonly` and `tasks.readonly` only, so Google refuses any attempt to change something.
- Mail and tasks are read when the page loads and are not stored.
- The sign-in is kept in an encrypted cookie in your browser. **Disconnect Google** withdraws the access at Google and deletes the cookie.

## Code

- `src/lib/google.ts`: `readInbox` and `readTasks`, for the screens to build on
- `src/lib/oauth.ts`: Google sign-in and tokens
- `src/app/page.tsx`: the temporary connection page

Checks: `npm test`, `npm run typecheck`, `npm run build`.
