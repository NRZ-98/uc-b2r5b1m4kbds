# Zolz Dash setup (for Naim and Annaliese)

One step at a time. Nothing here costs money. **Never paste a password, app-specific password, token or
key into chat, Notion or the repo.** Type them only into the Terminal prompt that asks for them (it hides
what you type) or into the Shortcut on your own phone.

You need: a Mac with Terminal and Node.js 22 or later (free from nodejs.org), and this repo downloaded.
Open Terminal in the repo folder and run `npm install` once.

## 0. Private CalDAV test (Naim, before anything else)

This checks that Apple's calendar server works from the Cloudflare runtime, on your own Mac.

1. Make the app-specific password (step 2 below), named **Zolz**.
2. Run `npm run caldav-test` (or ask Claude Code to start it on your Mac) and open http://localhost:8787.
3. Type your Apple ID and the Zolz password into the page's box. They stay only in the running test's
   memory on your Mac: never saved, logged or sent anywhere except to Apple. (Or put them in the
   git-ignored file `scripts/caldav-test/.dev.vars` as `ICLOUD_ID_NAIM=` and `ICLOUD_APP_PASSWORD_NAIM=`.)
4. Press **Run test**. Then add any event in Apple Calendar on your iPhone and press
   **I just added an event**. Wait for "Change seen after N seconds".
5. http://localhost:8787/result shows a summary with no secrets and no calendar names. Stop the test
   to forget the password.

## 1. Cloudflare account (Naim, free)

Sign up at dash.cloudflare.com. Then in Terminal: `npx wrangler login`.

Create the storage, the app and the Worker (copy the KV id it prints into `wrangler.toml` and
`worker/wrangler.toml`, replacing `REPLACE_WITH_KV_NAMESPACE_ID`):

```sh
npx wrangler kv namespace create ZOLZ_KV
npx wrangler pages project create zolz-dash --production-branch main
```

## 2. App-specific passwords (each of you)

On iPhone: Settings, your name, Sign-In & Security, App-Specific Passwords (or at account.apple.com).
Make one named **Zolz**. Keep it on screen and type it straight into the Terminal prompt below.
Annaliese can sit at Naim's Mac and type hers herself, so Naim never sees it.

## 3. The Joint calendar

In Apple Calendar on Naim's iPhone: Calendars, (i) next to the calendar called **Joint** (create it if
needed), Add Person, Annaliese, with **View & Edit**. Annaliese accepts. Zolz reaches Joint through
Naim's account.

If your calendars have other names, tell Zolz which is which (names only, no links):

```sh
npx wrangler pages secret put CALENDAR_MAP --project-name zolz-dash
npx wrangler secret put CALENDAR_MAP --config worker/wrangler.toml
```
and paste one line like:
`{"naim":{"calendars":["Home"],"work":["Work"]},"annaliese":{"calendars":["Home"],"work":["Shifts"]},"joint":"Joint"}`

## 4. Store the secrets

Easiest: run `node scripts/setup-box/index.mjs` (or `npm run setup-box`) and open http://localhost:8790.
It is a private page on your own Mac with one box per group (login emails, Apple, login lock, Notion,
app keys). Each value goes straight to Cloudflare as a hidden secret and is then forgotten: never
written to disk, printed or sent anywhere else. `APP_ORIGIN` and `CALENDAR_MAP` are not on that page;
set them with the commands below. The commands below are the manual way to do the same.

Each command asks for the value and hides it. Run each one and paste when asked.

```sh
# Who is who (the two login emails)
npx wrangler pages secret put PERSON_EMAILS --project-name zolz-dash
#   paste: {"naim's email":"naim","annaliese's email":"annaliese"}

# Apple (each person types their own)
npx wrangler pages secret put ICLOUD_ID_NAIM --project-name zolz-dash
npx wrangler pages secret put ICLOUD_APP_PASSWORD_NAIM --project-name zolz-dash
npx wrangler pages secret put ICLOUD_ID_ANNALIESE --project-name zolz-dash
npx wrangler pages secret put ICLOUD_APP_PASSWORD_ANNALIESE --project-name zolz-dash
npx wrangler secret put ICLOUD_ID_NAIM --config worker/wrangler.toml
npx wrangler secret put ICLOUD_APP_PASSWORD_NAIM --config worker/wrangler.toml
npx wrangler secret put ICLOUD_ID_ANNALIESE --config worker/wrangler.toml
npx wrangler secret put ICLOUD_APP_PASSWORD_ANNALIESE --config worker/wrangler.toml

# The app's own address (after step 6 you will know it, e.g. https://zolz-dash.pages.dev)
npx wrangler pages secret put APP_ORIGIN --project-name zolz-dash
npx wrangler secret put APP_ORIGIN --config worker/wrangler.toml

# Shortcut tokens, backup feed and the push key: made on your Mac and stored for you
node scripts/make-secrets.mjs
```

