# olympus-night-integrated

Clean integration project: Olympus Night visual direction + Quiz Wizz game engine.

## First implemented flow

- Host creates room
- Phone joins room
- Joined player appears in host lobby in realtime

## Run

1. Install deps:

   npm install

2. Start the local database (Docker Desktop must be running):

   npm run db:start

3. Start dev server:

   npm run dev

4. Open:

   - Host: http://localhost:4100/host
   - Phone join: http://localhost:4100/join

5. Stop: Ctrl+C, then `npm run db:stop`

Details, host login and the automated game test: [supabase/README.md](supabase/README.md)
