# Putting the Gathering of the Muses live

A checklist from top to bottom, about an hour, at a time when **nobody is playing**.

> **Released on 25 December 2026.** Done: steps 2, 3, 5 to 9, and the Forge's new version of step 12 (it needs a restart).
> Done since: 1 (30 December 2026), 4, 10 and 11. **Left: Part 3.** The emails often land in the spam folder; games
> without an account need none. The way back is the Vercel deployment `quiz-wizz-8vf4tifri`.

- Do the steps **in order**. Stop when something does not match: until step 9 the current game keeps working.
- "Run a file": Supabase → **SQL Editor** → new query → paste **everything** → **Run** → *Success*. A file with a red error
  changed nothing.
- Never use `supabase link`, `supabase db push` or `supabase db reset` with the live project.
- Never put an old song backup over the live songs: the Forge has added new ones since. Restoring only *adds what is
  missing* ([SONG-BACKUP.md](SONG-BACKUP.md)).

## Part 1: Any day before

- [x] **1. An address that sends the emails (you).** Accounts are confirmed by email. Supabase's own mail service is only
      for trying things out: two emails an hour, and only to members of the project. Without a site address of your own
      the simplest is a separate Gmail account for the game:
  1. Create the Gmail account, turn on 2-Step Verification, and make an **app password** (Google Account → Security).
  2. Supabase → **Authentication → Emails → SMTP Settings** → enable custom SMTP:
     host `smtp.gmail.com`, port `587`, username the Gmail address, password the app password,
     sender the same address, sender name `Olympus Night`.
  3. **Authentication → Rate Limits**: emails per hour, 30 is enough for friends.

  With a domain of your own, a service such as Brevo or Resend is the better choice; the fields are the same.
  The password belongs only in that dashboard, never in this project.

- [x] **2. Settings in Supabase → Authentication.**

  | Where | Setting | Value |
  |---|---|---|
  | Sign In / Providers | Allow new users to sign up | **on** |
  | | Allow anonymous sign-ins | **on** (as now; the TV needs it) |
  | | Email: Confirm email | **on** |
  | | Email: Secure email change | **on** |
  | | Email: Secure password change | **on** |
  | | Email: Minimum password length | **8** |
  | | Email: OTP length, expiry | **6**, **3600** |
  | URL Configuration | Site URL | `https://olympusnight.com` |
  | | Redirect URLs | `https://olympusnight.com/**` and `https://olympusnight.vercel.app/**` |
  | Attack Protection | CAPTCHA | **off** |

- [x] **3. The three emails.** Authentication → **Emails → Templates**. Paste each file completely, with its subject:

  | Template | File | Subject |
  |---|---|---|
  | Confirm signup | `supabase/templates/confirmation.html` | `Your Olympus Night code: {{ .Token }}` |
  | Reset password | `supabase/templates/recovery.html` | `Choose a new password for Olympus Night` |
  | Change email address | `supabase/templates/email_change.html` | `Confirm the new email of your Olympus Night account` |

  On a free plan the templates may only be editable after step 1.

- [x] **4. Whose the songs are (you).** `npm run songs:ownership -- --mine "the names you signed songs with"`.
      Open `report.md` in the new folder under `Olympus Night backups`. Decide about the songs under **Uncertain**: add
      their name to `--mine` (`"(none)"` for songs without one), or put single ids from `songs.csv` into a text file and add
      `--mine-ids that-file.txt`. What stays uncertain stays in the Grand Library and can be moved later.

## Part 2: The release

- [x] **5. Let the Forge rest.** No job is running and no approved song is still on its way. Close it.
- [x] **6. Back up.** `npm run backup:songs`, and compare the two numbers. On the free plan also a copy of the database:
      step 2 of [GO-LIVE.md](GO-LIVE.md). Copy both to a second place. **Not without this.**
- [x] **7. Run** `supabase/migrations/20261226100000_accounts_and_libraries.sql`, then
      `supabase/migrations/20261226110000_divine_mix.sql`. In this order, each once.
- [x] **8. Check:** `supabase/release-status.sql` says **yes** everywhere, and the number of songs equals the backup.
      The current site still hosts games now; its library page shows no songs until step 9.
- [x] **9. Put the new version live.** From this project: `git push origin gathering-of-the-muses:olympus-live`.
      Vercel builds it; before, write down the deployment that is **Current**: it is the way back. No environment
      variable is new or changes: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SITE_URL`.
- [x] **10. Your account (you).** On the live site: SIGN IN → Create an account → enter the code from the email.
      It is an ordinary account, like everybody's.
- [x] **11. Your songs.** Now, not earlier, so that songs of the last days are in it:
      `npm run songs:ownership -- --mine "…" --email your@address`. Compare the report with step 4, then run its
      `assign.sql`. It moves only the songs it names, checks its own numbers and changes nothing if they do not agree.
- [ ] **12. The Forge.** In `C:\dev\muses-forge`: `git merge gathering-of-the-muses`, start it, read the live songs once. It
      now shows the Grand Library only. Approve one song and see it arrive.
      The old Forge also works, but would still read everybody's private songs: do not skip this.

## Part 3: The first evening

- [ ] Somebody **without** an account hosts on the TV: the game is as before, with the Grand Library only
- [ ] You join signed in: your name is there, the phone asks whether you bring your music
- [ ] A friend creates an account **from the room** and lands back in it
- [ ] The TV lobby says how many bring songs, and not who
- [ ] After a song of yours: "From the library of …" on the TV, 75 points at most for you, the usual for the others
- [ ] Start again: another selection; say no this time, and none of your songs comes
- [ ] Reload a phone, lose a phone and come back, refresh the TV: same seat, same points
- [ ] Forgotten password, change of password: the emails arrive (look in the spam folder too)
- [ ] The Library and the Scriptorium: add, change and delete a song

## Going back

**The site:** Vercel → Deployments → the one written down in step 9 → **Instant Rollback**. The previous version works with
the new database: hosting, joining and scores were tested together. Its library then shows only the songs of the account
that signs in there. Nothing has to be undone in the database, and nothing gets lost.

**Your songs:** `undo.sql`, next to `assign.sql`, puts exactly those songs back into the Grand Library.

**The database:** do not go back with the dump of step 6 unless everything else fails: songs, accounts and games since then
would be gone. Missing songs come back with `restore-songs.sql`.