## 5. Notion (Naim)

1. notion.so/my-integrations, New integration, name it Zolz, Internal. Copy its token (do not paste it
   anywhere except the prompts below).
2. Make an empty page called "Zolz data". Open it, ••• menu, Connections, add Zolz. This limits the
   integration to the Zolz databases only.
3. Run `node scripts/notion-setup.mjs <link to that page>` and paste the token when asked (hidden).
   It creates Plans, Tasks, Reminders, Notes and Trips, and prints `NOTION_DB_IDS`.
4. Store both:
   ```sh
   npx wrangler pages secret put NOTION_TOKEN --project-name zolz-dash
   npx wrangler secret put NOTION_TOKEN --config worker/wrangler.toml
   npx wrangler pages secret put NOTION_DB_IDS --project-name zolz-dash
   npx wrangler secret put NOTION_DB_IDS --config worker/wrangler.toml
   ```

## 6. Login with Cloudflare Access (Naim, free)

Cloudflare dashboard, Zero Trust (choose the Free plan: Cloudflare asks for a payment card even on the Free plan, but does not charge it), Access, Applications, Add,
Self-hosted:

- Application domain: `zolz-dash.pages.dev` **and** `*.zolz-dash.pages.dev` (this covers preview addresses).
- Session duration: **1 week** (7 days).
- Identity: One-time PIN (emailed code).
- Policy "Us": Allow, Include, Emails: the two emails only. A third email is refused.
- Add a second policy "Shortcuts", action **Bypass**, for the paths `/api/awake`, `/api/reminders/sync`
  and `/feed/*` only (they check their own secret token).

Copy the Application Audience (AUD) tag and your team domain (like `yourteam.cloudflareaccess.com`):

```sh
npx wrangler pages secret put ACCESS_AUD --project-name zolz-dash
npx wrangler pages secret put ACCESS_TEAM_DOMAIN --project-name zolz-dash
```

Preview deployments: only deploy the `main` branch (the commands below do). Access also covers every
preview address, and the API refuses any request without a valid Access login.

## 7. Deploy (only when Naim says go)

```sh
npx wrangler pages deploy public --project-name zolz-dash --branch main
npx wrangler deploy --config worker/wrangler.toml
node scripts/check-login.mjs https://zolz-dash.pages.dev
```

The first run of the Worker is a **dry run**: open Zolz, Settings, Calendar sync, read what would change,
and press "Looks right: start syncing".

## 8. On each iPhone

1. Open the Zolz address in Safari and log in with the emailed code (once a week).
2. Share, Add to Home Screen. Open Zolz from the icon.
3. Settings (gear on the Dashboard), Phone alerts, Allow notifications. Needs iOS 18.4 or later and the
   app opened from the icon.

## 9. Shortcuts (optional, steps are in the Notion build plan appendices)

- **Alarm stopped** (Appendix D): Automation, Alarm, Is Stopped, Get Contents of URL
  `<Zolz address>/api/awake`, POST, header `X-Zolz-Token` = your own Alarm stopped token from step 4.
- **Zolz Sync** for the shared Reminders list (Appendix A and B), with header `X-Zolz-Token` =
  Naim's Zolz Sync token, posting to `<Zolz address>/api/reminders/sync`.
- **Add to Zolz** for Siri (Appendix C).


## If something breaks

- Red "Sync broken" banner: Apple rejected a password (make a new Zolz app-specific password and store it
  again, step 4), or the Worker has not synced for 30 minutes (check the Worker in the dashboard).
- Roll back: see README, "Roll back".
