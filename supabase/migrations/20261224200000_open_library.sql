-- The Library of the Muses is open to all: whoever opens it can read, add, change and delete songs
-- without a username or password. The browser signs in by itself as an anonymous guest, as the TV
-- does. Everything else keeps its rules. To close it again (profiles, later), drop this policy:
-- quiz_entries_admin still stands behind it.
create policy quiz_entries_open on public.quiz_entries for all to authenticated
  using (true)
  with check (true);
