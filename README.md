# PLYN VM Hub

A read-only dashboard for Paya Lebar Youth Network's Volunteer Management team. It reads three things from Google Drive and shows who needs following up:

1. **Volunteer response sheet**: new sign-ups, who wants to be a GRL, who hasn't been contacted, PA approval status.
2. **Meeting minutes folder**: attendance over the whole term, the 50% GRL/KOB criterion, Observer progress (3 meetings in 6 months).
3. **Monthly meeting slides folder**: the project slides ("Our Projects") give each event and the people in charge.

**Live:** https://shaunpeiris.github.io/volunteering-management-plyn/

The app never changes anything in Drive and stores nothing on a server. Update details in the sheet, then **Sync**. Synced data is kept only for your browser session (it survives page changes and reloads, and is cleared when the browser closes), so volunteers' details aren't left on a shared computer.

> 🔒 This repo is public (GitHub Pages needs that on the free plan). **Never commit personal data**: `.gitignore` blocks `.csv/.xlsx/.pdf/.docx/.pptx`. Keep the sheet and folders shared only with named people ("Restricted"), and keep the Google Cloud app in **Testing** mode with the team added as Test users.

## Using it
1. Open the site and enter your name (it's the sender name in message templates).
2. **Sync from Google** on Home. Google asks you to allow read-only Drive access the first time each session.
3. **Home:** sign-ups (newest first) with filters, the follow-up cards, and attendance follow-ups. Use **Update in sheet** to record contact in the sheet.
4. **Attendance:** meeting attendance for the whole term, "Meetings by month" (buttons to mark a month as no meeting / meeting held) and event participation. Tap any name for details.
5. **Download report (.xlsx)** on Home or Attendance.
### How attendance is counted
- Names come straight from the PRESENT / ABSENT WITH APOLOGIES lists. The same words in any order count as the same person ("Goh Kai Wen" = "Kai Wen Goh"). Different spellings count as different people.
- Someone counts from the first to the last meeting they're listed in. Not listed in between = absent. Absent with apologies = absent.
- Everything is counted over the **whole term** (both years together): meetings held from the term start until today, plus the meetings still expected.
- Months with no minutes by the 7th of the next month count as "no meeting". August is no-meeting by default. Change any month on Attendance → Meetings by month.
- GRL/KOB: at least 50% of the term's meetings. Observer: 3 meetings within 6 months of their first meeting as Observer (the sheet has no PA approval date).

### How events are found
The app reads the monthly meeting decks (Google Slides or .pptx) and looks at the slides under a "Chapter …: Our Projects" heading. Each project starts with a title slide (e.g. "2. Drone Workshop x CAAS"), which gives the event name; the names box on the slides after it (e.g. "Priscilla, Kai Wen & Marcus") lists the people in charge. Detail slides like "Build" or "Fly" count toward that project, not as events of their own. (A project slide with its own title and names box, without a title slide before it, also works.) Each written name is matched to the one person whose name contains it (full name, nickname, or part of the name). A name that fits more than one person (e.g. two Alexes) is listed under "names that couldn't be matched" instead of being guessed. A project appearing in several months' decks counts once. Supporting slides titled "Budget", "Statement of Accounts" and the like are skipped.

## Settings
Your name, next meeting / Observers Brief dates (used in messages), the three Drive links, term dates and criteria, message templates. Settings live in your browser.

## Development
```bash
npm install --allow-remote=all   # SheetJS comes from its own CDN
npm run dev                      # http://localhost:5173 (add it to the Google client's JavaScript origins)
npm test
```
Code map: `src/lib/` holds the logic. `minutes.ts` is the minutes parser, `members.ts` builds attendance from the minutes, `form.ts` and `signups.ts` read the sheet, `events.ts` handles slide text and name finding, `rules.ts` holds the criteria and flags, `sync.ts` talks to Google Drive, and `report.ts` builds the Excel report. `src/pages/` holds the screens.

**Releasing:** bump `version` in `package.json` (major / minor / patch) and add a line to [CHANGELOG.md](CHANGELOG.md). Pushing to `main` deploys automatically.

## Handover
- Add the next VM team as collaborators on this GitHub repo, and as Test users in the Google Cloud project (Google Auth Platform → Audience).
- Ideally move the Google Cloud project and the Drive files to the PLYN shared account.
