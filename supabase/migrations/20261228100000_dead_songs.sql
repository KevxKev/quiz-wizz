-- A video that YouTube no longer gives us (removed, private, or blocked on our address by its
-- owner, as Vevo does with single videos) is not a question. The TV notices it, normally while
-- it warms up the next song behind the last answer, and asks for another song in its place.
--
-- Nothing is remembered about the song itself: a video that is blocked in one country plays in another.
-- Only the TV knows what it was refused tonight (p_refused), so that those songs are not drawn again.
create function public.host_replace_song(p_room_id uuid, p_video text, p_refused text[] default '{}')
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_room public.rooms := public._host_acts(p_room_id);
  v_now boolean := v_room.status in ('playing', 'clip_playing', 'answering');   -- the question itself, not the next one
  v_number integer := v_room.current_round_number + case when v_now then 0 else 1 end;
  v_avoid uuid[];
  v_round_id uuid;
begin
  if not v_now and (v_room.status not in ('revealed', 'worthy_playing') or v_number > coalesce(v_room.total_rounds, 5)) then return null; end if;
  -- Asked twice, or too late: the place has another song already.
  if not exists (select 1 from public.game_songs g where g.room_id = p_room_id and g.round_number = v_number and g.youtube_video_id = p_video) then return null; end if;

  -- Neither a song of the game before nor one of this game, played or still to come.
  select coalesce(v_room.previous_entry_ids, '{}') || array_agg(g.quiz_entry_id) into v_avoid from public.game_songs g where g.room_id = p_room_id;
  v_avoid := v_avoid || array(select q.id from public.quiz_entries q where q.youtube_video_id = any (p_refused[1:100]));
  if v_now then delete from public.rounds where id = v_room.current_round_id; end if;
  delete from public.game_songs where room_id = p_room_id and round_number = v_number;
  perform public._draw_game(p_room_id, v_number, v_number, v_avoid);
  if not v_now then return public.host_next_song(p_room_id); end if;

  -- The same round again with a new question. Nobody loses time or an answer to it.
  v_round_id := public._create_round(p_room_id, v_number, v_avoid);
  update public.rooms set current_round_id = v_round_id, status = 'playing',
      phase_started_at = case when status = 'playing' then phase_started_at else now() end,
      phase_ends_at = case when status = 'playing' then greatest(phase_ends_at, now() + interval '5 seconds') else now() + interval '5 seconds' end
    where id = p_room_id;
  return jsonb_build_object('round_id', v_round_id);
end $$;
revoke all on function public.host_replace_song(uuid, text, text[]) from public, anon, authenticated;
grant execute on function public.host_replace_song(uuid, text, text[]) to authenticated, service_role;
