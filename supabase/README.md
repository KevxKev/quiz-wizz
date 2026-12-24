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
| `npm run test:rooms` | 8 players, removing and returning, votes, privacy, late network answers, new rooms (about a minute) |
| `npm run test:rooms -- --marathon` | 8 players × 50 rounds; every score is calculated a second time and compared on the TV and all phones |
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

## Going live

Follow [docs/GO-LIVE.md](../docs/GO-LIVE.md), step by step. The live database gets the migrations in a
different order than their names suggest: `private_rooms` comes last, because the old version of the game
stops working with it. `release-status.sql` shows how far a database is.

**The open library:** `migrations/20261224200000_open_library.sql` opens the songs to everyone, as the
library has no login. On a public site **anyone can then read all answers, and change or delete every
song**, without leaving a name. The protection for now is a recent [song backup](../docs/SONG-BACKUP.md);
`rollback/close_library.sql` closes it again.

### Possible later: accounts for the library

Not built, and nothing depends on it. If the library should ever be safe on a public site:

- accounts with a profile (playing and hosting stay without a login)
- a personal song library for each account
- a shared mainstream library that everyone can play from
- an owner for every song, and rules for who may edit or delete it

## Files

- `migrations/`: the database structure. Put future changes in new files here.
- `rollback/`: undoes single release steps. `release-status.sql`: shows which steps a database has.
- `seed.sql`: sample songs, players and games.
- `2026-12-23_secure_game.sql`: the update already applied to the live database (for reference).
