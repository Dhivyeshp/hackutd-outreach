<div align="center">

# SPARK

**Outreach that sounds like you.**

SPARK is how HackUTD writes to sponsors, professors and vendors:<br>from each organizer's own Gmail, with the whole team right beside them.

[![Checks](https://github.com/Dhivyeshp/hackutd-outreach/actions/workflows/checks.yml/badge.svg?branch=main)](https://github.com/Dhivyeshp/hackutd-outreach/actions/workflows/checks.yml)

[**Website**](https://reach-wheat.vercel.app) · [**Download for Mac or Windows**](https://reach-wheat.vercel.app/download) · [**Guide**](docs/guide.md)

<a href="docs/demo.mp4"><img src="docs/demo.webp" alt="SPARK demo: the inbox, team chat, contact sheet, and reply rates" width="100%"></a>

<sub><a href="docs/demo.mp4">Watch with sound</a></sub>

</div>

## Your inbox, plus the outreach

Your full Gmail, in a layout you already know. Mail from the people you're reaching out to is marked, and **Needs you** lists every reply that's waiting on you.

<img src="docs/images/inbox.webp" alt="The SPARK inbox, with replies from sponsors marked">

## Every reply, with your team beside it

Read the whole thread, answer it, and talk it over in a chat only the team can see. Tag someone with @, share files, or let AI write the first draft. Nothing is sent until you press send.

<img src="docs/images/conversation.webp" alt="A sponsor conversation with the team chat next to it">

## The contact sheet, but it sends the emails

Paste a Google Sheet, even a messy one, and AI sorts out the columns. Each sheet gets its own tab. Pick 50 people, and each one hears from their own point of contact, at a human pace between 8am and 7pm.

<img src="docs/images/contacts.webp" alt="The contact sheet with a tab for each imported sheet">

<table>
<tr>
<td width="50%" valign="top"><img src="docs/images/board.webp" alt="Contacts as a board, by status"><br><b>Or see it as a board.</b> Drag a company from Reached out to Confirmed.</td>
<td width="50%" valign="top"><img src="docs/images/compose.webp" alt="Writing a new email with address suggestions"><br><b>Write your own.</b> Addresses fill in as you type, like in Gmail.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/images/tour.webp" alt="A step of the welcome tour"><br><b>A welcome tour for each role.</b> Organizers, leads and super admins each see what they need.</td>
<td width="50%" valign="top"><img src="docs/images/devmode.webp" alt="Choosing whose view of SPARK to open"><br><b>Dev mode.</b> Super admins can see SPARK as anyone on the team, read-only.</td>
</tr>
</table>

## Know which email works

Test two versions against each other. SPARK shows the reply rate of each, how sure it is, and says so when there's no clear winner yet.

<img src="docs/images/results.webp" alt="Results of an A/B test between two versions of an email">

## Built so mistakes stay small

- **Approvals.** A lead sees the exact emails before a batch goes out, and can send it back with a note.
- **Your own Gmail, always.** People reply to a person, and the reply lands in that person's inbox.
- **Stops by itself.** Too many bounces turns automatic emails off, and anyone who asks to stop is never emailed again.
- **Teams stay separate.** Marketing sees professors, Industry sees sponsors, Logistics sees vendors.
- **Checked before every release.** See [how releases work](docs/guide.md#releases).

## Run it yourself

```bash
cd reach
npm install
cp .env.example .env       # what goes in it: docs/guide.md
npx prisma migrate deploy
npm run dev                # http://localhost:3000
```

| | |
|---|---|
| [How it works](docs/guide.md#how-it-works) | Teams, roles, sending and tracking |
| [Architecture](docs/guide.md#architecture) | Diagrams, data model and project layout |
| [Set it up](docs/guide.md#local-setup) | Local setup, Google Cloud and Vercel |
| [Day-to-day](docs/guide.md#day-to-day) | Importing, approving and fixing things |

Built with Next.js, TypeScript, Tailwind, Prisma, Neon Postgres and the Gmail API. The desktop app is Electron.

<sub>Everyone and every company in these screenshots is made up.</sub>
