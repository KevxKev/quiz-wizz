# Local development database

The game runs against a private copy of the database on this computer, in Docker.
It has the same structure and rules as the live one, with made-up songs and players.

## Every day

1. Open **Docker Desktop** and wait until its engine is running.
2. `npm run db:start` starts the database.
3. `npm run dev` starts the game at http://localhost:4100 (Ctrl+C stops it).
4. `npm run db:stop` stops the database when you are done. Your local data is kept.

Host login: http://localhost:4100/host, username `devhost`. The password is in `.env.local`.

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

## Files

- `migrations/`: the database structure. Put future changes in new files here.
- `seed.sql`: sample songs, players and games.
- `2026-12-23_secure_game.sql`: the update already applied to the live database (for reference).
