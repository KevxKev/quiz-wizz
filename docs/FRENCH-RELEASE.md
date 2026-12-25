# Putting the French version live

> **Released on 25 December 2026.** Left: restart the Forge, and the email sender (step 1 of GATHERING-RELEASE.md).
> The way back is the Vercel deployment `quiz-wizz-l7hcsk5nc`.

About ten minutes, while **nobody is playing**. Do the steps in this order: the present site works with the new database,
but the new site does not work with the old one.

- [x] 1. A fresh song backup ([SONG-BACKUP.md](SONG-BACKUP.md)).
- [x] 2. The live database gets `supabase/migrations/20261227100000_two_tongues.sql`. It only adds places for words.
- [x] 3. The French questions of the present songs. The file is private (it holds the songs) and is kept with the song
      backups. It skips a song that was changed since, and never touches English words, answers or clips.
      Songs added after 25 December 2026 have to be looked at first.
- [x] 4. The emails: templates in `supabase/templates/` and their subjects in `supabase/config.jsonc`.
- [x] 5. The site.
- [x] 6. The Forge's new version (it needs a restart).
- [x] 7. Check on the live site: the TV in English with a phone in French, one question, the library.

**Back:** promote the previous deployment in Vercel. The database can stay as it is.

## How the languages work

- Every screen has a language of its own; the TV and each phone choose separately. Only the letters A to D travel.
- First visit: French if the device's first language is French, otherwise English. A choice is remembered on that device.
- Titles, names and lyrics are never translated. Of one question either all four answers are translated or none.
- A question without French words is shown in English, except the common ones ("Which song is currently playing?"),
  which the game knows by itself.
- Emails follow the language of the account.

`npm run test:language` checks all of this against the local copy.
