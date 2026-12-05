# Changelog

Versions follow MAJOR.MINOR.PATCH: **major** = how the app works changes, **minor** = new features, **patch** = fixes and small tweaks.
The version is shown in the app's sidebar and in Settings.

## 2.2.7 (5 Dec 2026)
- GRL/KOB attendance counts every meeting from their first meeting in that role. Before, a meeting where the minutes listed them under another role (e.g. in the apologies list) was left out, giving totals like "7 of 9" instead of "7 of 10".
- The Attendance table says when a GRL/KOB's count starts later than the term ("as GRL since 5 Jun 2026"), so "3 of 6" is clear.
- Phones: date boxes in Settings no longer spill out of the card on iPhone, and the Attendance tabs fit on small screens.

## 2.2.6 (5 Dec 2026)
- Event names: longer labels before the name are removed too ("Past Event Report: Lim Kopi" → "Lim Kopi").

## 2.2.5 (5 Dec 2026)
- Events: a near-identical spelling in another deck ("HayDiaries" / "Hay Dairies") is combined into one event when mostly the same people are in charge; the fuller name is shown.
- A full stop typed instead of a comma in a names box ("Alex. Sam") now counts as two names.

## 2.2.4 (5 Dec 2026)
- Events: slides are compared by the people named, not the exact text ("ICs: Alex & Sam" = "Sam, Alex"). A slide with no date and exactly the same people in charge as another event (e.g. "Fly" in a later deck) is combined into that event.

## 2.2.3 (5 Dec 2026)
- Events: when a project has no title slide, the next slide with the same names box (e.g. "Fly" after "Drone Workshop") counts toward the same project instead of showing as its own event.

## 2.2.2 (5 Dec 2026)
- Events: fixed an event showing as "‹#›" (Google Slides' slide-number placeholder was read as the title).
- An event named in a shorter form in a later deck without a date (e.g. "Drone Workshop") is combined with the dated event ("Drone Workshop x CAAS") when mostly the same people are in charge.

## 2.2.1 (5 Dec 2026)
- Events: a project's **title slide** (e.g. "2. Drone Workshop x CAAS") starts the event, and the detail slides after it ("Build", "Fly", …) count toward it instead of showing as separate events.
- Fixed: on a computer, the Attendance page could be wider than the screen (the wide table stretched the page). The table now scrolls inside its box.
- Shorter filter labels on Home so they're not cut off; Observer progress reads "3 of 3 Observer meetings (attended 4)" instead of "4 of 3"; the person window no longer shows "Observer" twice.

## 2.2.0 (5 Dec 2026)
- New first-message templates from the VM team: **Welcome: Ad-hoc volunteer** (group chat + online volunteer briefing) and **Welcome: Observer** (Observers Brief + monthly meeting). Emojis left out so they show on every phone.
- Settings → You: new "Next online volunteer briefing" field (e.g. "10 April (Friday), 7.30pm-8pm") used by the ad-hoc welcome message.

## 2.1.4 (5 Dec 2026)
- Meetings by month: future months say "Meeting not held yet"; changes are real buttons ("Mark as no meeting", "Mark as meeting held", "Undo") so they don't read like a status.
- Removed the PA contact setting; the GRL welcome message no longer includes PA staff details.
- A name spelled slightly differently between minutes (one word, e.g. "Fernandes" / "Fernandez") counts as one person; the app notes the merge and shows the other spelling on their details.

## 2.1.3 (5 Dec 2026)
- Event names are cleaned before combining: agenda numbers ("3. Hay Dairies"), labels ("Post event: …") and ALL CAPS are removed, so the same event from different monthly decks shows once.
- Events with the same date and mostly the same people are combined (an event renamed between decks), with the other name shown as "also called".

## 2.1.2 (5 Dec 2026)
- Home splits attendance into **"Attendance concerns"** and **"Ready for the next step"** (Observers ready for a coffee chat, Grassroots Members attending again), so good news isn't mixed in with problems.
- Clearer wording: "Completed the 3 Observer meetings (attended 4)" instead of "4 of 3".

## 2.1.1 (5 Dec 2026)
- "No phone number in the response sheet" now sits under the person's details instead of next to the buttons.

## 2.1.0 (5 Dec 2026)
- **Attendance counts the whole term** (Year 1 and Year 2 together) against the meetings held from the term start until today, with no-meeting months left out. The year switch is gone.
- **Events are the project slides** in the monthly meeting decks ("Our Projects" chapter): the slide title is the event (e.g. "Drone Discovery Workshop") and the names box lists the people in charge. Names that fit more than one person (e.g. two people called "Jia En") are listed instead of guessed.
- **Sync shows each part as soon as it's ready** (responses, then minutes, then slides).
- **Meetings by month** is now a clear list with buttons ("No meeting", "There was a meeting", "Undo").
- Clearer wording: each Home card explains itself; progress labels like "Added to the ad-hoc Telegram group" and "PA form submitted, awaiting approval".
- Message buttons: sign-ups link to minutes names again when most of the name matches, and the app shows which sign-up a phone number came from. People with no phone number say so.
- The Excel report follows the same changes (whole-term attendance, events with people in charge).
- Full-check fixes before release:
  - People who stop appearing in the minutes count as absent, and after 3 missing minutes are flagged "check whether they've left" instead of quietly disappearing.
  - A minutes file with no attendance list is skipped (and listed) instead of marking everyone absent.
  - The attendance and events tables scroll sideways on phones again.
  - Slides: line breaks inside titles, two-line chapter headings, "ICs: …" names boxes and title-plus-names boxes are read correctly. Committee members are matched before old sign-ups.
  - Someone signing up again this term starts fresh (an old "No reply" no longer hides them).
  - The PA staff contact is now set in Settings instead of being in the public code.
  - Minutes parser: "1. COMMENCEMENT", "ABSENT WITH APOLOGY" and headings on the same row as a name.
  - Smaller: no-phone note in the sign-up list, numbers in the table match each status, errors shown on empty pages, Esc closes windows, bigger tap targets, the current month shows "waiting for minutes" after its meeting date.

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
