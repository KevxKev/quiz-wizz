# Putting the new Olympus Night live

> **Done on 24 December 2026.** Steps 1 to 14 are finished. The library was open for a few hours; since `20261225200000_close_library.sql` only its keeper gets in. Left: the full test with
> friends (step 15 onwards). The way back is Rollback B; the old version is the Vercel deployment
> `dpl_DhRGj4Y8v96gW56YJ8G9jEBbv7J5` of branch `olympus-night`.

A checklist from top to bottom. You need the Supabase dashboard, the Vercel dashboard, this project on
your computer, and about an hour and a half when nobody is playing.

- Do the steps **in order** and tick each one. Stop when something does not match; the old game keeps
  working until step 14.
- "Run a file" means: open it in VS Code, copy **everything**, paste it into a new query in Supabase →
  **SQL Editor**, press **Run**, and check that it says *Success*. Run each file **once**.
- If a file shows a red error, nothing of it was applied. Do not try the next one; note the message.
- Never use `supabase link`, `supabase db push` or `supabase db reset` with the live project.

---

## Part 1: Preparation (any day before)

The current live site keeps working through all of Part 1.

- [ ] **1. Back up the songs.** `npm run backup:songs`, as described in [SONG-BACKUP.md](SONG-BACKUP.md). Compare
      the two numbers and copy the folder to a second place. **Do not go on without this.**

- [ ] **2. Back up the database.**
  - On a paid Supabase plan: **Database → Backups** shows daily backups. Check that today's is there.
  - On the free plan there are none. With Docker Desktop running, open a terminal in your user folder
    (not in this project):
    1. Supabase → **Connect** → copy the **Session pooler** address. Put your database password in place
       of `[YOUR-PASSWORD]`. (Forgotten? **Database → Settings → Reset database password**; the game does
       not use it.)
    2. `npx supabase db dump --db-url "THE ADDRESS" -f "Olympus Night backups/structure.sql"`
    3. `npx supabase db dump --db-url "THE ADDRESS" --data-only -f "Olympus Night backups/data.sql"`
  - Keep these files as private as the songs. They are for an expert in an emergency; you will probably
    never need them.

- [ ] **3. Look at the starting point.** Run `supabase/release-status.sql`. It only reads. Expected: the
      first line says **yes**, all numbered files say **NOT YET**, and the last line shows the same number of
      songs as your backup. Anything else: stop.

- [ ] **4. Supabase settings.**
  - **Authentication → Sign In / Providers**: turn on **Allow anonymous sign-ins**.
  - Same page: **Allow new users to sign up** must be **on**. Anonymous sign-ins do not work without it.
    (Earlier notes in this project advised turning it off. That no longer applies.)
  - Same page or **Attack Protection**: CAPTCHA protection must be **off**; the game cannot answer one.
  - **Authentication → Rate Limits**: anonymous sign-ins, 30 an hour per network by default, is enough. Each *new*
    browser that hosts or opens the library uses one. Phones use none.
  - **Realtime → Settings**: Realtime must be on. Private channels work with or without "Allow public
    access"; leave it **on** for now, as the old version needs it.

- [ ] **5. Run** `supabase/migrations/20261223180000_host_without_login.sql`.

- [ ] **6. Look at Vercel, without changing anything.**
  - **Settings → Environments → Production**: write down which branch is the production branch. The code
    of the current live site is on `olympus-night`; `main` still holds the old Quiz Wizz.
  - **Deployments**: find the one marked **Production / Current** and write down its address. That is
    your way back.
  - **Settings → Environment Variables**, for **Production**, there must be:

    | Name | Value |
    |---|---|
    | `NEXT_PUBLIC_SUPABASE_URL` | The address of the live Supabase project, `https://….supabase.co` |
    | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Its **publishable** (or "anon") key. Never the secret or service key |
    | `NEXT_PUBLIC_SITE_URL` | The public address of the game, `https://…`, without `/` at the end |

  - For **Preview** these must **not** point to the live project. The build stops by itself if they do, so
    a failed *preview* is harmless.

## Part 2: The release (nobody is playing)

- [ ] **7. Fresh song backup**, if songs were changed since step 1.

- [ ] **8. Run these four files, in this order:**
  1. `supabase/migrations/20261223200000_opening_cinematic.sql`
  2. `supabase/migrations/20261224120000_reliable_rooms.sql`
  3. `supabase/migrations/20261224180000_lighter_readings.sql`
  4. `supabase/migrations/20261224210000_eight_players.sql`

  Leave out `20261224130000_private_rooms.sql` and `20261224200000_open_library.sql`: their turn comes later.
  The old site still works now; only the pause before its first round is longer.

