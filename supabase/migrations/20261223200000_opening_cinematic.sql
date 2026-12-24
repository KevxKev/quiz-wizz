-- The first round of a game starts after a 12 second opening on the TV (the walk into the
-- Temple of Dionysus and a countdown). It is the existing "playing" phase, only longer, so
-- phones and TV share its deadline, no answers are accepted yet, and the question still gets
-- its full time and scoring afterwards. Later rounds keep their 1 second pause.
-- Same function as before, with one value changed.

CREATE OR REPLACE FUNCTION public.start_game(p_room_id uuid, p_total_rounds integer DEFAULT NULL::integer, p_room_player_id uuid DEFAULT NULL::uuid, p_secret uuid DEFAULT NULL::uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_room public.rooms;
  v_is_host boolean := auth.uid() is not null and public.hosts_room(p_room_id);
  v_total integer;
  v_previous uuid[];
  v_round_id uuid;
begin
  if not v_is_host then
    if p_room_player_id is null or p_secret is null
       or public._player_room(p_room_player_id, p_secret) is distinct from p_room_id then
      raise exception 'not_allowed';
    end if;
  end if;

  select * into v_room from public.rooms where id = p_room_id for update;
  if not found then
    raise exception 'room_not_found';
  end if;

  -- Someone else already started it (TV and phone pressed at once): do nothing.
  if not (v_room.status = 'lobby' or (v_is_host and v_room.status = 'finished')) then
    return json_build_object('started', false, 'status', v_room.status);
  end if;

  v_total := coalesce(p_total_rounds, v_room.total_rounds, 5);
  if v_total not in (5, 25, 50) then
    v_total := 5;
  end if;

  -- Remember the songs of the game being replaced so the new game avoids them.
  select coalesce(array_agg(r.quiz_entry_id) filter (where r.quiz_entry_id is not null), '{}')
    into v_previous
  from public.rounds r where r.room_id = p_room_id;
  if cardinality(v_previous) = 0 then
    v_previous := coalesce(v_room.previous_entry_ids, '{}');
  end if;

  delete from public.rounds where room_id = p_room_id;  -- answers and secrets go with them
  update public.room_players set worthy_vote = null, is_ready = false
    where room_id = p_room_id and not is_host;

  v_round_id := public._create_round(p_room_id, 1, v_previous);

  update public.rooms
    set current_round_id = v_round_id,
        current_round_number = 1,
        total_rounds = v_total,
        status = 'playing',
        phase_started_at = now(),
        phase_ends_at = now() + interval '12 seconds',  -- the opening; was 1 second
        winner_name = null,
        rounds_since_worthy = 0,
        previous_entry_ids = v_previous
    where id = p_room_id;

  return json_build_object('started', true, 'round_id', v_round_id);
end $function$;
