-- A game of 12 songs, beside 5, 25 and 50. Both functions are unchanged but for that number.
-- Safe to run while games are being played, and before the new pages are live.
create or replace function public.host_set_rounds(p_room_id uuid, p_total_rounds integer)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._host_acts(p_room_id);
  if p_total_rounds is null or p_total_rounds not in (5, 12, 25, 50) then raise exception 'rounds_invalid'; end if;
  update public.rooms set total_rounds = p_total_rounds where id = p_room_id and status in ('lobby', 'finished');
end $$;

create or replace function public.start_game(p_room_id uuid, p_total_rounds integer default null, p_room_player_id uuid default null, p_secret uuid default null)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_room public.rooms;
  v_is_host boolean := auth.uid() is not null and public.hosts_room(p_room_id);
  v_total integer;
  v_previous uuid[];
  v_round_id uuid;
begin
  if not v_is_host then raise exception 'not_allowed'; end if;

  select * into v_room from public.rooms where id = p_room_id for update;
  if not found or v_room.closed_at is not null then raise exception 'room_not_found'; end if;

  -- Already started (pressed twice): do nothing.
  if v_room.status not in ('lobby', 'finished') then
    return json_build_object('started', false, 'status', v_room.status);
  end if;

  v_total := coalesce(p_total_rounds, v_room.total_rounds, 5);
  if v_total not in (5, 12, 25, 50) then v_total := 5; end if;

  -- Remember the songs of the game being replaced so the new game avoids them.
  select coalesce(array_agg(r.quiz_entry_id) filter (where r.quiz_entry_id is not null), '{}')
    into v_previous
  from public.rounds r where r.room_id = p_room_id;
  if cardinality(v_previous) = 0 then v_previous := coalesce(v_room.previous_entry_ids, '{}'); end if;

  delete from public.rounds where room_id = p_room_id;  -- answers and secrets go with them
  delete from public.game_songs where room_id = p_room_id;
  update public.room_players set worthy_vote = null, is_ready = false, in_results = false
    where room_id = p_room_id and not is_host;

  perform public._draw_game(p_room_id, v_total, 1, v_previous);
  v_round_id := public._create_round(p_room_id, 1, v_previous);

  update public.rooms
    set current_round_id = v_round_id,
        current_round_number = 1,
        total_rounds = v_total,
        status = 'playing',
        phase_started_at = now(),
        phase_ends_at = now() + interval '12 seconds',  -- the opening
        winner_name = null,
        rounds_since_worthy = 0,
        previous_entry_ids = v_previous
    where id = p_room_id;

  return json_build_object('started', true, 'round_id', v_round_id);
end $$;
notify pgrst, 'reload schema';