- [ ] **9. Decide about the library.** The new library has no login. For it to show songs, run
      `supabase/migrations/20261224200000_open_library.sql`.
  - **The risk:** from then on, **anyone who finds the site can read every answer, and change or delete
    every song**, without leaving a name. A program can do it as easily as a person, and there is no undo
    except your backup.
  - If you accept that: run the file, share the address only with friends, and make a song backup
    regularly.
  - If you don't: skip the file. Games work normally, but the library page stays empty. Songs can then be
    edited in Supabase → Table Editor. You can open it later.
  - To close it again at any time: run `supabase/rollback/close_library.sql`.

- [ ] **10. Check:** run `supabase/release-status.sql`. Everything says **yes** except
      `private_rooms` (and `open_library`, if you skipped it).

- [ ] **11. Send the code to GitHub** under a name of its own. In a terminal in this project:
      `git push origin olympus-3d:olympus-live`
      Vercel may start a preview of it; that one may fail (see step 6).

- [ ] **12. Put it live.** Vercel → **Settings → Environments → Production → Branch Tracking**: change the branch
      to `olympus-live` and save. Then start the first build of it:
      `git commit --allow-empty -m "Release"` and `git push origin olympus-3d:olympus-live`
      In **Deployments** a **Production** build appears. Wait until it is **Ready** (a few minutes). If it
      fails, the old site simply stays; read the last lines of its log.
      From now on every push to `olympus-live` goes live, and nothing else does.

- [ ] **13. First test, before the last file.** Open the public address on the TV or computer, and join with
      **two real phones** (one of them on mobile data, not Wi-Fi).
  - [ ] The menu appears, and ENTER OLYMPUS starts the flight and the music
  - [ ] HOST A GAME → CREATE ROOM shows a code and a QR code
  - [ ] Both phones get in, one by scanning, and the TV shows them within a second or two
  - [ ] READY and START GAME work; the YouTube clip plays **with sound**
  - [ ] Play 5 rounds to the end; the scores and the champion are right on the TV and the phones

  If something important fails: **go back** (Rollback A) and look for the cause without hurry.

- [ ] **14. Close the last door.** Run `supabase/migrations/20261224130000_private_rooms.sql`. From now on
      nobody can list rooms, players or answers. **The old version no longer works after this.**
      Run `supabase/release-status.sql` once more: all **yes**.

## Part 3: The full test (right after step 14)

- [ ] **15. A game with friends:** as many of the eight as you can get, 25 rounds.
  - [ ] Eight players fit; a ninth reads "Olympus is full"
  - [ ] Reload a phone in the middle of a round: it comes straight back
  - [ ] Join with a taken name from another phone → "That's me" → LET IN on the TV → same score
  - [ ] Remove a player with PLAYERS → REMOVE: the round does not wait for them
  - [ ] Refresh the TV during a round: one touch, and the game goes on
  - [ ] Wi-Fi off and on again on one phone: "Connected again"
  - [ ] Audio only, video only and full clips; music and effects never cover a clip
  - [ ] SOUND: the volumes are right for the room, and still the same after a reload
  - [ ] Worthy, the ceremony, a rematch, and NEW ROOM
  - [ ] From the sofa: everything important can be read
- [ ] **16. The library** (if open): search, open a song, change one letter, save, change it back.
- [ ] **17. The next day:** Supabase → **Reports** and **Logs** for errors, and one more song backup.

---

## Going back

**A. Before step 14**, nothing special is needed: Vercel → **Deployments** → the deployment you wrote down in
step 6 → **⋯ → Instant Rollback**. The old site is back within a minute and works with the changed
database.

**B. After step 14**, two actions in this order:
1. Run `supabase/rollback/undo_private_rooms.sql`. It gives the old version what it needs again.
2. Instant Rollback in Vercel, as in A.

Phones have to join again. To go forward again later: undo the rollback in Vercel (it keeps new versions
from going live until you do), test, then run `20261224130000_private_rooms.sql` again.

**Songs are damaged or gone:** see "Restore songs" in [SONG-BACKUP.md](SONG-BACKUP.md).

No step of this release deletes or changes a song. The release files and both rollback files were rehearsed
in this exact order on a local copy of the database structure.

## Afterwards

- Supabase pauses free projects after about a week without use. Open the dashboard a day before a party.
- Later changes: work on another branch, test locally, then push to `olympus-live`.
