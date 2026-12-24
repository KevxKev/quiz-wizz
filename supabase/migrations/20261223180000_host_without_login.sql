-- The TV no longer needs a username and password. It signs in as an anonymous guest by
-- itself, and each guest controls only the rooms they created. The song list still needs
-- the admin account. Requires "anonymous sign-ins" to be switched on in Supabase Auth.

alter table public.rooms add column host_user_id uuid default auth.uid();

create or replace function public.hosts_room(p_room_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select public.is_admin() or exists (
    select 1 from public.rooms where id = p_room_id and host_user_id = auth.uid()
  );
$$;

-- Creates a room together with its TV. Fails with a duplicate-key error if the code is taken.
create or replace function public.create_room(p_code text)
returns public.rooms language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_room public.rooms;
  v_player_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_allowed';
  end if;
  if coalesce(p_code, '') !~ '^[A-Z0-9]{4,8}$' then
    raise exception 'room_code_invalid';
  end if;
  insert into public.rooms (code, status, current_round_number, host_user_id)
    values (p_code, 'lobby', 0, auth.uid()) returning * into v_room;
  insert into public.players (nickname) values ('Host Screen') returning id into v_player_id;
  insert into public.room_players (room_id, player_id, nickname, is_host)
    values (v_room.id, v_player_id, 'Host Screen', true);
  return v_room;
end $$;

revoke all on function public.hosts_room(uuid) from public, anon;
revoke all on function public.create_room(text) from public, anon;
grant execute on function public.hosts_room(uuid) to authenticated, service_role;
grant execute on function public.create_room(text) to authenticated, service_role;

-- What a TV may do in its own room.
create policy rooms_host_update on public.rooms for update to authenticated
  using (host_user_id = auth.uid()) with check (host_user_id = auth.uid());
create policy room_players_host_update on public.room_players for update to authenticated
  using (public.hosts_room(room_id)) with check (public.hosts_room(room_id));
create policy answers_host_read on public.answers for select to authenticated
  using (public.hosts_room(room_id));
create policy round_secrets_host_read on public.round_secrets for select to authenticated
  using (exists (select 1 from public.rounds r where r.id = round_id and public.hosts_room(r.room_id)));

-- Same functions as before; "is the admin" became "hosts this room".

CREATE OR REPLACE FUNCTION public.advance_room(p_room_id uuid, p_from_status text, p_round_id uuid, p_winner_name text DEFAULT NULL::text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_room public.rooms;
  v_round public.rounds;
  v_start integer;
  v_end integer;
  v_clip_seconds integer;
  v_players integer;
  v_worthy_yes integer;
begin
  if not public.hosts_room(p_room_id) then
    raise exception 'not_allowed';
  end if;

  select * into v_room from public.rooms where id = p_room_id for update;
  if not found then
    raise exception 'room_not_found';
  end if;

  if v_room.status is distinct from p_from_status or v_room.current_round_id is distinct from p_round_id then
    return json_build_object('advanced', false, 'status', v_room.status);
  end if;

  select * into v_round from public.rounds where id = v_room.current_round_id;

  if v_room.status = 'playing' then
    -- Intro over: start the clip. Clip length matches getClipPlayDurationSeconds (min 5 s).
    v_start := greatest(0, coalesce(v_round.clip_start_seconds, 0));
    v_end := greatest(v_start + 1, coalesce(v_round.clip_end_seconds, v_start + 15));
    v_clip_seconds := greatest(5, v_end - v_start);
    update public.rounds set state = 'clip_playing' where id = v_round.id;
    update public.rooms
      set status = 'clip_playing', phase_started_at = now(),
          phase_ends_at = now() + make_interval(secs => v_clip_seconds)
      where id = p_room_id;

  elsif v_room.status in ('clip_playing', 'answering') then
    update public.rounds set state = 'revealed' where id = v_round.id;
    update public.rooms
      set status = 'revealed', phase_started_at = now(), phase_ends_at = now() + interval '15 seconds'
      where id = p_room_id;

  elsif v_room.status = 'revealed' then
    update public.rounds set state = 'closed' where id = v_round.id;

    select count(*), count(*) filter (where worthy_vote)
      into v_players, v_worthy_yes
    from public.room_players where room_id = p_room_id and not is_host;

    if v_room.rounds_since_worthy >= 7
       or (v_players > 0 and v_worthy_yes * 100.0 / v_players > 49) then
      update public.rooms
        set status = 'worthy_playing', rounds_since_worthy = 0,
            phase_started_at = now(), phase_ends_at = now() + interval '360 seconds'
        where id = p_room_id;
    else
      update public.rooms set rounds_since_worthy = rounds_since_worthy + 1 where id = p_room_id;
      perform public._finish_or_next(p_room_id, p_winner_name);
    end if;

  elsif v_room.status in ('worthy_playing', 'leaderboard') then
    perform public._finish_or_next(p_room_id, p_winner_name);

  else
    return json_build_object('advanced', false, 'status', v_room.status);
  end if;

  return json_build_object('advanced', true);
end $function$;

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
        phase_ends_at = now() + interval '1 second',
        winner_name = null,
        rounds_since_worthy = 0,
        previous_entry_ids = v_previous
    where id = p_room_id;

  return json_build_object('started', true, 'round_id', v_round_id);
end $function$;
