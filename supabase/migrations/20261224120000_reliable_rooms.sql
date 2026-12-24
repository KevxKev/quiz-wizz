-- Reliable rooms: at most 24 players, removing and returning players, closing a room, and one
-- complete, numbered picture of the game for the TV and the phones.
--
-- Part 1 of 2. It only adds to the database, so screens that are already open keep working.
-- Part 2 (20261224130000_private_rooms.sql) then closes the tables to the public.

-- ── New columns and tables ──────────────────────────────────────────────────

alter table public.rooms
  add column closed_at timestamptz,
  -- Goes up with every change in the room; a screen never shows a lower number after a higher one.
  add column revision bigint not null default 0,
  -- The same, without answers that phones may not see yet.
  add column public_revision bigint not null default 0;

alter table public.room_players
  -- Set when the host removes a player. The row and the answers stay, so the score comes back
  -- if the host lets the player return.
  add column removed_at timestamptz,
  -- Removed after the game had ended: still listed in that game's results.
  add column in_results boolean not null default false;

-- Somebody lost their phone session and asks the host to be let back in under their name.
create table public.return_requests (
  id uuid primary key default gen_random_uuid(),
  token uuid not null default gen_random_uuid(),  -- known only to the phone that asks
  room_id uuid not null references public.rooms(id) on delete cascade,
  room_player_id uuid not null references public.room_players(id) on delete cascade,
  number integer not null,                        -- shown on that phone and on the TV
  status text not null default 'pending' check (status in ('pending', 'approved', 'refused')),
  created_at timestamptz not null default now()
);
create index return_requests_room_idx on public.return_requests (room_id);

-- Wrong room codes, to slow down anyone who tries many. The address is stored as a hash.
create table public.wrong_codes (
  source text not null,
  at timestamptz not null default now()
);
create index wrong_codes_idx on public.wrong_codes (source, at);

alter table public.return_requests enable row level security;
alter table public.wrong_codes enable row level security;
revoke all on public.return_requests, public.wrong_codes from public, anon, authenticated;
grant all on public.return_requests, public.wrong_codes to service_role;

create index if not exists answers_room_idx on public.answers (room_id);

-- ── Numbering and announcing changes ────────────────────────────────────────

create or replace function public.touch_room()
returns trigger language plpgsql as $$
begin
  new.last_active_at := now();
  new.revision := old.revision + 1;
  if coalesce(current_setting('olympus.hidden_answer', true), '') <> 'yes' then
    new.public_revision := new.revision;
  end if;
  return new;
end $$;

-- Tells the screens that there is something new; they then read it themselves. The message holds
-- nothing but the number. If it cannot be sent the game goes on: every screen also asks regularly.
create function public.announce_room()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform realtime.send(jsonb_build_object('revision', new.revision), 'changed', 'host:' || new.id, true);
  if new.public_revision is distinct from old.public_revision then
    perform realtime.send(jsonb_build_object('revision', new.public_revision), 'changed', 'room:' || new.id, true);
  end if;
  return null;
exception when others then
  return null;
end $$;
create trigger rooms_announce after update on public.rooms for each row execute function public.announce_room();

create function public.room_part_changed()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_table_name = 'answers' then perform set_config('olympus.hidden_answer', 'yes', true); end if;
  update public.rooms set revision = revision where id in (select distinct room_id from changed);
  if tg_table_name = 'answers' then perform set_config('olympus.hidden_answer', '', true); end if;
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['room_players', 'rounds', 'answers', 'return_requests'] loop
    execute format('create trigger %1$s_changed_i after insert on public.%1$s referencing new table as changed for each statement execute function public.room_part_changed()', t);
    execute format('create trigger %1$s_changed_u after update on public.%1$s referencing new table as changed for each statement execute function public.room_part_changed()', t);
    execute format('create trigger %1$s_changed_d after delete on public.%1$s referencing old table as changed for each statement execute function public.room_part_changed()', t);
  end loop;
end $$;

