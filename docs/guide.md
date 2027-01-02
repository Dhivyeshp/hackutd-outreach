# SPARK guide

How SPARK works inside, how to set it up and how to run it. For a tour with pictures, see the [README](../README.md).

HackUTD organizers send personalized outreach emails to their assigned contacts from their **own** @acmutd.co Gmail, in one or two clicks. Two kinds of outreach run side by side, each with its own list, template, review queue and pause button:

| | Faculty | Sponsors |
|---|---|---|
| Who | Professors at universities | Companies |
| CSV email column | `email` | `best_email` |
| Greeting | `Hi Professor Smith` | `Hi Acme team` (or `Hi Jane` if a contact name exists) |
| Default verification | `unknown` (sent only if you allow it) | `valid` |
| Template row | `default` | `sponsor` |

## Contents

- [How it works](#how-it-works)
- [Architecture](#architecture)
- [A contact's life](#a-contacts-life)
- [What happens every 15 minutes](#what-happens-every-15-minutes)
- [Pauses and safety](#pauses-and-safety)
- [Keeping data safe](#keeping-data-safe)
- [Data model](#data-model)
- [Screens](#screens)
- [Install and notifications](#install-and-notifications)
- [Local setup](#local-setup)
- [Google Cloud setup](#google-cloud-setup)
- [Deploy (Vercel)](#deploy-vercel) and [releases](#releases)
- [Day-to-day](#day-to-day)
- [Logistics: food, swag and in-kind](#logistics-food-swag-and-in-kind)
- [Templates](#templates)
- [Limits and auto-pauses](#limits-and-auto-pauses)
- [Reply, bounce and opt-out tracking](#reply-bounce-and-opt-out-tracking)
- [Error codes](#error-codes)
- [Project layout](#project-layout)
- [Tests](#tests)

## How it works

- **Leads** paste the contacts sheet in (or upload a CSV). Its "Assigned to" column decides each contact's POC.
- **Organizers** sign in and click **Connect Gmail** once.
- **Teams:** everyone is on Marketing (faculty), Industry (sponsors) or both, and sees nothing from a team they aren't on: no contacts, emails, chats, notices or counts. The server checks this on every request. Someone on no team only sees a page telling them to ask a lead.
- **Team leads** run one team: they import, assign, edit the template, approve and see results for the team they lead. **Super admins** see and run every team, plus the Team page, where each person's access is set.
- On **Contacts**, tick people or type a number like 50 and press **Select**, then **Email these 50**. Each email goes out from that contact's POC. A lead can send for everyone on their team; an organizer can send only to their own contacts. Hold Shift while ticking to pick a range. **Change status to…** and, for leads, **Change POC to…** act on everyone picked. People SPARK already emailed are left out of a change to **Not contacted**.
- The first emails of a send go out straight away. The cron below sends the rest.
- A cron hits `/api/cron/send` every 15 minutes from 8am to 7pm. Each organizer inside their 8am-7pm window sends a small batch (8-16s random gaps, about 22 per run, so roughly 90 an hour each).
- A cron hits `/api/cron/track` every 30 minutes from 8am to 7pm to detect replies, bounces and opt-outs.
- **Welcome tour:** opens once for everyone, with extra steps for leads and super admins, and again with only the new steps after a promotion. **Show me around** in the account menu replays it.
- **Dev mode** (super admins, in the account menu) shows SPARK as someone on the team. It is read-only, and that person's own Gmail and chats about it stay closed. The server enforces both in `src/lib/view-as.ts`.
- The **Marketing | Industry | Logistics** switch at the bottom left (M, I and L, only for admins and people on more than one team) picks whose list you are looking at: Marketing runs the faculty emails, Industry runs sponsorships, Logistics runs vendors. Your choice is remembered in your browser.
- No open or click tracking. Every email gets a "reply STOP" line and the mailing address from the template.

## Architecture

```mermaid
flowchart LR
    subgraph Browser
      UI[Organizer and admin screens]
    end
    subgraph Vercel
      API[Next.js API routes]
      SEND["/api/cron/send"]
      TRACK["/api/cron/track"]
    end
    CRON[cron-job.org] -- "every 15 min, Bearer CRON_SECRET" --> SEND
    CRON -- "every 30 min" --> TRACK
    UI -- "session cookie" --> API
    API --> DB[(Neon Postgres)]
    SEND --> DB
    TRACK --> DB
    SEND -- "gmail.send as the organizer" --> GMAIL[Gmail API]
    TRACK -- "gmail.readonly" --> GMAIL
    API -- "gmail.modify, for your own mail" --> GMAIL
    API -- "Google sign-in" --> GAUTH[Google OAuth]
```

Cron routes answer `202` right away and do the work in the background (`after()` from `next/server`), so cron-job.org's 30 second timeout never matters. Add `?wait=1` to run synchronously when debugging, at any time of day.

## A contact's life

```mermaid
stateDiagram-v2
    [*] --> PENDING: CSV import
    [*] --> INVALID: bad email or verified invalid
    PENDING --> QUEUED: Send to selection (no approval needed)
    PENDING --> IN_REVIEW: Send to lead for approval
    IN_REVIEW --> QUEUED: lead approved, POC picked a time
    IN_REVIEW --> PENDING: Sent back / Take back
    QUEUED --> PENDING: Pull back
    PENDING --> SKIPPED: Skip
    QUEUED --> SKIPPED: Skip
    QUEUED --> SENDING: engine claims it (atomic)
    SENDING --> SENT: Gmail accepted
    SENDING --> ERROR: failed, or stuck over 30 min
    SENT --> REPLIED: reply found
    SENT --> OPTED_OUT: reply says stop
    SENT --> BOUNCED: mailer-daemon notice
    REPLIED --> OPTED_OUT: reply says stop
```

The `QUEUED -> SENDING` step is a single conditional update, so two overlapping runs can never send the same contact twice. Contacts stuck in `SENDING` are never retried automatically, because they may have been delivered.

## What happens every 15 minutes

```mermaid
flowchart TD
    A[Cron hits /api/cron/send] --> B{Project quota or global pause?}
    B -- yes --> Z[Skip run]
    B -- no --> C{Another run holds the lease?}
    C -- yes --> Z
    C -- no --> D{Global bounce rate over 3%?}
    D -- yes --> P[Pause everyone, raise alert]
    D -- no --> E[Load faculty and sponsor templates]
    E --> F[Find organizers: Gmail connected, not paused, not disabled, have QUEUED contacts]
    F --> G[For each organizer, in parallel]
    G --> H{Inside 8am-7pm in their timezone?}
    H -- no --> Z2[Skip organizer]
    H -- yes --> I{User bounce rate over 3%?}
    I -- yes --> P2[Pause that organizer]
    I -- no --> J["Work out allowance: rolling 24h cap, ramp, pace, 30/min"]
    J --> K["Take the next N QUEUED contacts, skipping any paused kind"]
    K --> L[Send one, wait 8-16s, re-check pauses, repeat]
    L --> M[Log the send and its quota cost]
```

Each send picks the template for that contact's kind, so sponsors and faculty can be in the same batch and still get the right email.

## Pauses and safety

Pauses stack. Any one of them stops that organizer's sends.

```mermaid
flowchart TD
    G["Global pause (admin, bounce rate, Gmail limits, quota)"] --> T["Team pause: Marketing or Industry (lead)"]
    T --> U["Organizer pause (manual, admin, bounce rate, rate limit, daily limit)"]
    U --> K["Per-kind pause: Faculty only, or Sponsors only"]
    K --> S[Emails go out]
```

- Every pause is about **automatic emails** only: the first emails waiting in the queue. Writing and replying by hand always work, like in Gmail, whatever is paused and whatever the daily limit says.
- **Turn off for everyone** (a global pause) and **Turn on for everyone** are for super admins, on **Results**. **Turn off for Industry** or **Marketing** is for that team's leads.
- Turning anything back on first shows how many emails it lets go, from how many people's Gmail and with which subject. Above 50 it also takes a tick. The server refuses a resume that would send more than the person was shown.
- **Per-kind pause** is the button on the organizer dashboard. With **Sponsors** selected it reads **Pause sponsors**, and faculty keeps sending. Switch to **Faculty** and it pauses faculty only. A paused kind shows **Resume** instead and a "Sponsors paused" badge.
- Safety and admin pauses can never be cleared by the organizer.

## Keeping data safe

Who can get in:

- Only people on the Team page, with an `@acmutd.co` Google account. There are no passwords in SPARK to steal. Every request looks the person up again, so someone who is removed is out at once.
- An organizer sees their own contacts, a lead their team's, a super admin everyone's. Nobody sees another person's Gmail, unless that person tags them on an email.
- Gmail keys are stored encrypted (AES-256-GCM) with `ENCRYPTION_KEY`, which is only in Vercel. A copy of the database alone can't open anyone's Gmail. Disabling someone also hands their key back to Google.
- Emails from strangers are shown in a frame that can't run scripts, and uploads can't be web pages.

`npm run pentest` attacks a built copy of SPARK on a throwaway database, on every push. It finds every API route by itself and tries it signed out, with forged, altered, expired and removed sign-ins, as organizers and leads from elsewhere, and from other websites. It reads everything an outsider can reach looking for one organizer's data, and tries to change it or to become an admin. `npm audit` stops a release when a package the site runs on has a known serious hole, and `.github/workflows/holes.yml` looks again every Monday.

No test proves nobody can ever get in. What it can't cover is outside the code: turn on 2-step verification for every Google, GitHub, Vercel and Neon account, never paste keys in chats or emails, and replace any key that was.

If something looks wrong: change `NEXTAUTH_SECRET` in Vercel and redeploy to sign everyone out, disable the account on the Team page, then replace the database password in Neon.

## Data model

```mermaid
erDiagram
    USER ||--o{ CONTACT : "is assigned"
    USER ||--o{ SEND_LOG : sends
    CONTACT ||--o{ SEND_LOG : "gets"
    USER {
      string email
      enum role "ADMIN or ORGANIZER"
      enum_array teams "FACULTY, SPONSOR"
      enum_array leads "always within teams"
      bool paused
      enum_array pausedKinds "FACULTY, SPONSOR"
      int dailyCap
      string senderTitle
    }
    CONTACT {
      string email
      enum kind "FACULTY or SPONSOR"
      enum status
      enum verification
      string company
      string website
      string industry
    }
    CAMPAIGN {
      string id "default = faculty, sponsor = sponsors"
      string subject
      string htmlBody
      bool allowNonValid
    }
    SEND_LOG {
      string result
      int quotaUnits
    }
```

Other tables: `Comment` (team chat), `Notice` (who was told about a message, and whether they were tagged), `QuotaUsage` (daily Gmail quota estimate), `ProcessedMessage` (replies already handled), `Setting` (global pause, leases, bounce baselines, what each person let SPARK do in their Gmail, what they snoozed, which Gmail draft an unfinished email is in) and `Alert` (admin dashboard alerts).

## Screens

| Route | Who | What |
|---|---|---|
| `/` | Everyone | Your numbers, replies to sort, next email, test email, pause/resume |
| `/contacts` | Everyone | The contact sheet, with a tab for each imported sheet: filter, edit cells, pick people, send. Leads see their team's, organizers see their own |
| `/activity` | Everyone | **Sent mail**: the state of every email, past sends, retry or cancel, scheduler health |
| `/review` | Everyone | Approve drafts one by one instead of sending from Contacts |
| `/admin/approvals` | Lead | Approve or send back POCs' emails, and see where everyone stands |
| `/admin` | Lead | **Results**: totals, A/B test, numbers per POC, pause the team (lead) or everyone (super admin) |
| `/admin/import` | Lead | Paste a Google Sheet or upload a CSV, match POCs, share out contacts with no POC |
| `/admin/organizers` | Admin | **Team**: invite, choose access, pause, disable, daily limit, title |
| `/admin/template` | Lead | Subject, body or HTML, A/B versions, live preview |

### Contact status and email state

Two separate things. **Status** is the relationship, like the sheet's Status column: Not contacted, Reached out, Interested, Confirmed, Ghosted, Rejected. **Email state** is what happened to the email SPARK sent.

- Only **Not contacted** people are picked by default. **Reached out** and **Ghosted** need a tick in the send window.
- **Interested**, **Confirmed** and **Rejected** never get the template, even if they were already queued.

| Email state | Meaning |
|---|---|
| Waiting | Queued. The Details column says why if something is holding it |
| Sent | Gmail accepted it. Too soon to rule out a bounce |
| Delivered | An inbox check at least 24 hours later found no bounce. Gmail does not say whether it was the inbox or spam |
| Bounced / Failed | It did not arrive, with the reason |

If **Sent mail** shows a red scheduler warning, cron-job.org has stopped calling SPARK.

**Alerts.** `.github/workflows/watch.yml` asks `/api/health` five times a day, and GitHub emails whoever last changed its schedule when the site is down, the database can't be reached, cron-job.org stopped calling, or a job fails every time. Each run that fails sends another email until it is fixed. To test it: GitHub > Actions > Watch > Run workflow, and tick the drill. GitHub turns schedules off after 60 days without a commit and emails first: press **Enable workflow** there to keep it. `/api/health` reads the database at most once every ten minutes and never at night.

## Install and notifications

**Download for Mac** and **Download for Windows** are on the landing page and in the menu. Both lead to `/download`, which starts the download by itself and shows how to open the app. It fetches `SPARK.dmg` or `SPARK-Setup.exe` from the newest GitHub release. The app (`desktop/`, Electron) shows the live site in its own window, so changes to SPARK reach it without a new download. Google doesn't allow signing in inside an app, so the app opens the person's browser and gets a code back that works once, for one minute, only for the app that asked.

Notifications have a sound of their own, `desktop/spark-notify.wav` (made for SPARK, so there is no license to mind). A Mac plays it with the notification, so Focus and the volume in System Settings count. On Windows the app plays it itself, also during Do not disturb. View > Notification sound turns it off.

The app isn't signed with an Apple or Microsoft certificate, so each computer warns the first time. On a Mac: System Settings, Privacy & Security, Open Anyway. It looks for news about every minute and a half while running, day and night, without waking the database (see [Notifications without the database](#notifications-without-the-database)). On a Mac it keeps running after the window is closed, until Quit; on Windows closing the window quits it.

The app has its own right-click menu (`desktop/main.js`): spelling suggestions, cut, copy and paste, link addresses, and copying or saving a picture. It works inside an email too. Downloads ask where to save, and a picture attached to an email opens in a small window of the app, because the browser isn't let in to see it.

**Print** at the top of a conversation, Cmd or Ctrl+P, and File > Print in the app all print the subject and every email in full (`src/components/PrintButton.tsx`). The emails go in a hidden page of their own for it, because a browser can't split the frames they are shown in between two sheets. On other pages File > Print prints the window as it looks.

**Updates.** A page left open asks `/version`, a plain file made with each build, every ten minutes while someone is looking and when they come back. It never touches the database. If the live release is another one, a bar offers **Reload**. If the installed app is older than `APP` in `src/lib/new-version.ts`, the bar offers **Download** instead. Every app version since 1.0.0 says which one it is, so old copies see it too.

To release a new app version, raise `version` in `desktop/package.json` and `APP` in `reach/src/lib/new-version.ts` (a test holds them together), write what changed in `docs/releases/<version>.md`, and push both to `main`. `.github/workflows/desktop.yml` builds the Mac and Windows apps, opens each one to see that it starts, and publishes them with those notes. A change to `desktop/` without a new version, or on another branch, is only built and tried. To build the current version again, open Actions > Desktop app > Run workflow on `main`. Always release this way: the download buttons use the newest release, so one without the two files breaks them. To run it against a local copy: `cd desktop && npm install && SPARK_URL=http://localhost:3000 npm start`. macOS only hands the sign-in back to an installed app, so sign-in can't be finished that way.

The inbox and everything behind it only open in the app (`src/proxy.ts`, `src/lib/app-only.ts`). A browser gets the landing page, the download and the sign-in the app needs. There is no phone version. Staging and development still work in a browser. To let browsers in again, set `SPARK_BROWSER=on` in Vercel and redeploy.

Notifications are on in the app from the start and can be turned off in its menu. People hear about:

- every new email in their inbox, replies from contacts included. Four or more at once arrive as one
- a tag, or a new message in a team chat they are part of
- emails waiting for approval (leads and super admins), and the answer (whoever asked)

### Notifications without the database

Neon bills for every hour the database is awake, and it only falls asleep after 5 quiet minutes. One laptop asking it for news all day would cost more than everything else together, so it isn't asked:

- **New email** comes straight from Gmail. The app carries a sealed cookie (`src/lib/watch.ts`) with the person's encrypted Gmail key and where the last look ended. Only the server can open it, no page can read it, and it does nothing without that person's own sign-in. `/api/push/recent` looks at Gmail with it (`src/lib/new-mail.ts`).
- **Tags, chat messages and approvals** are saved in `PushNote`, then Pusher tells the person's app to look now (`tellNews` in `src/lib/live.ts`, `src/components/useNews.ts`). Only the time goes through Pusher. This also works with the window closed on a Mac.
- **Anything missed** is picked up with the first look after each quarter hour from 8am to 7pm Central, when the send job has just woken the database anyway. Without the `PUSHER_*` keys, tags and approvals arrive this way too, so up to 15 minutes late and not in the evening.

Someone who is removed from SPARK can still hear about their own new email until the next time the database is asked: 15 minutes by day, the next morning otherwise.

Where a browser is allowed in, notifications are turned on per browser from its menu, and signing out turns them off. There is nothing to set up: the key pair browsers ask for is worked out from `ENCRYPTION_KEY`. Change that and those browsers have to turn them on again.

## Local setup

```bash
cd reach
npm install --legacy-peer-deps
cp .env.example .env       # fill in values (see below)
npx prisma migrate deploy  # or: npx prisma migrate dev
npm run seed               # optional: 2 fake organizers + 200 fake contacts
npm run dev                # http://localhost:3000
npm test                   # unit tests
```

Generate secrets:

```bash
openssl rand -base64 32   # NEXTAUTH_SECRET
openssl rand -base64 32   # ENCRYPTION_KEY (must decode to exactly 32 bytes)
openssl rand -hex 24      # CRON_SECRET
```

If a dev server is running, stop it before `npx prisma generate`, or Windows will refuse to replace the client.

### Environment variables

| Name | Purpose |
|------|---------|
| `DATABASE_URL` | Neon **pooled** connection (host has `-pooler`), with `&pgbouncer=true&connection_limit=5&connect_timeout=15` added |
| `DIRECT_URL` | Neon **direct** connection (no `-pooler`), used by migrations |
| `NEXTAUTH_URL` | `http://localhost:3000` locally, your Vercel URL in prod |
| `NEXTAUTH_SECRET` | Session signing secret |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | OAuth web client |
| `ALLOWED_DOMAIN` | Defaults to `acmutd.co` |
| `ADMIN_EMAIL` | The first sign-in with this email becomes admin |
| `ENCRYPTION_KEY` | AES-256-GCM key for refresh tokens at rest |
| `CRON_SECRET` | Bearer token the cron routes require |
| `GEMINI_API_KEY` | Optional. Free Google Gemini key for **Sort it out with AI** on the import page and **Draft with AI** on a conversation, from https://aistudio.google.com/apikey |
| `CHAT_WEBHOOK_URL` | Optional. Slack or Discord incoming webhook. Posts a line with a link when someone is tagged in team chat |

Local runs use the **same database** as production if `.env` points at it. Imports and assignments made locally are live.

## Google Cloud setup

1. In the Google Cloud console, create a project under the **acmutd.co** organization.
2. **APIs & Services > Library**: enable **Gmail API**.
3. **OAuth consent screen**: user type **Internal** (no Google verification needed). Add scopes `.../auth/gmail.send`, `.../auth/gmail.readonly` and `.../auth/gmail.modify`. The last one is for archiving, deleting, starring, labels, snoozing, marking as read and keeping drafts. SPARK works without it, so someone who leaves it unticked is still connected.
4. **Credentials > Create credentials > OAuth client ID > Web application**. Authorized redirect URIs:
   - `http://localhost:3000/api/auth/callback/google`
   - `http://localhost:3000/api/auth/callback/gmail`
   - `https://YOUR-APP.vercel.app/api/auth/callback/google`
   - `https://YOUR-APP.vercel.app/api/auth/callback/gmail`
5. Copy the client ID and secret into `.env`.

## Deploy (Vercel)

The Vercel project's **Root Directory** is `reach`, and every push to `main` deploys.

### Releases

Nothing reaches the live site without passing these:

1. **Every push** runs `.github/workflows/checks.yml` on a throwaway database: lint, types, unit tests, all migrations from zero, a build, then `scripts/smoke.mjs`, which signs in as a super admin, a lead and an organizer, opens the pages and imports a sheet, and `scripts/pentest.mjs`, which [attacks it](#keeping-data-safe).
2. **The live build** (`scripts/vercel-build.sh`) runs the unit tests again and checks that the live database has every migration. If either fails, Vercel keeps the current version up. It only reads from the database.
3. **After a release** `.github/workflows/live.yml` checks that the site answers, and a failure emails whoever pushed. To go back, use Vercel > Deployments > the previous one > **Instant Rollback**.

To try the smoke test yourself, point `DATABASE_URL` and `DIRECT_URL` at an empty local Postgres, then run `npx prisma migrate deploy && npm run build && npm run smoke && npm run pentest`.

```bash
npm i -g vercel
vercel link
# add every variable from .env.example (use the Vercel URL for NEXTAUTH_URL):
vercel env add DATABASE_URL production      # repeat for each variable
vercel --prod
```

`postinstall` runs `prisma generate`. Run `npx prisma migrate deploy` against Neon (with `DIRECT_URL` set) **before** pushing code that needs a new column. Migrations are additive, so the old code keeps working while the new one deploys.

### Moving to a new database

`bash scripts/move-db.sh` (from `reach/`) copies everything into a new, empty Neon database, compares the row counts, applies the migrations, then builds SPARK and tries it on the new database (reads, a write that is undone, and an admin's contacts and inbox). Start it with `NEON_HOST=ep-...` in front to refuse every Neon project but that one. It only reads the old database, and asks for both connection strings without showing or saving them. Pause all sending first, so nothing changes halfway. Afterwards change `DATABASE_URL` and `DIRECT_URL` in Vercel and deploy. Keep `ENCRYPTION_KEY` as it is, or everyone has to connect Gmail again.

Don't run `neon deploy` or `neon env pull` in `reach/`: they write the Neon database into your local `.env`, and `npm run dev` would then work on live contacts.

### Staging

A second copy for trying things out, with its own address and database. Work goes to the `staging` branch first, then to `main`.

1. In Neon, create a separate project for staging. Copy its two connection strings.
2. In Vercel, add a new project from this same repository. Root Directory `reach`. Under Settings > Environments > Production, set the branch to `staging`.
3. Add every variable from `.env.example`, with these differences: `SPARK_ENV=staging`, the staging `DATABASE_URL` and `DIRECT_URL`, `NEXTAUTH_URL` set to the staging address, and new values for `NEXTAUTH_SECRET`, `ENCRYPTION_KEY` and `CRON_SECRET`.
4. In Google Cloud, add the staging address to the OAuth client: the origin, plus `/api/auth/callback/google` and `/api/auth/callback/gmail`.
5. Run `npx prisma migrate deploy` with the staging `DATABASE_URL` and `DIRECT_URL`, then redeploy.

A staging copy shows an orange label and refuses to email anyone outside `ALLOWED_DOMAIN`, checked on the finished email just before it goes to Gmail. A contact outside it ends up as an error, with nothing sent. Vercel preview deployments follow the same rule without the setting. Never give a preview or staging copy the live `DATABASE_URL`, because it would mark real contacts as failed.

### Crons

Vercel **Hobby** only allows daily crons, so use a free external scheduler such as [cron-job.org](https://cron-job.org). Set the job's time zone to America/Chicago and create two `POST` jobs with the header `Authorization: Bearer <CRON_SECRET>`:

| URL | Schedule |
|-----|----------|
| `https://YOUR-APP.vercel.app/api/cron/send` | every 15 minutes, 8am-6:45pm Central |
| `https://YOUR-APP.vercel.app/api/cron/track` | every 30 minutes, 8am-6:30pm Central |

**Why not more often:** Neon bills for every hour awake, about 2.7 cents at the smallest size, and the database stays up for 5 minutes after every visit. A job every 2 minutes keeps it up around the clock, about $20 a month. The schedule above costs about $3. SPARK also turns away calls outside the first 3 minutes of each quarter or half hour, and any from 7pm to 8am, before they wake the database (`jobDue` in `src/lib/scheduler.ts`), so start the jobs on the hour. `?wait=1` always runs. Set the compute's maximum size to 0.25 CU in Neon so it can't scale up. Open tabs also stop refreshing when hidden or left alone for 10 minutes.

On **Vercel Pro** you can instead add `crons` to `vercel.json` (Vercel sends `Authorization: Bearer $CRON_SECRET` automatically when `CRON_SECRET` is set):

```json
{ "crons": [
  { "path": "/api/cron/send",  "schedule": "*/15 13-23,0 * * *" },
  { "path": "/api/cron/track", "schedule": "*/30 13-23,0 * * *" }
] }
```

## Day-to-day

```mermaid
flowchart LR
    A[Invite organizers] --> B[Import CSV]
    B --> C[Assign contacts]
    C --> D[Edit template and send a test]
    D --> E[Review drafts and approve]
    E --> H[Lead approves]
    H --> T[POC picks when they go]
    T --> F[Emails send in the 8am-7pm window]
    F --> G[Replies, bounces and opt-outs tracked]
```

**Add organizers:** Admin > Team > type their @acmutd.co email, pick their access and press **Invite**. They can then sign in. Only invited accounts (and `ADMIN_EMAIL`) get in.

**Import contacts:** Contacts > Import from Google Sheets. Select all in the sheet, copy, paste. Section headings are skipped, a cell with several addresses becomes one contact each, and rows with no address are listed. When a contact has no name, a clear `first.last@` address supplies one. Give each sheet a name: it becomes a tab along the bottom of Contacts, next to **All sheets**, and a contact can be in several. Importing under a name you already used adds to that sheet. Contacts from before sheets had names are under **Earlier imports**. Paste the sheet again any time to refresh POC, status and notes; blank cells never erase anything, and the POC is fixed once a contact has been emailed.

| Sponsor CSV column | Maps to |
|---|---|
| `best_email` | Email (required) |
| `name` | Company |
| `website`, `industry`, `location` | same names |
| `contact_name` (optional) | Contact person |

Rows with no usable `best_email` are counted as "missing or bad emails" and skipped. If you include a NeverBounce/ZeroBounce result column, map it to **Verification**. Faculty contacts are sent to only if `valid`, unless "Also send to risky/unknown" is on for that template. `invalid` contacts are never sent.

**Import a sheet with an unusual layout:** paste it and click **Sort it out with AI**. Google Gemini says where the contacts are (sideways trackers, title lines, several lists in one tab, addresses in a Notes column) and what each status means, and SPARK copies the cells itself, so an address is never written by the AI. Email addresses and phone numbers are hidden before the sheet is sent; names, companies and notes are sent, and on Gemini's free tier Google may use them to improve its products. Tick the lists to import, check the statuses and the contacts, then import as usual. Sheets over 1,500 rows are read from their first 1,500.

**Assign contacts with no POC:** Import page > Share out. Contacts whose sheet names a POC are left for that person. Only people on that team and admins can be given its contacts. Leave everyone unticked to split round-robin across all of them, or tick specific people (for example only yourself) to give them everything. The **Max per person** box overrides the Template tab's limit (default 1,300).

**Check addresses:** Import page > Check for dead domains looks up the email domain of every contact not yet sent and removes the ones whose domain cannot receive mail (no mail server). New imports are checked automatically. This does not catch a mailbox that does not exist on a working domain, which is the usual cause of "Address not found" bounces. For those, run the list through a verification service (NeverBounce, ZeroBounce) and import with a verification column.

**Choose who sees what:** an admin picks each person's access under Admin > Team.

| Access | Sees |
|---|---|
| Marketing, Industry, Logistics, or a mix | Their own contacts on that team, and contacts there they are tagged on |
| Marketing lead, Industry lead, or Lead of both | Everyone's contacts on that team, plus approvals, results, template and import |
| Admin | Everything on every team, and the Team page |

The change counts from their next click. Moving someone off a team does not move their contacts: they stay POC there, and emails already approved still go out, so give their contacts to someone else on the Contacts page first. The POC can't change once a contact has been emailed. After the update that added teams, everyone starts on the teams they lead or have contacts in; anyone with neither is marked **No team** and needs one picked.

**Approve what POCs send (leads):** the lead gives companies to POCs (the sheet's Assigned to column, or the POC column on Contacts). A POC picks who to email and asks to send, and the request waits under **Approvals**. There the lead sees the companies and the exact email, unticks anyone who should be left out, adds a note, and approves or sends it all back. Approving sends nothing: the emails show up as ready under the POC's **Needs you**, where they press **Send tomorrow at 8 AM**, **Send now** or **Pick a time** (8am to 7pm, up to 60 days ahead). They can change the time or take the emails back until they go. They leave from the POC's own Gmail, and only while automatic emails are on. The same page shows where every POC stands: assigned, not contacted, reached out, quiet for 7+ days, interested, confirmed. A lead's own sends for their team skip this step, so a lead can also email everyone's contacts directly from Contacts. To let POCs send without approval, untick the rule under Template > Sending rules (one setting per team).

**Work through the inbox (POCs):** the icons on the left are the menu, New email and Search. The menu has Inbox, Sent and Contacts, plus the lead pages for leads; a red dot means something needs approval. The inbox has four tabs: Replies, Follow-ups, New and Team chat. Open a contact to see the whole Gmail thread, with the reply box under it and team chat beside it.

| Keys | Where | What |
|---|---|---|
| J / K, Enter, left / right | lists | move, open, change tab |
| G then I, S or P | anywhere | go to Inbox, Sent or Contacts (leads also have A, R, T; admins O) |
| G then H, X or Z | anywhere | go to Snoozed, Spam or Trash |
| C, / or Cmd/Ctrl+K | anywhere | new email, search |
| R, Cmd/Ctrl+Enter, Z | conversation | reply, send, undo send |
| F | conversation | forward the last email |
| Cmd/Ctrl+P | conversation | print it |
| E, H, M, Esc | a contact's conversation | no reply needed, put off a follow-up, team chat, back |
| E, #, !, S | your own mail, in a list or open | archive, delete, report spam, star (# and S also work on a contact's conversation) |
| H, V | your own mail, in a list or open | snooze, Gmail labels (V also works on a contact's conversation, where H still puts off a follow-up) |
| L | any list or conversation | SPARK's tags |
| H, B | Snoozed | change the time, unsnooze |
| X, U | your own mail, in a list | tick, mark as unread or read. With rows ticked, the keys above go to all of them |

**Tidy your Gmail:** opening an email in SPARK marks it as read in Gmail. Archive, Delete, Report spam, Mark as unread and the star are on every row and along the top of an open email. Spam and Trash have Not spam and Move to inbox instead, and All mail has Move to inbox for what was archived. Tick rows (shift-click for a range, the box on top for the page) to do several at once, up to 100. The list changes right away and goes back if Gmail refuses. Archive, Delete and Report spam can be undone for 5 seconds (Z). Delete moves to Trash, where Gmail keeps it for 30 days; SPARK never deletes anything for good. In Drafts there is no Delete, because it would take the whole conversation with it; **Discard** there throws away only the draft.

Everyone who connected Gmail before this has to connect it once more. Until then nothing changes for them: emails stay unread, and the buttons say so with a link to connect. What Google says they allowed is kept in `Setting` as `gmailScope:<user id>`.

A contact's conversation can be archived or deleted without losing track of them. The inbox check also reads Spam and Trash, so a reply or bounce still counts if it was deleted before SPARK saw it. A deleted conversation stays readable on the contact's page, but has to be moved back to the inbox before anyone can write in it. A new reply lands in the inbox as usual.

**Gmail labels:** the labels someone made in their own Gmail are in the menu under **Gmail labels** (the first five, the rest behind **more labels**; "School/Exams" sits under "School"), on rows as outlined chips, and at the top of an open conversation. V or the label button opens the list to search, tick or make a new one, for one conversation or all the ticked ones. They are not SPARK's **Tags** (L, filled-in chips), which the team shares. Labels are read from Gmail each time and nothing about them is saved. Looking at them works for everyone who connected Gmail; changing them needs the same permission as archiving.

**Snooze:** H or the clock takes a conversation out of the inbox until later today, tomorrow, Monday or a time in the next 60 days between 8am and 6:45pm Central, when the send cron runs. Gmail doesn't let other apps use its own snooze, so SPARK archives it, keeps the time in `Setting` (`snoozed:<user id>`, up to 100 a person, no row for anyone without one) and puts it back, unread, within 15 minutes of that time (`src/lib/snooze.ts`). Gmail's own Snoozed folder doesn't show these, and SPARK doesn't show the ones snoozed in Gmail. **Snoozed** behind More lists when each comes back.

- It comes back at its old place in the list, which goes by the date of the email, so SPARK also sends a notification.
- If they write back first, Gmail returns it to the inbox and SPARK leaves it alone. Moving it to the inbox, archiving or deleting it ends the snooze too.
- If someone's Gmail has to be connected again, they are told once and SPARK keeps trying for a week. After that the email stays in All mail. Nobody else's are held up.

**New email:** add contacts by name, or type a number like 50 to add that many people nobody has emailed yet. You see the filled-in template before anything goes, and a POC's request still goes to their lead first.

**See the template first:** **Use the template** in the new-email window shows the email with made-up details, then each picked person's own, with arrows to go through them.

**Write your own email:** **Write my own** in the same window takes up to 25 people in To, plus Cc and Bcc. At most one of them can be a contact nobody has emailed yet, because it counts as that contact's first email. **Signature** in the account menu is kept in `Setting` (`signature:<user id>`) and goes under new emails and replies, unless **Leave out** is clicked. **Use my Gmail signature** copies the one Gmail adds to new emails, logo and formatting included (`signatureHtml:<user id>`, cleaned by `src/lib/signature-html.ts`). It is a copy, so after a change in Gmail it has to be copied again; templates and follow-ups keep their own ending.

**Formatting:** the box looks the way the email will arrive. Bold (Cmd/Ctrl+B), italic (Cmd/Ctrl+I), bulleted lists (or type `- `) and links are on the buttons beside Send, and formatting pasted from Google Docs or Gmail comes along. Behind it, SPARK keeps plain text with marks: `*bold*`, `_italic_`, `[words](address)` and lines that start with `- ` (`src/lib/letter.ts`; the box is `src/components/LetterBox.tsx`). Stars typed in the box stay stars. Templates don't use any of this.

**Drafts:** an unfinished new email, or a reply in an ordinary conversation, is saved to your own Gmail drafts 3 seconds after you stop typing, at least every 20 seconds while you type, and when the window closes. **Saved** or **Not saved** beside Discard says how that went. Closing the new-email window leaves the email in **Drafts**, and the next one starts empty. A click on a draft goes on with it: new emails in the new-email window, replies in their conversation. Sending, scheduling and Discard delete the draft in Gmail, but only once that worked, so a failed send or an Undo keeps it. A discarded draft can't be brought back; Gmail doesn't put drafts in Trash.

- Drafts written in Gmail open here too when SPARK can show all of it: text, bold, italics, bullets and links. Anything else (colours, tables, attached files, an answer written inside the quote, a reply to someone else) is only shown, with **Finish it in Gmail**, and never changed.
- Attached files and a forwarded email stay in SPARK until the email is sent, instead of being uploaded to Gmail again with every save. A line in the Gmail draft says which ones are missing there. SPARK keeps the files for 30 days after the last save, and says so when one is gone. The signature and the quoted email are also added by SPARK on sending, so an email finished in Gmail goes without them.
- The same draft open in two places: the last save wins, but a window that hasn't seen the newest version stops and asks which one to keep. If the draft was sent or deleted elsewhere, it says that instead of sending it again or making a new one.
- Only for people who let SPARK change their Gmail (see above). For everyone else, and for replies to contacts, an unfinished email stays in that browser tab until sent. Nothing is saved while viewing as someone else.
- The code is in `src/lib/gmail-drafts.ts` (server) and `autosave.ts` (browser). SPARK's own drafts carry an `X-Spark-Draft` header, so they come back exactly as typed. Which draft belongs to which email is noted in `Setting` as `draft:<user id>:<email>`.

**Files and forwarding:** a click on a file under an email downloads it, always as a download and never opened by the browser itself. The arrow on an email (or F) forwards it as a new email with its text, pictures and files, up to 15 MB together. Only emails in your own Gmail can be forwarded. A reply carries the email it answers under it, as in Gmail; SPARK hides that part when it shows the conversation.

**Send later:** the arrow beside Send (new emails, replies and follow-ups) offers the next morning, afternoon and Monday, or a date and time in the next 60 days between 8am and 6:45pm. The email is saved in `ScheduledMail` and the send cron hands it to Gmail within 15 minutes of that time, with SPARK closed and with automatic emails off. Until then it is under **Scheduled** (G then L) and in its conversation, where it can be moved, sent now or taken back as a draft. If the other person writes again first, or Gmail refuses it, it isn't sent: the writer is notified and the text is kept. Each one is tried once by itself.

**Reply and follow up:** only the contact's POC can write to them. A reply or follow-up waits 5 seconds in the browser so it can be undone, then goes out from the POC's own Gmail, in the same thread, without lead approval, and count toward the daily cap. A follow-up comes due 5 days after the last email with no answer, at most twice; leads write its text under Template and the POC can edit it before sending. Half-written replies to contacts are kept in that browser tab until sent. If the contact writes again while you type, nothing is sent until you have seen the new email. **Draft with AI** fills the reply box and never sends. It gives Gemini the conversation and the contact's notes with addresses and phone numbers hidden; on the free tier Google may use that to improve its products. **Copy for ChatGPT** puts the same prompt on your clipboard instead.

**Team chat:** every contact has a chat the contact never sees. Type `@` to tag someone on that contact's team, or an admin. That person can then open that one contact, read its emails and chat, but not email them or change anything.

**Review:** nothing sends until it is approved. Review drafts shows 10 emails at a time. Approve or skip the first 10 of a kind, and an **Approve all** button unlocks for everything that is left (fails with `E_REVIEW_FIRST` before then). You can still pull any approved email back before it goes out.

## Logistics: food, swag and in-kind

Logistics works from the same pages, with a few differences:

- **Nothing goes out by itself.** The queue only reads Marketing and Industry (`AUTO_KINDS` in `lib/kind.ts`). Someone opens a vendor, presses **Write the first email**, changes what they like and sends it.
- **Three first emails.** Template has one each for Food, Swag and In-kind (campaign rows `logistics-food`, `logistics-swag` and `logistics-inkind`). The follow-ups and the approval rule are shared, on the `logistics` row.
- **Asking a lead** covers the vendor, not the exact words: after a yes, the organizer writes the email themselves. Leads don't need to ask.
- **A vendor may have no email address.** Press **Called** or **Filled out form** instead. That moves the vendor to Reached out and leaves a note in the team chat. An address can be added later.
- **Details** are kept on the contact: group, meal or item, quote, phone, website, and for food a checklist of what to get before ordering.
- **Industry overlap.** If Industry has the same company, the vendor page says so and names its POC. Nothing else from Industry is shown.
- **Import** needs a company column instead of an email column. A row with only a name is reported and left out.

## Templates

Each kind has its own template (Admin > Template, under the Marketing or Industry tab). Use plain text or paste a full HTML email. HTML templates need inline styles and table layout so they survive Gmail and Outlook. Values are HTML-escaped, and the STOP line is added automatically.

| Placeholder | Faculty | Sponsors |
|---|---|---|
| `{{greeting}}` | `Hi Professor Smith` | `Hi Acme team` (no comma, add your own) |
| `{{name}}` `{{first_name}}` `{{last_name}}` `{{prof_last_name}}` | yes | contact person if known, else `there` |
| `{{title}}` `{{department}}` `{{uni}}` | yes | n/a |
| `{{company}}` `{{industry}}` `{{website}}` `{{location}}` | n/a | yes |
| `{{sender_name}}` `{{sender_title}}` `{{sender_email}}` | yes | yes |

Names lose Dr./Prof./suffixes, handle "Last, First", and fall back to "Professor" or "Hello". The linter warns about extra links, shorteners, ALL CAPS subjects and spammy words.

### A/B testing

Test two versions of an email against each other, for example plain text against HTML. Turn it on in Admin > Template under the tab of the team you are testing for.

- **Version A** is the normal subject, body and optional HTML. **Version B** has its own subject, body and optional HTML. Leave a version's HTML empty and it goes out as a plain-text email.
- A send from Contacts splits exactly by the share you choose, evenly within each POC. Drafts approved one by one use a hash of the contact id.
- **Send a test to myself** sends both versions as `[TEST A]` and `[TEST B]`.
- **Results** shows, per version: delivered, reply rate with its 95% range, interested rate (replies marked Interested or Confirmed), median time to reply, opt-out rate, bounce rate, and replies by sender.
- Rates are out of delivered emails, so a bad address does not count against the wording. There is no open tracking.
- A winner needs 20 delivered emails per version and p < 0.05 on Fisher's exact test, which holds up on small sends. Only big gaps show up with 50 people. Otherwise the page says about how many emails would settle it.
- Decide when to look before you start. Checking daily and stopping at the first "winner" makes false wins more likely.
- Turning the test on, or editing either version while it runs, restarts the count.
- If version B is missing its subject or text, everyone gets A.

Load a plain-text file as version B from the command line (the test stays off until you switch it on):

```bash
npx tsx --env-file=.env prisma/load-version-b.ts email-templates/sponsor-plain.txt sponsor
```

Load a template file from the command line:

```bash
npx tsx --env-file=.env prisma/load-template.ts email-templates/sponsor.html "Subject line" sponsor
```

Leave off `sponsor` to load the faculty template.

## Limits and auto-pauses

| Rule | Value |
|------|-------|
| Daily cap per organizer | At most 50 automatic emails, rolling 24h window, shared by faculty and sponsors. More than that from one address is what gets it filed as spam |
| Whole team | 100 automatic emails in a rolling 24h for everyone together, split evenly between whoever can send. A super admin changes it on **Team** (up to 500) |
| Ramp (admin toggle) | First 24h after first send: 20, then full cap |
| Window | 8am-7pm in the organizer's timezone |
| Pace | The day's emails are spread over about 8 hours: at 50 a day, 2 every 15 minutes, 8-16s apart |
| Recipients | One per message, never BCC or CC |

What each auto-pause means (all show on the admin dashboard as alerts):

- **User bounce rate**: more than 3% of that organizer's last 100 sends bounced (needs at least 50 sends). That organizer is paused. Clean the list, then Unpause on the Organizers tab, which restarts the count from that moment.
- **Global bounce rate**: more than 3% of all sends in 7 days bounced (needs 100+ sends). **Everyone** is paused. **Turn on for everyone** on Results restarts the count from that moment.
- **Per-list bounce rate**: the same 3% rule is also checked separately for faculty and sponsors on each organizer's last 100 sends of that list. If one list is bad, only that list is paused (an alert appears on the dashboard) and the other keeps sending. Fix the list, then press **Resume** for it, which restarts the count.
- **Gmail suspicious activity / sending limit error**: Google flagged an account. **Everyone** is paused. Do not resume until you know why.
- **Rate limit (429)**: retried with backoff, then that organizer is paused for 1 hour automatically.
- **Daily limit**: that organizer is paused until their rolling 24h window clears.
- **Quota guard**: estimated project quota reaches 40M units in a day (Google's cap is 80M). Everyone is paused until an admin resumes.
- **gmail auth expired**: the refresh token was revoked. The organizer clicks Connect Gmail again, which unpauses them.
- **manual**: set by the organizer, or by an admin. An admin pause can only be lifted by an admin.
- **disabled**: an admin offboarded the user. Their stored Gmail token is deleted and they cannot sign in.

Contacts stuck mid-send (a crash between Gmail accepting a message and the database update) are never retried automatically, because they may have been delivered. After 30 minutes they are flagged `ERROR` for a human to check the Sent folder.

## Reply, bounce and opt-out tracking

The tracker lists the recent inbox once per organizer and matches messages to sent threads by thread id, fetching full messages only for matches. A reply marks the contact `replied`. A reply containing "unsubscribe", "remove", "stop" or "not interested" (outside quoted text) marks `opted_out` and the contact is never emailed again. Out-of-office auto-replies are ignored. Bounces from mailer-daemon/postmaster mark the failed recipient `bounced`.

## Error codes

Every error the app shows ends with a code in brackets, for example `Admin only [E_FORBIDDEN]`. Quote the code when reporting a problem.

| Code | Meaning |
|---|---|
| `E_NETWORK` | The browser could not reach the server (server down, offline, blocked) |
| `E_BAD_RESPONSE` | The server answered with something that was not the expected JSON |
| `E_VALIDATION` | A field in the request was missing or invalid. The message names the field |
| `E_BAD_JSON` / `E_BAD_CONTENT_TYPE` | The request body was not valid JSON |
| `E_UNAUTHENTICATED` | Not signed in |
| `E_FORBIDDEN` | Signed in, but not allowed: not your team, or only for leads or admins |
| `E_CROSS_ORIGIN` | Request came from a different site and was blocked |
| `E_NOT_FOUND` | The record does not exist |
| `E_AB_INCOMPLETE` | The A/B test needs version B's subject and text before it can be turned on |
| `E_NOTHING_TO_SEND` | Nobody in the selection can be emailed. The send window lists why |
| `E_GMAIL_CHECK` | The inbox check for replies and bounces did not finish |
| `E_REVIEW_FIRST` | Approve-all is locked until you have reviewed 10 emails of that kind |
| `E_USER_PAUSED` | Your automatic sending is paused by an admin or a safety rule |
| `E_GMAIL_NOT_CONNECTED` | Connect Gmail first |
| `E_GMAIL_SCOPE` | This person hasn't let SPARK change their Gmail yet. They need to connect it once more |
| `E_DRAFT_CHANGED` | This draft was changed in Gmail or in another window. Choose which one to keep |
| `E_DRAFT_GONE` | This draft was sent or deleted somewhere else. Check the Sent folder before sending it again |
| `E_DRAFT_BUSY` | An earlier save of this draft is still going |
| `E_GMAIL_<KIND>` | Gmail rejected the call, for example `E_GMAIL_RATE_LIMIT` or `E_GMAIL_AUTH` |
| `E_INTERNAL` | Unexpected server error. The message shows a `ref`, which matches the `route error [E_INTERNAL ref]` line in the server log |

## Project layout

```
reach/
  prisma/              schema, migrations, seed, load-template script
  email-templates/     zero-day.html (faculty), sponsor.html
  src/app/             pages and API routes (api/admin, api/organizer, api/cron)
  src/components/      Shell, OrganizerPanel (inbox), ActivityLog (Sent), MailList, Conversation, TeamChat, Compose, CommandMenu, Toast, LoginScreen, KindContext (which team you are looking at), VendorPanel, AddVendor and VendorTemplates (Logistics)
  src/lib/
    engine.ts          send tick, per-kind campaigns, start sending, per-kind pause
    scheduler.ts       window, pacing, gaps
    limits.ts          rolling cap, ramp, quota costs
    safety.ts          bounce-rate and auto-pause rules
    csv-import.ts      column matching and import for both kinds
    sheet-layout.ts    turns a messy sheet into a plain table, given its layout
    ai-layout.ts       asks Gemini for that layout
    template.ts        placeholders and rendering (text and HTML)
    compose.ts, mime.ts, gmail.ts   building and sending the message
    tracker.ts, reply.ts, bounce.ts reply, opt-out and bounce detection
    conversation.ts, follow-up.ts, draft-reply.ts   threads, replies, follow-ups, AI drafts
    chat.ts, ping.ts   team chat tags and the Slack or Discord ping
    tidy.ts, mail-actions.ts, gmail-scope.ts   archive, delete, star and the like, and who allowed it
    gmail-labels.ts, my-labels.ts   a person's own Gmail labels, on the server and in the browser (labels.ts and tags.ts are SPARK's tags)
    snooze.ts, snoozed.ts   putting mail away and bringing it back, on the server and in the browser
    mailbox.ts         the inbox as the browser remembers it (browser only)
    outbox.ts, kept.ts undo send, the message in the corner, and unfinished emails in this tab (browser only)
    autosave.ts, open-draft.ts   keeps those in Gmail as well, and opens them from Drafts (browser only)
    gmail-drafts.ts, draft-slot.ts, draft-text.ts   drafts in Gmail: saving, opening, discarding
    roles.ts, access.ts  who sees which team, and the choices on the Team page
    http.ts            route wrapper, error codes
```

## Tests

`npm test` runs unit tests for the name parser, template rendering (including sponsor greetings), linter, CSV import and dedupe for both kinds, who can see which team (the API routes run against a pretend database), assignment, rolling cap, pacing scheduler, bounce parser, reply and opt-out detection, MIME building, token encryption and safety rules. `npm run test:cov` adds coverage.
