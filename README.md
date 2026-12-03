# PLYN VM Hub

Volunteer management for Paya Lebar Youth Network: sign-up intake, attendance from meeting minutes, commitment criteria, a ranked Action Inbox, and one-tap WhatsApp/Telegram messages with a shared contact log.

**Free to run:** a static site on **GitHub Pages**, with **Supabase (free tier, Singapore)** for the database and Google sign-in. Minutes and spreadsheets are read **in the browser**; only confirmed rows are saved.

> 🔒 This repo is public (GitHub Pages needs that on the free plan), so **never commit personal data**. `.gitignore` blocks `.csv/.xlsx/.pdf/.docx`. All data lives in Supabase and is protected by Row-Level Security.

---

## Quick start: local mode (no setup)
With no Supabase settings, the app runs in **local mode**: no sign-in, and data is saved **in your browser on that device only**. Use **Settings → Data → Download backup** regularly. Clearing browser data deletes everything, and other VM members won't see your data.

- **On your computer:** `npm install --allow-remote=all`, then `npm run dev`, then open http://localhost:5173
- **Live on GitHub:** go to repo → **Settings → Pages** → Source: **GitHub Actions**, then **Actions → Deploy to GitHub Pages → Run workflow**. Open `https://shaunpeiris.github.io/volunteering-management-plyn/`

When the team wants a shared inbox, do the setup below. Restore your backup isn't automatic across modes yet; re-import the files instead.

---

## Shared team mode (one-time setup, about 20 minutes)

### 1. Supabase
1. Create a free project at [supabase.com](https://supabase.com) → region **Southeast Asia (Singapore)**.
2. **SQL Editor** → paste all of [`supabase/schema.sql`](supabase/schema.sql) → **Run**.
3. Add yourself as the first admin (same SQL Editor):
   ```sql
   insert into app_user (email, name, role) values ('your.google.email@gmail.com', 'Shaun', 'admin');
   ```
4. **Project Settings → API**: note the **Project URL** and the **anon public** key.

### 2. Google sign-in
1. [Google Cloud Console](https://console.cloud.google.com/apis/credentials) → *Create credentials* → **OAuth client ID** → *Web application*.
   - Authorized redirect URI: `https://<your-project>.supabase.co/auth/v1/callback`
   - (If asked, set up the consent screen as *External* and add the VM team as test users, or publish it.)
2. Supabase → **Authentication → Sign In / Providers → Google** → enable and paste the client ID and secret.
3. Supabase → **Authentication → URL Configuration**:
   - Site URL: `https://shaunpeiris.github.io/volunteering-management-plyn/`
   - Redirect URLs: add the same URL, plus `http://localhost:5173/` for local development.

### 3. GitHub Pages
1. Repo → **Settings → Pages** → Source: **GitHub Actions**.
2. Repo → **Settings → Secrets and variables → Actions → Variables** tab → add:
   - `VITE_SUPABASE_URL` = your project URL
   - `VITE_SUPABASE_ANON_KEY` = your anon key (it's designed to be public; RLS protects the data)
3. **Actions → Deploy to GitHub Pages → Run workflow**. Every later push to `main` redeploys.
4. Open `https://shaunpeiris.github.io/volunteering-management-plyn/` and sign in.

A second workflow pings Supabase twice a week, because free projects pause after 7 idle days.

---

## Day-1 migration (do once)
1. **Settings → Schedule**: check the no-meeting months (Oct 2025, Dec 2025, Mar 2026 and every August are preset). Set the next meeting and Observers Brief dates.
2. **Upload → Form responses**: import the response workbook (.xlsx, or each tab as .csv). Duplicates with the same phone or email merge automatically. Link any *possible matches*.
3. **Upload → Meeting minutes**: select **all 10** Term-4 minutes at once. Review names, then *Approve all & save*. The roster builds itself from the minutes.
4. Mark anyone who has left (e.g. "Moved out", "Retiring") as **Left** in their profile, or change their role to Grassroots Member.
5. Enter **PA approval dates** for current Observers. The inbox shows *PA date missing* until you do.
6. **Settings → Users**: add the VM team (VM Member) and Auditors/KOBs (Viewer). Assign buddies on profiles.
7. Check the Home inbox against plan §2.5, then start messaging.

## Monthly routine
1. After each meeting, go to **Upload → Meeting minutes**, drop the new file, review, and save (about 2 minutes).
2. Work the **Home** inbox: tap **Message**, send on WhatsApp/Telegram from your phone, and log it.
3. Record outcomes (*replied / no reply / interested / declined*) on the profile or in **Messages**.
4. Update **Settings → Schedule** with the next meeting and brief dates.

## Roles
| | Admin | VM Member | Viewer (KOB/Auditor) |
|---|---|---|---|
| Attendance register, rates, attendance flags | ✅ | ✅ | ✅ |
| Contact details, form answers, pipeline, contact log | ✅ | ✅ | ❌ (blocked in the database) |
| Upload minutes / import form / message / edit | ✅ | ✅ | ❌ |
| Settings, users, delete people, full export | ✅ | schedule only | ❌ |

Viewers read the `person_viewer` view, which has no contact or form columns, so even a hand-crafted request can't return them.

## Rules (summary)
- **GRL/KOB:** ≥ 50% of meetings held per term-year (30 Sep boundary). *Absent with apologies counts as absent.* In-year status uses the projected total (one meeting a month, minus no-meeting months, about 11 a year): *On track → Needs a nudge (1 miss left) → At limit → Below 50%*. After 29 Sep, the final Met/Not met uses the meetings actually held.
- **Observer:** 3 meetings within 6 months of the PA approval date (inclusive). Without a date, the first Observer meeting is used as a *provisional* start.
- **GRM:** no meeting expectation; only a positive "consider inviting back" flag.
- **Resolve** hides a flag until the next minutes upload. **Snooze** hides it until a date.
- Intake flags apply to sign-ups from the term start (adjustable in Settings).

## Development
```bash
npm install          # npm 12+ may need: npm install --allow-remote=all (SheetJS comes from its CDN)
cp .env.example .env.local   # fill in the Supabase URL + anon key
npm run dev          # http://localhost:5173
npm test             # parser + rules tests
```
Code map: `src/lib/` holds the pure logic (`minutes.ts` parser, `names.ts` matching, `form.ts` import cleaning, `rules.ts` criteria and flags, `messaging.ts` templates) plus `importer.ts`/`db.ts` (Supabase). `src/pages/` holds the screens.

## Handover
- Keep **at least 2 admins**. Ideally the Supabase and Google Cloud projects are owned by the PLYN shared account, not a personal email.
- To hand over: add the new team in **Settings → Users** (Admin role), then remove the old one.
- **Settings → Data → Full export** downloads every table as one xlsx at any time.

## Google Drive sync
**Settings → Google Drive sync**: paste a Google OAuth Client ID (the steps are shown in the app), the sign-up sheet link, and the minutes folder link. **Upload → Sync from Google** then reads the sheet (new sign-ups only) and any minutes not yet saved, and opens the usual review screen. Access is read-only, straight from the browser to Google; no server is involved. **Don't import** on a minutes file skips it in future syncs.

## Not built yet (from the plan's later phases)
Pipeline Kanban drag-and-drop (edit the stage on the profile instead), weekly email digest, OCR for scanned PDFs (upload the .docx), term rollover wizard, funnel/source analytics, and events tracking (deferred by decision).
