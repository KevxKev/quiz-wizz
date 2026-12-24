# Local development database

The game runs against a private copy of the database on this computer, in Docker.
It has the same structure and rules as the live one, with made-up songs and players.

## Every day

1. Open **Docker Desktop** and wait until its engine is running.
2. `npm run db:start` starts the database.
3. `npm run dev` starts the game at http://localhost:4100 (Ctrl+C stops it).
4. `npm run db:stop` stops the database when you are done. Your local data is kept.

Nothing needs a login: open http://localhost:4100/host for the TV and
http://localhost:4100/entries for the songs.

## Other commands

| Command | What it does |
|---|---|
| `npm run db:reset` | Deletes local data and starts over with the sample data |
| `npm run test:game` | Plays a full game with one TV and three phones (needs steps 1–3). Add `-- --show` to watch |
| `npm run test:rooms` | 24 players, removing and returning, votes, privacy, late network answers, new rooms (about a minute) |
| `npm run test:rooms -- --marathon` | 24 players × 50 rounds; every score is calculated a second time and compared on the TV and all phones |
| `npm run test:rooms -- --marathon --lifelike` | The same with answers and votes spread over time, for a true picture of the network use (5 minutes) |
| `npm run test:graphics` | ENTER OLYMPUS, the graphics levels, 4K, the 2D version, and that phones download no 3D (about a minute, needs a graphics card) |
| `npm run test:songs` | The Library and the Scriptorium |
| `npm run test:world` | Every way through the 3D world, there and back (needs a graphics card) |

Run these tests one after the other: they share the same songs.

Browse the local data at http://127.0.0.1:54323 while the database is running.

## Good to know

- **The live database is off limits here.** `next.config.ts` stops the app if anything but
  Vercel's production build points to it. Never run `supabase link` or `supabase db push`
  against the live project from this folder.
- `.env.local` is written by `db:start` and is never committed. The earlier live settings are
  in `.env.live-backup.local`, which the app does not read.
- Real phones can't join a local game: the database address only works on this computer.
- "permission denied" on a port after a restart: Windows reserved it. Run
  `npm run dev -- --port 4200`, or restart Windows.

## Putting the login-free TV live

The TV signs in as an anonymous guest by itself, and each guest controls only the rooms they
created. Before this version goes live, the live project needs these, in this order:

1. Supabase dashboard → Authentication → allow **anonymous sign-ins**.
2. Run `migrations/20261223180000_host_without_login.sql` in the SQL editor.

The current live site keeps working after both.

The rest belongs to the moment the new version goes live. Choose a time when nobody is playing.

3. Just before: `migrations/20261223200000_opening_cinematic.sql`, then
   `migrations/20261224120000_reliable_rooms.sql`, then
   `migrations/20261224180000_lighter_readings.sql`. The first makes the introduction of the first
   round 12 seconds long instead of 1. The second adds the limit of 24 players, removing and
   returning, closed rooms, and one numbered picture of the game for each screen. The
   third lets screens skip finished rounds they already have; **without it the new version cannot
   read a room**. The old version keeps working after all three, only with the longer introduction.
4. Put the new version live and play one short round.
5. Then `migrations/20261224130000_private_rooms.sql`. It closes the tables to the public, so
   room codes can no longer be listed. **The old version stops working at this point**; going
   back to it means restoring those permissions first.

**Decide before going live:** `migrations/20261224200000_open_library.sql` opens the songs to everyone, as
the library has no login. Without it the library is empty on the live site. With it, **anyone who
finds the site can read the answers, and change or delete every song.** Make a backup first, or
bring in profiles before.

Also check in the dashboard:

- **Authentication → Rate limits:** each new TV browser, and each browser that opens the library, uses one anonymous sign-in, by default 30 an
  hour from one network. Phones need none.
- **Realtime → Settings:** private channels must be allowed. Without live messages the game still
  works, but reacts up to five seconds later.

## Files

- `migrations/`: the database structure. Put future changes in new files here.
- `seed.sql`: sample songs, players and games.
- `2026-12-23_secure_game.sql`: the update already applied to the live database (for reference).
