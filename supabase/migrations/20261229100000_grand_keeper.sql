-- One account, and only ever one, looks after the Grand Library from inside the game.
--
-- The rules of quiz_entries stay as they are: with them a browser reaches the songs of its own
-- account and nothing else. The Grand Library opens only through the three functions below, and each
-- of them asks first whether the caller is the keeper. Who that is stands in a table no browser can
-- read or write; it is filled by hand in the database (docs/GATHERING.md) and never in this project.
--
-- Songs set aside for somebody (no owner, not active) are not part of it.

create table public.grand_keeper (
  -- Room for one row, so there can never be a second keeper.
  only_one boolean primary key default true check (only_one),
  account_id uuid not null references auth.users(id) on delete cascade
);
alter table public.grand_keeper enable row level security; -- and no policy
revoke all on public.grand_keeper from public, anon, authenticated;
grant all on public.grand_keeper to service_role;

-- A guest, an unconfirmed or a closed account is nobody (_account), and so never the keeper.
create function public._is_keeper()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.grand_keeper k where k.account_id = public._account());
$$;

create function public.grand_songs()
returns setof public.quiz_entries language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public._is_keeper() then raise exception 'not_keeper'; end if;
  return query select * from public.quiz_entries q where q.owner_id is null and q.is_active;
end $$;

-- p_id: the song to change, or null for a new one. Only what the Scriptorium asks for can be written.
create function public.grand_save(p_song jsonb, p_id uuid default null)
returns public.quiz_entries language plpgsql security definer set search_path = public, pg_temp as $$
declare
  s public.quiz_entries := jsonb_populate_record(null::public.quiz_entries, p_song);
  v public.quiz_entries;
begin
  if not public._is_keeper() then raise exception 'not_keeper'; end if;
  if p_id is null then
    insert into public.quiz_entries (owner_id, is_active, title, artist, category, creator, youtube_video_id, clip_start_seconds, clip_end_seconds,
        playback_mode, prompt_text, answer_options, correct_answer, translations)
      values (null, true, s.title, s.artist, s.category, s.creator, s.youtube_video_id, s.clip_start_seconds, s.clip_end_seconds,
        s.playback_mode, s.prompt_text, s.answer_options, s.correct_answer, coalesce(s.translations, '{}'::jsonb))
      returning * into v;
  else
    update public.quiz_entries q set title = s.title, artist = s.artist, category = s.category, creator = s.creator, youtube_video_id = s.youtube_video_id,
        clip_start_seconds = s.clip_start_seconds, clip_end_seconds = s.clip_end_seconds, playback_mode = s.playback_mode, prompt_text = s.prompt_text,
        answer_options = s.answer_options, correct_answer = s.correct_answer, translations = coalesce(s.translations, '{}'::jsonb)
      where q.id = p_id and q.owner_id is null and q.is_active
      returning * into v;
    if v.id is null then raise exception 'song_gone'; end if;
  end if;
  -- Every game draws from here.
  if public._playable(v) is not true then raise exception 'song_unplayable'; end if;
  return v;
end $$;

create function public.grand_remove(p_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public._is_keeper() then raise exception 'not_keeper'; end if;
  delete from public.quiz_entries q where q.id = p_id and q.owner_id is null and q.is_active;
end $$;

-- As before, and the keeper learns that they are. Nobody else is told that there is one.
create or replace function public.my_profile()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id uuid := public._account();
  p public.profiles;
begin
  if v_id is null then raise exception 'no_account'; end if;
  select * into p from public.profiles where id = v_id;
  if not found then
    insert into public.profiles (id, player_name)
      select v_id, case when char_length(n.name) >= 2 then n.name else 'Player' end
      from (select btrim(left(public._tidy_name(u.raw_user_meta_data ->> 'player_name'), 16)) as name from auth.users u where u.id = v_id) n
      on conflict (id) do nothing;
    select * into p from public.profiles where id = v_id;
  end if;
  return jsonb_build_object('player_name', p.player_name, 'created_at', p.created_at,
    'songs', (select count(*) from public.quiz_entries where owner_id = v_id),
    'playable', (select count(*) from public.quiz_entries q where q.owner_id = v_id and public._playable(q)))
    || case when public._is_keeper() then jsonb_build_object('keeper', true) else '{}'::jsonb end;
end $$;

revoke all on function public._is_keeper(), public.grand_songs(), public.grand_save(jsonb, uuid), public.grand_remove(uuid) from public, anon, authenticated;
grant execute on function public.grand_songs(), public.grand_save(jsonb, uuid), public.grand_remove(uuid) to authenticated;

notify pgrst, 'reload schema';
