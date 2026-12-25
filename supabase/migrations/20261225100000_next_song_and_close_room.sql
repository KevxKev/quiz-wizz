-- 1. The next song is chosen while the last answer is still on the TV, so that the TV can start
--    its clip early, silent and out of sight: YouTube shows its own buttons for the first
--    seconds of every start. Only the TV that hosts the room can ask, and only for the video and
--    its times. Phones cannot see that there is a next song at all.
-- 2. MAIN MENU closes the room.
--
-- Only adds to what is there: screens of the version before keep working. Run it before the new
-- version of the game goes live.

create table public.next_songs (
  room_id uuid primary key references public.rooms(id) on delete cascade,
  -- The round it follows. After any other round, the choice is worthless.
  after_round uuid not null references public.rounds(id) on delete cascade,
  quiz_entry_id uuid not null references public.quiz_entries(id) on delete cascade
);
alter table public.next_songs enable row level security; -- and no policy: only the functions below
revoke all on public.next_songs from public, anon, authenticated;

-- The choice itself, unchanged; it used to be the first part of _create_round.
create function public._pick_song(p_room_id uuid, p_avoid uuid[])
returns public.quiz_entries language plpgsql security definer set search_path = public, pg_temp as $$
declare
  e public.quiz_entries;
begin
  -- 1st choice: not played this game (by song or video) and not in the previous game.
  select q.* into e
  from public.quiz_entries q
  where q.is_active
    and not exists (
      select 1 from public.rounds r
      left join public.round_secrets s on s.round_id = r.id
      where r.room_id = p_room_id
        and (r.quiz_entry_id = q.id or coalesce(r.youtube_video_id, s.youtube_video_id) = q.youtube_video_id)
    )
    and not (q.id = any (coalesce(p_avoid, '{}')))
  order by random()
  limit 1;

  -- 2nd choice: allow last game's songs, still no repeats within this game.
  if not found then
    select q.* into e
    from public.quiz_entries q
    where q.is_active
      and not exists (select 1 from public.rounds r where r.room_id = p_room_id and r.quiz_entry_id = q.id)
    order by random()
    limit 1;
  end if;

  -- Last resort: any active song.
  if not found then
    select q.* into e from public.quiz_entries q where q.is_active order by random() limit 1;
  end if;

  if not found then
    raise exception 'no_songs';
  end if;
  return e;
end $$;

create or replace function public._create_round(p_room_id uuid, p_round_number integer, p_avoid uuid[])
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  e public.quiz_entries;
  v_correct text;
  v_index bigint;
  v_round_id uuid;
begin
  -- The song the TV has already prepared, if it still exists and is still in the collection.
  select q.* into e
  from public.next_songs n
  join public.rooms r on r.id = n.room_id and r.current_round_id = n.after_round
  join public.quiz_entries q on q.id = n.quiz_entry_id and q.is_active
  where n.room_id = p_room_id and p_round_number > 1;
  if not found then
    e := public._pick_song(p_room_id, p_avoid);
  end if;
  delete from public.next_songs where room_id = p_room_id;

  -- Old songs store the answer as text; convert it to its letter (A–D).
  v_correct := btrim(coalesce(e.correct_answer, ''));
  if v_correct ~* '^[A-D]$' then
    v_correct := upper(v_correct);
  else
    select t.ord into v_index
    from jsonb_array_elements_text(e.answer_options) with ordinality as t(opt, ord)
    where lower(btrim(t.opt)) = lower(v_correct)
    limit 1;
    if v_index is not null then
      v_correct := chr(64 + v_index::integer);
    end if;
  end if;

  insert into public.rounds (
    room_id, round_number, quiz_entry_id, prompt_text, answer_options, correct_answer,
    youtube_video_id, clip_start_seconds, clip_end_seconds, playback_mode,
    entry_title, entry_artist, entry_category, state
  ) values (
    p_room_id, p_round_number, e.id, e.prompt_text, e.answer_options, null,
    null, e.clip_start_seconds, e.clip_end_seconds, e.playback_mode,
    null, null, e.category, 'clip_playing'
  )
  returning id into v_round_id;

  insert into public.round_secrets (round_id, correct_answer, youtube_video_id, entry_title, entry_artist)
  values (v_round_id, v_correct, e.youtube_video_id, e.title, e.artist);

  return v_round_id;
end $$;

-- For the TV: the clip after this one, or null. Asking again gives the same song.
create function public.host_next_song(p_room_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_room public.rooms := public._host_acts(p_room_id);
  e public.quiz_entries;
begin
  if v_room.status not in ('revealed', 'worthy_playing') or v_room.current_round_id is null
     or v_room.current_round_number >= coalesce(v_room.total_rounds, 5) then
    return null;
  end if;
  select q.* into e
  from public.next_songs n join public.quiz_entries q on q.id = n.quiz_entry_id and q.is_active
  where n.room_id = p_room_id and n.after_round = v_room.current_round_id;
  if not found then
    e := public._pick_song(p_room_id, v_room.previous_entry_ids);
    insert into public.next_songs (room_id, after_round, quiz_entry_id) values (p_room_id, v_room.current_round_id, e.id)
      on conflict (room_id) do update set after_round = excluded.after_round, quiz_entry_id = excluded.quiz_entry_id;
  end if;
  return jsonb_build_object('after_round', v_room.current_round_id, 'youtube_video_id', e.youtube_video_id,
    'clip_start_seconds', e.clip_start_seconds, 'clip_end_seconds', e.clip_end_seconds, 'playback_mode', e.playback_mode);
end $$;

create function public.close_room(p_room_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- Closed already, perhaps by the attempt before this one: nothing to do.
  if exists (select 1 from public.rooms where id = p_room_id and closed_at is not null) then return; end if;
  perform public._host_acts(p_room_id);
  update public.rooms set closed_at = now() where id = p_room_id;
end $$;

revoke all on function public._pick_song(uuid, uuid[]), public.host_next_song(uuid), public.close_room(uuid) from public, anon, authenticated;
grant execute on function public.host_next_song(uuid), public.close_room(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
