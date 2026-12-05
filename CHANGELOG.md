# Changelog

Versions follow MAJOR.MINOR.PATCH: **major** = how the app works changes, **minor** = new features, **patch** = fixes and small tweaks.
The version is shown in the app's sidebar and in Settings.

## 2.0.1 (5 Dec 2026)
- Home header shows one total for the whole term (Year 1 and Year 2 together), e.g. "10 of ~21 meetings held", and says "not synced yet" instead of 0 before the first sync.

## 2.0.0 (5 Dec 2026)
The app is now a read-only dashboard over Google Drive. The sheet and Drive stay the source of truth; nothing is saved in the app.
- **One sync** reads the volunteer response sheet, the meeting minutes folder and the event slides folder. Only new or changed files are re-read, and the results stay available when you switch pages.
- **Home:** sign-ups newest first, with filters for interest (wants GRL / ad-hoc), contacted or not, status and period. "Update in sheet" opens that person's row in the response sheet.
- **Attendance** is taken straight from the names in the minutes (no matching step). A warning appears only if the exact same name is listed twice in one meeting.
- **Event participation** tab: names found in each event's slides, with IC detection.
- **No-meeting months** are automatic: no minutes by the 7th of the next month = no meeting. Tap a month to change it.
- The header shows Year 1 and Year 2 meeting counts together.
- Tap any name to see their attendance, events and sign-up details (the sheet's own columns).
- **Download report (.xlsx)** with sign-ups, attendance per term-year, event participation and follow-ups.
- Removed: the People page, masterlist import, contact logging, snooze/resolve, buddies, the database option.
- Message templates no longer use emojis.
- Synced data is kept only for the browser session, so volunteers' details aren't left on a shared computer.
- Review fixes before release: the minutes parser no longer merges a person into the next line when a role is unrecognised (and ignores page numbers); failed files are retried on the next sync; sign-ups only link to a minutes name on a confident match; stricter event name matching for Singapore names; one follow-up per person; "minutes missing" months count toward the year's expected meetings; no crash outside the term dates.

## 1.x (3–4 Dec 2026)
First versions: form and minutes import with a review step, local and Supabase storage, contact log, Google Drive sync.
