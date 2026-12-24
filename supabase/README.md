# Local development database

The game runs against a private copy of the database on this computer, in Docker.
It has the same structure and rules as the live one, with made-up songs and players.

## Every day

1. Open **Docker Desktop** and wait until its engine is running.
2. `npm run db:start` starts the database.
3. `npm run dev` starts the game at http://localhost:4100 (Ctrl+C stops it).
4. `npm run db:stop` stops the database when you are done. Your local data is kept.

Playing needs no login: open http://localhost:4100/host for the TV. Only the song list
(http://localhost:4100/entries) asks for one: username `devhost`, password in `.env.local`.

## Other commands

| Command | What it does |
|---|---|
| `npm run db:reset` | Deletes local data and starts over with the sample data |
| `npm run test:game` | Plays a full game with one TV and three phones (needs steps 1–3). Add `-- --show` to watch |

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

3. When the new version goes live, and not before, run
   `migrations/20261223200000_opening_cinematic.sql`. It makes the introduction of the first round
   12 seconds long instead of 1, for the opening of the Temple of Dionysus. Question time does not
   change.

## Files

- `migrations/`: the database structure. Put future changes in new files here.
- `seed.sql`: sample songs, players and games.
- `2026-12-23_secure_game.sql`: the update already applied to the live database (for reference).
