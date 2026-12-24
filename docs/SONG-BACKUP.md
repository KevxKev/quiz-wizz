# Backing up and restoring the songs

The songs live only in the live database. Take a backup before the release, and again whenever many
songs were added. It takes about a minute and changes nothing.

## Make a backup

1. Open a terminal in this project (in VS Code: **Terminal → New Terminal**).
2. Type `npm run backup:songs` and press Enter.
3. Type the host's username and password: the ones the current live site asks for. The password shows
   as stars, is used once, and is not stored.
4. Wait for **BACKUP COMPLETE**, and compare **Songs in the database** with
   **Songs in the backup**. The script has already read the file back and compared every field.
5. Copy the new folder to a second place, for example a USB stick.

The folder is `Olympus Night backups` in your Windows user folder, with one dated folder per backup:

| File | What it is |
|---|---|
| `songs.json` | The real backup: every field of every song |
| `songs.csv` | The same to read in Excel, with one column per answer |
| `restore-songs.sql` | Puts missing songs back |

**These files contain all the answers.** Do not put them in this project, on GitHub, or in a shared
folder. The script refuses to save inside a Git project.

### If it stops

- **"Username and password were not accepted"**: use the login of the live site's song page.
- **"No connection"**: Supabase pauses free projects after about a week without use. Open the project
  in the Supabase dashboard, press **Restore**, wait a few minutes and try again.
- **"This account sees no songs"**: that account is not the host's account.

### Without the script

Supabase dashboard → **Table Editor** → `quiz_entries` → **Export** → export the table as CSV. Compare the
number of lines with the number of records under the table. This file has no restore script.

## Restore songs

Only when songs were lost or damaged. Make a fresh backup first, even of a damaged collection.

**Songs were deleted:** Supabase dashboard → **SQL Editor** → paste the whole of `restore-songs.sql` → **Run**.
It adds the missing songs with their original ids. Songs that still exist are not touched, and
running it twice does no harm. The result shows the number of songs.

**Songs were changed and should go back:** in the file, delete the line
`on conflict (id) do nothing` and remove the `-- ` in front of the next line, then run it. Every song in the
backup returns to its saved state; later improvements to those songs are lost. Songs added since stay.

This was rehearsed on the local database: all songs deleted, restored, and compared field by field.