-- Who may listen: phones that know their room's id, and the TV that hosts it. Nobody may send.
create policy olympus_room_listen on realtime.messages for select to anon, authenticated
  using (extension = 'broadcast' and realtime.topic() like 'room:%');
create policy olympus_host_listen on realtime.messages for select to authenticated
  using (extension = 'broadcast' and realtime.topic() ~ '^host:[0-9a-f-]{36}$'
         and public.hosts_room(substr(realtime.topic(), 6)::uuid));

-- ── At most 24 players ──────────────────────────────────────────────────────

create function public._players_in(p_room_id uuid)
returns integer language sql volatile security definer set search_path = public, pg_temp as $$
  select count(*)::integer from public.room_players
  where room_id = p_room_id and not is_host and removed_at is null;
$$;

-- Whichever way a player is added, the room is locked first, so two who join at the same
-- moment are counted one after the other.
create function public.keep_room_size()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.is_host or new.removed_at is not null then return new; end if;
  perform 1 from public.rooms where id = new.room_id for update;
  if public._players_in(new.room_id) >= 24 then raise exception 'room_full'; end if;
  return new;
end $$;
create trigger room_players_limit before insert on public.room_players for each row execute function public.keep_room_size();
create trigger room_players_limit_return before update on public.room_players for each row
  when (old.removed_at is not null and new.removed_at is null) execute function public.keep_room_size();

-- ── Players' own actions ────────────────────────────────────────────────────

create or replace function public._player_room(p_room_player_id uuid, p_secret uuid)
returns uuid language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_room_id uuid;
begin
  select rp.room_id into v_room_id
  from public.room_players rp
  join public.player_secrets ps on ps.room_player_id = rp.id
  join public.rooms r on r.id = rp.room_id
  where rp.id = p_room_player_id and ps.secret = p_secret and rp.removed_at is null and r.closed_at is null;
  if v_room_id is null then raise exception 'not_in_room'; end if;
  return v_room_id;
end $$;

-- The same, before a change: everything that changes a room locks the room first, always in this
-- order, so changes wait for each other instead of blocking each other. Checked again after the
-- wait: the host may just have removed this player.
create function public._player_acts(p_room_player_id uuid, p_secret uuid)
returns public.rooms language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_room public.rooms;
begin
  select * into v_room from public.rooms where id = public._player_room(p_room_player_id, p_secret) for update;
  perform public._player_room(p_room_player_id, p_secret);
  return v_room;
end $$;

