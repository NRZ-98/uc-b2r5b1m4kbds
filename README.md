# Zolz Dash

A private home-screen web app for two iPhones: each other's time, plans, tasks and what's next, at a glance.
v1 has the Dashboard (clocks, status, best time to call, Now and Next, timeline, Next time together,
trip countdowns), the Calendar (two-way with Apple Calendar), To-do, Reminders, Notes and Trips.

It is free to run: Cloudflare Pages, Cloudflare Access (login), one Cloudflare Worker and Notion, all on
free plans. No paid Apple developer account and no Mac build step. No tracking, no analytics,
no third-party scripts, every page is `noindex`.

> The repository is public, so it holds **code only**. No names of real calendars, no emails,
> no Apple IDs, no passwords, no tokens. Tests and the demo use fake data.

## Try it with fake data

```sh
npm install
npm test                 # all tests, fake data only
npm run dev              # then open http://localhost:8788/?demo=1
```

`?demo=1` shows a demo with fake data. Without it, the local server uses `DEV_PERSON` from
`.dev.vars` (copy `.dev.vars.example`; that file is git-ignored).

## How it fits together

| Part | Where | What it does |
|---|---|---|
| The app | `public/` | Home-screen web app (PWA), iPhone look, light and dark |
| Shared logic | `public/lib/` | Time zones, sunrise, travel, status, call slots, alerts, calendar reading |
| The three colours | `public/config/colors.js` | Naim `#34C759`, Annaliese `#007AFF`, Joint `#FF3B30` |
| People and defaults | `public/config/people.js` | Home cities, bedtime, wake times, work hours, keywords |
| API | `functions/` | Cloudflare Pages Functions on the same site, so the login cookie works |
| Sync | `worker/` | Cron Worker every 5 minutes: Apple Calendar, Notion, alerts |
| Server helpers | `server/` | Login checks, CalDAV, Notion, push, storage |
| Step 0 test | `scripts/caldav-test/` | Private CalDAV test you run on your own computer |

Endpoints: `GET /api/state`, `POST /api/plans`, `GET/POST /api/settings`, `POST /api/awake` (Shortcut token),
`GET /api/push/key`, `POST /api/push/subscribe`, `POST /api/sync/approve`, `GET/POST/PATCH /api/tasks`,
`/api/reminders`, `/api/notes`, `/api/trips`, `POST /api/reminders/sync` (Shortcut token), and the optional
backup feed `GET /feed/<secret>`.

## Changing things

Ask Claude Code in plain English, for example "make Joint purple", "change Naim's work hours to 8 to 5",
or "add Perth to the city list". Common places:

- Colours: `public/config/colors.js` (one file).
- Default times and keywords: `public/config/people.js`. Each person can also change their own in Settings.
- Cities for travel and sunrise: `public/lib/cities.js`.

Run `npm test` after a change. Never commit real data.

## Where secrets live

Only in Cloudflare, as secrets. Never in this repo, Notion or chat. `docs/SETUP.md` has the exact commands.

| Secret | Used by | What |
|---|---|---|
| `PERSON_EMAILS` | Pages | JSON mapping the two login emails to `naim` / `annaliese` |
| `ACCESS_AUD`, `ACCESS_TEAM_DOMAIN` | Pages | Cloudflare Access application audience and team domain |
| `ICLOUD_ID_NAIM`, `ICLOUD_APP_PASSWORD_NAIM` | Pages, Worker | Naim's Apple ID and "Zolz" app-specific password |
| `ICLOUD_ID_ANNALIESE`, `ICLOUD_APP_PASSWORD_ANNALIESE` | Pages, Worker | Annaliese's |
| `CALENDAR_MAP` | Pages, Worker | Optional: which calendars are whose, by name |
| `NOTION_TOKEN`, `NOTION_DB_IDS` | Pages, Worker | Notion integration and the five database ids |
| `VAPID_PRIVATE_KEY` | Pages, Worker | Push key (made by `scripts/make-secrets.mjs`) |
| `AWAKE_TOKEN_NAIM`, `AWAKE_TOKEN_ANNALIESE` | Pages | "Alarm stopped" Shortcut tokens (32 random bytes) |
| `SYNC_TOKEN_NAIM` | Pages | Reminders bridge Shortcut token |
| `FEED_TOKEN` | Pages | Optional backup feed address |
| `APP_ORIGIN` | Pages, Worker | The Zolz address, e.g. `https://zolz-dash.pages.dev` |

To rotate a token: run `node scripts/make-secrets.mjs` again (or `wrangler pages secret put` one name) and
update the Shortcut.

## Deploy (only after Naim says yes)

```sh
npx wrangler login
npx wrangler kv namespace create ZOLZ_KV         # put the id in wrangler.toml and worker/wrangler.toml
npx wrangler pages project create zolz-dash --production-branch main
npx wrangler pages deploy public --project-name zolz-dash --branch main
npx wrangler deploy --config worker/wrangler.toml
node scripts/check-login.mjs https://zolz-dash.pages.dev   # must say nothing is shown without login
```

## Roll back

- App and API: Cloudflare dashboard, Workers & Pages, zolz-dash, Deployments, pick the last good one, "Rollback".
- Cron Worker: `npx wrangler rollback --config worker/wrangler.toml`.
- Stop syncing at once: `npx wrangler triggers deploy --config worker/wrangler.toml` after removing the cron line,
  or pause the Worker in the dashboard. Apple Calendar keeps everything; nothing is lost.

## Free-plan limits

Workers Free: 100,000 requests a day, 10 ms CPU per cron run, 50 outgoing requests per run. KV Free: 1,000
writes a day. The Worker reads a calendar only when its ctag changed and writes to KV only when content
changed (about 290 writes a day for the status, plus changes). Check CPU in the dashboard (Worker, Metrics,
CPU time) in the first days. If a run goes over, split the work across more cron triggers (one per calendar).

## Safety rules built in

- Calendars stay private: iCloud CalDAV with app-specific passwords. No public calendar links.
- The first real sync waits for Naim's OK after a dry run (Settings shows what would change).
- Never mass-deletes: more than 3 deletions in one run stops the run until Naim allows it once.
- Alerts are held while the person is asleep and delivered when they wake.
- Shortcut endpoints need a 32-byte token, compared in constant time, never logged, 10 calls a minute.
