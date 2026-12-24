# Olympus Night: review follow-ups

From the code review of 2026-12-23. Items 1–6 were fixed in the "secure game" update
(`supabase/2026-12-23_secure_game.sql` + app changes). Everything below is still open
unless marked otherwise.

## Done in the secure-game update (for reference)

1. Database locked down: only the host account (Kevin) can manage songs and run the TV;
   phones act only through checked database functions; delete asks for confirmation.
2. The TV resumes its room after a refresh (game state, worthy streak and last game's songs
   now live in the database); a click restores sound.
3. "Main menu" then "Start game" works (one start function for TV and phones).
4. Phase times and answer speed are measured by the database clock; countdowns sync to it.
5. Answers are refused once the round closes and can't be changed; the answer, title,
   artist and video stay hidden from phones until the reveal; phones can't see others'
   answers before the reveal.
6. TV and phones use the same ranking (ties: faster average answer), also for the winner.

Side effects of that work: #8 below is fixed (ready flags reset at start and together with
"finished"); answers sent for the wrong round are now refused (part of #7); the CONTINUE /
NEXT PHASE buttons no longer pass a click event as the advance source; the same video can't
come up twice in one game; phones no longer use their own locally saved songs.

## Game flow (open)

- **#7 Out-of-order refreshes.** Every database change makes each screen reload everything;
  an older reload can finish last and overwrite newer data (brief wrong screen). Phone sets
  the room before the round, so it can show the previous question for a moment. Fix: a
  request counter that ignores stale reloads, apply all state at once, debounce reloads.
- **#9 Play Again erases the previous game.** Rounds/answers are deleted on each new game.
  Fix: add a game number to rounds instead of deleting.
- **#10 Clip timer starts before the music.** Each phase mounts a new YouTube player; the
  countdown starts when the database changes, the video 0.5–2 s later. Fix: one persistent
  player; start the clip phase when the video actually plays.
- **#11 "SKIP TO ANSWERING" button reveals the answer** (the answering phase no longer
  exists). Relabel to "REVEAL NOW".
- **#12 Rejoin lockout / ghost players.** A phone that lost its session can't rejoin under
  its name, and the ghost blocks "everyone answered". Also after this update every phone must
  join again once (old sessions have no secret). Fix: let a player reclaim their name; kick
  button on the TV.

## Smaller issues (open)

- Scoring window still includes the 6 s answering phase that no longer exists (slowest
  correct answer ≈ 110 pts, not 100); comment says 1000/500 but code is 100/50. Changing it
  changes scores vs. past games — decide first.
- Reveal replay starts at clip start + 15 s (hardcoded); 6 songs have clips that aren't 15 s.
- Phone ring assumes 20 s (clips are 15 s); phone label always says "NAME THE SONG".
- Worthy vote ">49%" = half (2-player game: one vote plays the full song).
- QR code comes from api.qrserver.com (outside service).
- No player cap (lobby shows 8 slots).
- Background-tab throttling can slow the TV's timers if its tab isn't in front.

## Song vault (open)

- 110 of 221 songs store the answer as text, not a letter. Games convert it, but the edit
  page doesn't highlight the right letter and editing an option can make it unscorable.
  One-time conversion to letters.
- Auto-fill copies YouTube titles/channel names: 73 raw titles ("(Official Music Video)"),
  35 channel names as artist ("Topic", "SiaVEVO"). Clean up + stop using the channel name.
- Duplicates: Savin' Me ×2, Mixed Emotions ×2. Warn on duplicate video ID when saving.
- "Saved locally instead" fallback: such songs live only in that browser and are no longer
  used by games at all (27 past rounds came from songs with no vault entry). Remove the
  fallback and show a clear error.
- Add-song page accepts any text as a video ID; use `lib/youtube.ts` parseYouTubeVideoId.
- Supabase returns at most 1000 rows per request: fine until the vault passes 1000 songs.

## Security leftovers (open)

- Room codes of rooms active in the last 24 h are readable, so a stranger who finds the site
  could join a running party. Fix: anonymous sign-in for phones, or a room PIN.
- **No longer valid:** the TV now signs in anonymously, which needs new sign-ups to stay ON.
  Supabase still allows new sign-ups (they get no rights, but turn it off:
  Authentication → Sign In / Providers → "Allow new users to sign up").
- Kevin's login uses a made-up address (kevin@olympus-night.invalid), so there is no
  "forgot password" email. To reset: run the login SQL again with a new password.
- Timing numbers (intro 1 s, reveal 15 s, worthy 360 s, forced worthy after 7) exist in both
  the SQL functions and `lib/room.ts`; keep them in sync.

## Housekeeping (open)

- GitHub `main` is the old Quiz Wizz app; the live site runs `olympus-night`. Make
  `olympus-night` the main branch.
- Restore a full `supabase/schema.sql` (base tables) next to the update file, and check it
  against the live database.
- Supabase free tier pauses after ~1 week idle: weekly keep-alive ping, or restore when needed.
- Unused code: `lib/game-machine.ts` (only `initialStatus` used), helpers in `lib/room.ts`
  (selectQuizEntryForRound, buildRoundPayloadFromQuizEntry, getReplayWindow, …), `/preview`
  page, `YoutubeMock`, the "leaderboard"/"answering" phases.
- Lint: 4 old errors (2 apostrophes in app/answer, Laurel component created during render)
  and 5 warnings.
- Leftover names/config: tab title "Olympus Night Integrated", README, env template port
  3001 vs 3002, LAN IP in next.config.ts.
- 155 old rooms and 351 player records are never cleaned up.
- Two Excel quiz files and CLAUDE_CODEBASE_ATTACHABLE.md are not in git.