create or replace function public.player_set_ready(p_room_player_id uuid, p_secret uuid, p_ready boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._player_acts(p_room_player_id, p_secret);
  update public.room_players set is_ready = coalesce(p_ready, false) where id = p_room_player_id;
end $$;

create or replace function public.player_set_total_rounds(p_room_player_id uuid, p_secret uuid, p_total_rounds integer)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_room public.rooms := public._player_acts(p_room_player_id, p_secret);
begin
  if p_total_rounds is null or p_total_rounds not in (5, 25, 50) then raise exception 'rounds_invalid'; end if;
  update public.rooms set total_rounds = p_total_rounds
  where id = v_room.id and status in ('lobby', 'finished');
end $$;

create or replace function public.player_vote_worthy(p_room_player_id uuid, p_secret uuid, p_worthy boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_room public.rooms := public._player_acts(p_room_player_id, p_secret);
begin
  if v_room.status <> 'revealed' then raise exception 'vote_closed'; end if;
  update public.room_players set worthy_vote = p_worthy where id = p_room_player_id;
end $$;

create or replace function public.submit_answer(p_room_player_id uuid, p_secret uuid, p_round_id uuid, p_answer text)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_now timestamptz := clock_timestamp();  -- the moment it arrived, before waiting for anyone else
  v_room public.rooms;
  v_player_id uuid;
  v_letter text := upper(btrim(coalesce(p_answer, '')));
  v_existing public.answers;
  v_ms bigint;
begin
  v_room := public._player_acts(p_room_player_id, p_secret);
  select player_id into v_player_id from public.room_players where id = p_room_player_id;

  if v_letter !~ '^[A-D]$' then
    raise exception 'answer_invalid';
  end if;

  select * into v_existing from public.answers where round_id = p_round_id and player_id = v_player_id;
  if found then
    return json_build_object('accepted', false, 'answer_text', v_existing.answer_text,
                             'answered_after_ms', v_existing.answered_after_ms);
  end if;

  if v_room.current_round_id is distinct from p_round_id
     or v_room.status not in ('clip_playing', 'answering')
     or (v_room.phase_ends_at is not null and v_now > v_room.phase_ends_at + interval '1 second') then
    raise exception 'round_closed';
  end if;

  v_ms := greatest(0, floor(extract(epoch from (v_now - coalesce(v_room.phase_started_at, v_now))) * 1000))::bigint;

  insert into public.answers (room_id, round_id, player_id, answer_text, answered_after_ms)
  values (v_room.id, p_round_id, v_player_id, v_letter, v_ms)
  on conflict (round_id, player_id) do nothing;

  return json_build_object('accepted', true, 'answer_text', v_letter, 'answered_after_ms', v_ms);
end $$;

-- ── Joining, and returning after a lost session ─────────────────────────────

-- Where a request comes from. Behind Supabase's network the first header cannot be forged; the
-- last entry of the second is the nearest proxy's own word.
create function public._source()
returns text language plpgsql stable set search_path = public, pg_temp as $$
declare
  h json := nullif(current_setting('request.headers', true), '')::json;
begin
  return md5(coalesce(h->>'cf-connecting-ip', btrim(split_part(h->>'x-forwarded-for', ',', -1)), 'unknown'));
end $$;

-- The open room with exactly this code, or nothing. Sixty wrong codes from one network within ten
-- minutes are more than any party makes; there are 33 million codes.
create function public._find_room(p_code text)
returns public.rooms language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_room public.rooms;
  v_source text := public._source();
begin
  if (select count(*) from public.wrong_codes where source = v_source and at > now() - interval '10 minutes') >= 60 then
    raise exception 'too_many_codes';
  end if;
  select * into v_room from public.rooms where code = upper(btrim(coalesce(p_code, ''))) and closed_at is null for update;
  if not found then
    insert into public.wrong_codes (source) values (v_source);
    delete from public.wrong_codes where at < now() - interval '1 hour';
  end if;
  return v_room;
end $$;

-- Answers with an "error" instead of failing where a wrong code has to be remembered.
create function public.enter_room(p_code text, p_nickname text)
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
  if public._players_in(v_room.id) >= 24 then return json_build_object('error', 'room_full'); end if;

  insert into public.players (nickname) values (v_nickname) returning id into v_player_id;
  insert into public.room_players (room_id, player_id, nickname, is_host)
    values (v_room.id, v_player_id, v_nickname, false) returning id into v_room_player_id;
  insert into public.player_secrets (room_player_id) values (v_room_player_id) returning secret into v_secret;

  return json_build_object('room_id', v_room.id, 'room_code', v_room.code, 'player_id', v_player_id,
    'room_player_id', v_room_player_id, 'nickname', v_nickname, 'secret', v_secret);
end $$;

-- "That's me": puts the request on the TV. Nothing changes for the player until the host agrees.
create function public.request_return(p_code text, p_nickname text)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_room public.rooms := public._find_room(p_code);
  v_player public.room_players;
  v_request public.return_requests;
begin
  if v_room.id is null then return json_build_object('error', 'room_not_found'); end if;
  select * into v_player from public.room_players
    where room_id = v_room.id and not is_host and lower(nickname) = lower(btrim(regexp_replace(coalesce(p_nickname, ''), '\s+', ' ', 'g')));
  if not found then return json_build_object('error', 'nickname_unknown'); end if;

  delete from public.return_requests where room_id = v_room.id and status = 'pending' and created_at < now() - interval '10 minutes';
  if (select count(*) from public.return_requests where room_player_id = v_player.id and status = 'pending') >= 3
     or (select count(*) from public.return_requests where room_id = v_room.id and status = 'pending') >= 24 then
    return json_build_object('error', 'too_many_requests');
  end if;

  insert into public.return_requests (room_id, room_player_id, number)
    select v_room.id, v_player.id, n from generate_series(10, 99) n
    where not exists (select 1 from public.return_requests q where q.room_id = v_room.id and q.status = 'pending' and q.number = n)
    order by random() limit 1
    returning * into v_request;
  return json_build_object('request_id', v_request.id, 'token', v_request.token, 'number', v_request.number, 'nickname', v_player.nickname);
end $$;

-- What became of it. Only the phone that asked knows the token, so only it gets the new session.
create function public.return_status(p_request_id uuid, p_token uuid)
returns json language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  q public.return_requests;
  v_session json;
begin
  select * into q from public.return_requests where id = p_request_id and token = p_token;
  if not found or (q.status = 'pending' and q.created_at < now() - interval '10 minutes')
     or exists (select 1 from public.rooms where id = q.room_id and closed_at is not null) then
    return json_build_object('status', 'expired');
  end if;
  if q.status <> 'approved' then return json_build_object('status', q.status); end if;
  select json_build_object('room_id', r.id, 'room_code', r.code, 'player_id', rp.player_id,
      'room_player_id', rp.id, 'nickname', rp.nickname, 'secret', s.secret) into v_session
    from public.room_players rp
    join public.rooms r on r.id = rp.room_id
    join public.player_secrets s on s.room_player_id = rp.id
    where rp.id = q.room_player_id and rp.removed_at is null;
  if v_session is null then return json_build_object('status', 'expired'); end if;
  return json_build_object('status', 'approved', 'session', v_session);
end $$;

-- "Never mind", or a closed page.
create function public.cancel_return(p_request_id uuid, p_token uuid)
returns void language sql security definer set search_path = public, pg_temp as $$
  delete from public.return_requests where id = p_request_id and token = p_token and status = 'pending';
$$;

-- ── The host ────────────────────────────────────────────────────────────────

-- Locks the room and returns it, if the caller hosts it.
create function public._host_acts(p_room_id uuid)
returns public.rooms language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_room public.rooms;
begin
  if auth.uid() is null or not public.hosts_room(p_room_id) then raise exception 'not_allowed'; end if;
  select * into v_room from public.rooms where id = p_room_id and closed_at is null for update;
  if not found then raise exception 'room_not_found'; end if;
  return v_room;
end $$;

create function public.remove_player(p_room_id uuid, p_room_player_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_room public.rooms := public._host_acts(p_room_id);
begin
  update public.room_players
    set removed_at = now(), in_results = (v_room.status = 'finished'), is_ready = false, worthy_vote = null
    where id = p_room_player_id and room_id = p_room_id and not is_host and removed_at is null;
  if not found then return; end if;
  delete from public.player_secrets where room_player_id = p_room_player_id;
  update public.return_requests set status = 'refused' where room_player_id = p_room_player_id;
end $$;

-- Letting somebody back in gives them a new session and ends the old one. It is the same player
-- as before: score, answers and votes stay.
create function public.answer_return(p_room_id uuid, p_request_id uuid, p_allow boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_room public.rooms := public._host_acts(p_room_id);
  q public.return_requests;
begin
  select * into q from public.return_requests where id = p_request_id and room_id = p_room_id and status = 'pending';
  if not found then return; end if;
  if not coalesce(p_allow, false) then
    update public.return_requests set status = 'refused' where id = q.id;
    return;
  end if;
  update public.room_players set removed_at = null, in_results = false where id = q.room_player_id and removed_at is not null;
  insert into public.player_secrets (room_player_id) values (q.room_player_id)
    on conflict (room_player_id) do update set secret = gen_random_uuid();
  update public.return_requests set status = case when id = q.id then 'approved' else 'refused' end
    where room_player_id = q.room_player_id;
end $$;

-- A new room; the one it replaces closes at the same moment.
create function public.open_room(p_code text, p_replaces uuid default null)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_room public.rooms;
begin
  if p_replaces is not null and exists (select 1 from public.rooms where id = p_replaces and closed_at is null) then
    perform public._host_acts(p_replaces);
  end if;
  v_room := public.create_room(p_code);
  update public.rooms set closed_at = now() where id = p_replaces and closed_at is null;
  return json_build_object('id', v_room.id, 'code', v_room.code);
end $$;

create function public.host_set_rounds(p_room_id uuid, p_total_rounds integer)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._host_acts(p_room_id);
  if p_total_rounds is null or p_total_rounds not in (5, 25, 50) then raise exception 'rounds_invalid'; end if;
  update public.rooms set total_rounds = p_total_rounds where id = p_room_id and status in ('lobby', 'finished');
end $$;

create function public.host_to_lobby(p_room_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._host_acts(p_room_id);
  update public.room_players set is_ready = false, worthy_vote = null, in_results = false where room_id = p_room_id and not is_host;
  update public.rooms set status = 'lobby', current_round_id = null, current_round_number = 0,
      phase_started_at = null, phase_ends_at = null, winner_name = null
    where id = p_room_id;
end $$;

-- The ceremony is timed from phase_started_at; a minute earlier, everything has been shown.
create function public.host_skip_ceremony(p_room_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._host_acts(p_room_id);
  update public.rooms set phase_started_at = now() - interval '60 seconds'
    where id = p_room_id and status = 'finished' and phase_started_at > now() - interval '60 seconds';
end $$;

-- ── The whole game in one reading ───────────────────────────────────────────
-- One value instead of many rows: it can neither be cut off at 1,000 rows nor mix two moments.

create function public._room_picture(r public.rooms, p_host boolean, p_player_id uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'room', jsonb_build_object('id', r.id, 'code', r.code, 'status', r.status, 'current_round_id', r.current_round_id,
      'current_round_number', r.current_round_number, 'total_rounds', r.total_rounds, 'phase_started_at', r.phase_started_at,
      'phase_ends_at', r.phase_ends_at, 'last_active_at', r.last_active_at),
    'players', coalesce((
      select jsonb_agg(jsonb_build_object('id', rp.id, 'player_id', rp.player_id, 'nickname', rp.nickname, 'is_ready', rp.is_ready,
        'worthy_vote', case when p_host or rp.player_id = p_player_id then rp.worthy_vote end,
        'removed', rp.removed_at is not null) order by rp.joined_at, rp.id)
      from public.room_players rp
      where rp.room_id = r.id and not rp.is_host and (rp.removed_at is null or (rp.in_results and r.status = 'finished'))), '[]'),
    'rounds', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'round_number', d.round_number, 'state', d.state, 'correct_answer', d.correct_answer,
          'clip_start_seconds', d.clip_start_seconds, 'clip_end_seconds', d.clip_end_seconds)
        || case when d.id is distinct from r.current_round_id then '{}'::jsonb
           -- Phones learn the question when it is asked, not during the pause before.
           when r.status = 'playing' and not p_host then jsonb_build_object('playback_mode', d.playback_mode)
           else jsonb_build_object('playback_mode', d.playback_mode, 'prompt_text', d.prompt_text, 'answer_options', d.answer_options,
             'entry_title', d.entry_title, 'entry_artist', d.entry_artist)
             || case when p_host then jsonb_build_object('youtube_video_id', coalesce(d.youtube_video_id,
                  (select s.youtube_video_id from public.round_secrets s where s.round_id = d.id))) else '{}'::jsonb end
           end order by d.round_number)
      from public.rounds d where d.room_id = r.id), '[]'),
    -- [round number, player, letter, milliseconds]. Phones: revealed rounds, and their own answer.
    'answers', coalesce((
      select jsonb_agg(jsonb_build_array(d.round_number, a.player_id, a.answer_text, a.answered_after_ms))
      from public.answers a join public.rounds d on d.id = a.round_id
      where a.room_id = r.id and (p_host or a.player_id = p_player_id or d.state in ('revealed', 'leaderboard', 'closed'))), '[]'));
$$;

create function public.host_state(p_room_id uuid, p_known bigint default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  r public.rooms;
begin
  select * into r from public.rooms where id = p_room_id;
  if not found or r.closed_at is not null or auth.uid() is null or not public.hosts_room(p_room_id) then
    return jsonb_build_object('gone', 'room_closed');
  end if;
  if p_known = r.revision then return jsonb_build_object('revision', r.revision); end if;
  return public._room_picture(r, true, null) || jsonb_build_object('revision', r.revision, 'requests', coalesce((
    select jsonb_agg(jsonb_build_object('id', q.id, 'nickname', rp.nickname, 'number', q.number, 'room_player_id', rp.id,
        'removed', rp.removed_at is not null) order by q.created_at)
    from public.return_requests q join public.room_players rp on rp.id = q.room_player_id
    where q.room_id = r.id and q.status = 'pending' and q.created_at > now() - interval '10 minutes'), '[]'));
end $$;

create function public.player_state(p_room_player_id uuid, p_secret uuid, p_known bigint default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  r public.rooms;
  p public.room_players;
begin
  select * into p from public.room_players where id = p_room_player_id;
  if not found then return jsonb_build_object('gone', 'room_closed'); end if;
  select * into r from public.rooms where id = p.room_id;
  if r.closed_at is not null or r.last_active_at < now() - interval '24 hours' then return jsonb_build_object('gone', 'room_closed'); end if;
  if p.removed_at is not null then return jsonb_build_object('gone', 'removed'); end if;
  if not exists (select 1 from public.player_secrets s where s.room_player_id = p.id and s.secret = p_secret) then
    return jsonb_build_object('gone', 'replaced');
  end if;
  if p_known = r.public_revision then return jsonb_build_object('revision', r.public_revision); end if;
  return public._room_picture(r, false, p.player_id) || jsonb_build_object('revision', r.public_revision,
    -- Somebody else says they are this player; whoever really is should know.
    'claimed', exists (select 1 from public.return_requests q where q.room_player_id = p.id and q.status = 'pending' and q.created_at > now() - interval '10 minutes'));
end $$;

-- ── The game's own steps: same rules, without removed players and closed rooms ──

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
  if not found or v_room.closed_at is not null then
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
    from public.room_players where room_id = p_room_id and not is_host and removed_at is null;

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
  if not found or v_room.closed_at is not null then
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
  update public.room_players set worthy_vote = null, is_ready = false, in_results = false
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

-- ── Permissions ─────────────────────────────────────────────────────────────

revoke all on function public.touch_room(), public.announce_room(), public.room_part_changed(), public.keep_room_size(),
  public._players_in(uuid), public._player_room(uuid, uuid), public._player_acts(uuid, uuid), public._source(), public._find_room(text),
  public._host_acts(uuid), public._room_picture(public.rooms, boolean, uuid) from public, anon, authenticated;
revoke all on function public.remove_player(uuid, uuid), public.answer_return(uuid, uuid, boolean), public.open_room(text, uuid),
  public.host_set_rounds(uuid, integer), public.host_to_lobby(uuid), public.host_skip_ceremony(uuid),
  public.host_state(uuid, bigint) from public, anon;
grant execute on function public.remove_player(uuid, uuid), public.answer_return(uuid, uuid, boolean), public.open_room(text, uuid),
  public.host_set_rounds(uuid, integer), public.host_to_lobby(uuid), public.host_skip_ceremony(uuid),
  public.host_state(uuid, bigint) to authenticated, service_role;
grant execute on function public.enter_room(text, text), public.request_return(text, text), public.return_status(uuid, uuid),
  public.cancel_return(uuid, uuid), public.player_state(uuid, uuid, bigint) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
