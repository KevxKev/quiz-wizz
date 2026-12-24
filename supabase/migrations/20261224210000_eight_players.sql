-- Olympus Night is a party game for eight: at most 8 players in a room, instead of 24.
-- Run it after 20261224180000_lighter_readings.sql. It changes two functions and no data; running
-- it again does no harm. The TV itself does not count as a player.

-- Every way into a room passes this check, with the room locked, so that phones which join (or
-- come back) at the same moment are counted one after the other.
create or replace function public.keep_room_size()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.is_host or new.removed_at is not null then return new; end if;
  perform 1 from public.rooms where id = new.room_id for update;
  if public._players_in(new.room_id) >= 8 then raise exception 'room_full'; end if;
  return new;
end $$;

-- As before, with the new number: a phone hears at once that the room is full.
create or replace function public.enter_room(p_code text, p_nickname text)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_nickname text := btrim(regexp_replace(coalesce(p_nickname, ''), '\s+', ' ', 'g'));
  v_room public.rooms;
  v_known public.room_players;
  v_player_id uuid;
  v_room_player_id uuid;
  v_secret uuid;
begin
  if char_length(v_nickname) < 2 or char_length(v_nickname) > 16 then raise exception 'nickname_invalid'; end if;
  v_room := public._find_room(p_code);
  if v_room.id is null then return json_build_object('error', 'room_not_found'); end if;

  select * into v_known from public.room_players where room_id = v_room.id and lower(nickname) = lower(v_nickname);
  if found then
    return json_build_object('error', 'nickname_taken', 'can_return', not v_known.is_host);
  end if;
  if public._players_in(v_room.id) >= 8 then return json_build_object('error', 'room_full'); end if;

  insert into public.players (nickname) values (v_nickname) returning id into v_player_id;
  insert into public.room_players (room_id, player_id, nickname, is_host)
    values (v_room.id, v_player_id, v_nickname, false) returning id into v_room_player_id;
  insert into public.player_secrets (room_player_id) values (v_room_player_id) returning secret into v_secret;

  return json_build_object('room_id', v_room.id, 'room_code', v_room.code, 'player_id', v_player_id,
    'room_player_id', v_room_player_id, 'nickname', v_nickname, 'secret', v_secret);
end $$;
