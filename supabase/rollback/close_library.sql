-- Closes the Library of the Muses again: from now on only the host's own account can read or change
-- songs, as before 20261224200000_open_library.sql. The games go on as usual, but the library page
-- stays empty until accounts exist. No song is changed.
drop policy if exists quiz_entries_open on public.quiz_entries;
