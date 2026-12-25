-- The Library of the Muses belongs to its keeper again: only an account listed in app_admins can
-- read, add, change or delete songs (quiz_entries_admin). Games go on as usual, because the database
-- itself picks their songs. No song is changed. Way back: 20261224200000_open_library.sql.
drop policy if exists quiz_entries_open on public.quiz_entries;
