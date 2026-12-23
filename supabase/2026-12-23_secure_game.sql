-- Olympus Night — security + "database is the referee" update (2026-12-23)
--
-- Run once in Supabase → SQL Editor (safe to run again).
--
-- What it does:
--   * Only admin accounts (listed in public.app_admins) can manage songs and run the TV screen.
--   * Phones (anonymous) can only read game state and act through the player functions below,
--     each checked against the secret their phone received when joining.
--   * The correct answer, title, artist and video of a round stay hidden until it is revealed.
--   * Times are stamped by the database clock; answers are accepted only while a round is open
--     and can't be changed once given.
--   * Game data from rooms idle for more than 24 hours is no longer readable by phones.
--
-- Keep the timing numbers below in sync with lib/room.ts
-- (intro 1 s, reveal 15 s, worthy 360 s, forced worthy after 7 rounds without one).

-- ── 1. New columns ──────────────────────────────────────────────────────────

alter table public.rooms add column if not exists rounds_since_worthy integer not null default 0;
alter table public.rooms add column if not exists previous_entry_ids uuid[] not null default '{}';

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'rooms' and column_name = 'last_active_at'
  ) then
    alter table public.rooms add column last_active_at timestamptz not null default now();
    -- Existing rooms count as last active when they were last used, not "now".
    update public.rooms set last_active_at = coalesce(phase_started_at, created_at);
  end if;
end $$;

create or replace function public.touch_room() returns trigger
language plpgsql as $$
begin
  new.last_active_at := now();
  return new;
end $$;

drop trigger if exists rooms_touch on public.rooms;
create trigger rooms_touch before update on public.rooms
  for each row execute function public.touch_room();

-- ── 2. Private tables (no access for phones) ────────────────────────────────

create table if not exists public.app_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.player_secrets (
  room_player_id uuid primary key references public.room_players(id) on delete cascade,
  secret uuid not null default gen_random_uuid()
);

create table if not exists public.round_secrets (
  round_id uuid primary key references public.rounds(id) on delete cascade,
  correct_answer text,
  youtube_video_id text,
  entry_title text,
  entry_artist text
);

alter table public.app_admins enable row level security;
alter table public.player_secrets enable row level security;
alter table public.round_secrets enable row level security;

revoke all on public.app_admins from anon, authenticated;
revoke all on public.player_secrets from anon, authenticated;
revoke all on public.round_secrets from anon;

-- ── 3. Admin check + server clock ───────────────────────────────────────────

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.app_admins where user_id = auth.uid());
$$;

-- Milliseconds since 1970 by the database clock (used to sync TV and phone countdowns).
create or replace function public.server_now() returns double precision
language sql volatile as $$
  select extract(epoch from clock_timestamp()) * 1000;
$$;

-- ── 4. Reveal: copy the hidden answer into the round when it is revealed ────

create or replace function public.reveal_round_secrets() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  s public.round_secrets;
begin
  if new.state in ('revealed', 'leaderboard', 'closed') and new.state is distinct from old.state then
    select * into s from public.round_secrets where round_id = new.id;
    if found then
      new.correct_answer   := coalesce(new.correct_answer, s.correct_answer);
      new.youtube_video_id := coalesce(new.youtube_video_id, s.youtube_video_id);
      new.entry_title      := coalesce(new.entry_title, s.entry_title);
      new.entry_artist     := coalesce(new.entry_artist, s.entry_artist);
    end if;
  end if;
  return new;
end $$;

drop trigger if exists rounds_reveal_secrets on public.rounds;
create trigger rounds_reveal_secrets before update on public.rounds
  for each row execute function public.reveal_round_secrets();

-- ── 5. Access rules ─────────────────────────────────────────────────────────

-- Remove every existing rule on the game tables (the old ones allowed anyone to do anything).
do $$
declare
  p record;
begin
  for p in
    select policyname, tablename from pg_policies
    where schemaname = 'public'
      and tablename in ('rooms', 'players', 'room_players', 'quiz_entries', 'rounds', 'answers', 'round_secrets')
  loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;

-- Phones never write tables directly, and never read songs or the player list table.
revoke insert, update, delete, truncate on
  public.rooms, public.players, public.room_players, public.quiz_entries, public.rounds, public.answers
  from anon;
revoke select on public.quiz_entries, public.players from anon;

-- Admin (Kevin): full access everywhere.
create policy quiz_entries_admin on public.quiz_entries for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy rooms_admin on public.rooms for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy players_admin on public.players for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy room_players_admin on public.room_players for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy rounds_admin on public.rounds for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy answers_admin on public.answers for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy round_secrets_admin on public.round_secrets for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Everyone: read the state of rooms used in the last 24 hours.
create policy rooms_public_read on public.rooms for select to anon, authenticated
  using (last_active_at > now() - interval '24 hours');

create policy room_players_public_read on public.room_players for select to anon, authenticated
  using (exists (
    select 1 from public.rooms r
    where r.id = room_players.room_id and r.last_active_at > now() - interval '24 hours'
  ));

create policy rounds_public_read on public.rounds for select to anon, authenticated
  using (exists (
    select 1 from public.rooms r
    where r.id = rounds.room_id and r.last_active_at > now() - interval '24 hours'
  ));

-- Answers become visible only once their round is revealed.
create policy answers_public_read on public.answers for select to anon, authenticated
  using (exists (
    select 1 from public.rounds rd
    join public.rooms r on r.id = rd.room_id
    where rd.id = answers.round_id
      and rd.state in ('revealed', 'leaderboard', 'closed')
      and r.last_active_at > now() - interval '24 hours'
  ));

-- ── 6. Internal helpers (not callable from the app) ─────────────────────────

-- Returns the room of a player after checking the phone's secret.
create or replace function public._player_room(p_room_player_id uuid, p_secret uuid)
returns uuid language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_room_id uuid;
begin
  select rp.room_id into v_room_id
  from public.room_players rp
  join public.player_secrets ps on ps.room_player_id = rp.id
  where rp.id = p_room_player_id and ps.secret = p_secret;

  if v_room_id is null then
    raise exception 'not_in_room';
  end if;
  return v_room_id;
end $$;

-- Picks a random active song (no repeats within a game, avoiding last game's songs
-- when possible) and creates the round. The answer, title, artist and video go to
-- round_secrets until the reveal.
create or replace function public._create_round(p_room_id uuid, p_round_number integer, p_avoid uuid[])
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  e public.quiz_entries;
  v_correct text;
  v_index bigint;
  v_round_id uuid;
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

-- Ends the game after the last round, otherwise starts the next round.
create or replace function public._finish_or_next(p_room_id uuid, p_winner_name text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_room public.rooms;
  v_round_id uuid;
begin
  select * into v_room from public.rooms where id = p_room_id;

  if v_room.current_round_number >= coalesce(v_room.total_rounds, 5) then
    -- Same transaction: players see "finished" and the reset play-again votes together.
    update public.room_players set is_ready = false where room_id = p_room_id and not is_host;
    update public.rooms
      set status = 'finished', winner_name = p_winner_name,
          phase_started_at = now(), phase_ends_at = null
      where id = p_room_id;
  else
    v_round_id := public._create_round(p_room_id, v_room.current_round_number + 1, v_room.previous_entry_ids);
    update public.room_players set worthy_vote = null where room_id = p_room_id and not is_host;
    update public.rooms
      set current_round_id = v_round_id,
          current_round_number = v_room.current_round_number + 1,
          status = 'playing',
          phase_started_at = now(),
          phase_ends_at = now() + interval '1 second'
      where id = p_room_id;
  end if;
end $$;

-- ── 7. Functions the app calls ──────────────────────────────────────────────

-- Phone: join a room. Returns the session the phone keeps (including its secret).
create or replace function public.join_room(p_code text, p_nickname text)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_room public.rooms;
  v_nickname text := btrim(coalesce(p_nickname, ''));
  v_player_id uuid;
  v_room_player_id uuid;
  v_secret uuid;
begin
  if char_length(v_nickname) < 2 or char_length(v_nickname) > 16 then
    raise exception 'nickname_invalid';
  end if;

  select * into v_room from public.rooms where code = upper(btrim(coalesce(p_code, '')));
  if not found then
    raise exception 'room_not_found';
  end if;

  if exists (
    select 1 from public.room_players
    where room_id = v_room.id and lower(nickname) = lower(v_nickname)
  ) then
    raise exception 'nickname_taken';
  end if;

  insert into public.players (nickname) values (v_nickname) returning id into v_player_id;

  begin
    insert into public.room_players (room_id, player_id, nickname, is_host)
    values (v_room.id, v_player_id, v_nickname, false)
    returning id into v_room_player_id;
  exception when unique_violation then
    raise exception 'nickname_taken';
  end;

  insert into public.player_secrets (room_player_id) values (v_room_player_id)
  returning secret into v_secret;

  -- Joining counts as activity, so an idle room becomes readable again.
  update public.rooms set last_active_at = now() where id = v_room.id;

  return json_build_object(
    'room_id', v_room.id,
    'room_code', v_room.code,
    'player_id', v_player_id,
    'room_player_id', v_room_player_id,
    'nickname', v_nickname,
    'secret', v_secret
  );
end $$;

-- Phone: "I'm ready" / "Play again" vote.
create or replace function public.player_set_ready(p_room_player_id uuid, p_secret uuid, p_ready boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._player_room(p_room_player_id, p_secret);
  update public.room_players set is_ready = coalesce(p_ready, false) where id = p_room_player_id;
end $$;

-- Phone: worthy vote (only while the answer is on screen).
create or replace function public.player_vote_worthy(p_room_player_id uuid, p_secret uuid, p_worthy boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_room_id uuid;
begin
  v_room_id := public._player_room(p_room_player_id, p_secret);
  if not exists (select 1 from public.rooms where id = v_room_id and status = 'revealed') then
    raise exception 'vote_closed';
  end if;
  update public.room_players set worthy_vote = p_worthy where id = p_room_player_id;
end $$;

-- Phone: choose 5 / 25 / 50 rounds in the lobby.
create or replace function public.player_set_total_rounds(p_room_player_id uuid, p_secret uuid, p_total_rounds integer)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_room_id uuid;
begin
  v_room_id := public._player_room(p_room_player_id, p_secret);
  if p_total_rounds not in (5, 25, 50) then
    raise exception 'rounds_invalid';
  end if;
  update public.rooms set total_rounds = p_total_rounds
  where id = v_room_id and status in ('lobby', 'finished');
end $$;

-- Phone: submit an answer. Time is measured by the database; late or changed answers are refused.
create or replace function public.submit_answer(p_room_player_id uuid, p_secret uuid, p_round_id uuid, p_answer text)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_room_id uuid;
  v_room public.rooms;
  v_player_id uuid;
  v_letter text := upper(btrim(coalesce(p_answer, '')));
  v_existing public.answers;
  v_ms bigint;
begin
  v_room_id := public._player_room(p_room_player_id, p_secret);
  select player_id into v_player_id from public.room_players where id = p_room_player_id;

  if v_letter !~ '^[A-D]$' then
    raise exception 'answer_invalid';
  end if;

  select * into v_existing from public.answers where round_id = p_round_id and player_id = v_player_id;
  if found then
    return json_build_object('accepted', false, 'answer_text', v_existing.answer_text,
                             'answered_after_ms', v_existing.answered_after_ms);
  end if;

  select * into v_room from public.rooms where id = v_room_id;
  if v_room.current_round_id is distinct from p_round_id
     or v_room.status not in ('clip_playing', 'answering')
     or (v_room.phase_ends_at is not null and clock_timestamp() > v_room.phase_ends_at + interval '1 second') then
    raise exception 'round_closed';
  end if;

  v_ms := greatest(0, floor(extract(epoch from (clock_timestamp() - coalesce(v_room.phase_started_at, clock_timestamp()))) * 1000))::bigint;

  insert into public.answers (room_id, round_id, player_id, answer_text, answered_after_ms)
  values (v_room_id, p_round_id, v_player_id, v_letter, v_ms)
  on conflict (round_id, player_id) do nothing;

  return json_build_object('accepted', true, 'answer_text', v_letter, 'answered_after_ms', v_ms);
end $$;

-- Phone: which answer did I give this round? (after a reload, before the reveal)
create or replace function public.get_my_answer(p_room_player_id uuid, p_secret uuid, p_round_id uuid)
returns text language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_answer text;
begin
  perform public._player_room(p_room_player_id, p_secret);
  select a.answer_text into v_answer
  from public.answers a
  join public.room_players rp on rp.player_id = a.player_id
  where rp.id = p_room_player_id and a.round_id = p_round_id;
  return v_answer;
end $$;

-- TV (admin) or a phone in the lobby: start a game. Also used for "Play again".
-- Clears the previous game's rounds, so starting after "Main menu" works.
create or replace function public.start_game(
  p_room_id uuid,
  p_total_rounds integer default null,
  p_room_player_id uuid default null,
  p_secret uuid default null
) returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_room public.rooms;
  v_is_admin boolean := public.is_admin();
  v_total integer;
  v_previous uuid[];
  v_round_id uuid;
begin
  if not v_is_admin then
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
  if not (v_room.status = 'lobby' or (v_is_admin and v_room.status = 'finished')) then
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
end $$;

-- TV (admin): move the game to its next phase. Does nothing if the game has already
-- moved on (protects against double clicks, two timers or two TV tabs).
create or replace function public.advance_room(
  p_room_id uuid,
  p_from_status text,
  p_round_id uuid,
  p_winner_name text default null
) returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_room public.rooms;
  v_round public.rounds;
  v_start integer;
  v_end integer;
  v_clip_seconds integer;
  v_players integer;
  v_worthy_yes integer;
begin
  if not public.is_admin() then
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
end $$;

-- ── 8. Who may call what ────────────────────────────────────────────────────

revoke execute on function public._player_room(uuid, uuid) from public, anon, authenticated;
revoke execute on function public._create_round(uuid, integer, uuid[]) from public, anon, authenticated;
revoke execute on function public._finish_or_next(uuid, text) from public, anon, authenticated;

grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.server_now() to anon, authenticated;
grant execute on function public.join_room(text, text) to anon, authenticated;
grant execute on function public.player_set_ready(uuid, uuid, boolean) to anon, authenticated;
grant execute on function public.player_vote_worthy(uuid, uuid, boolean) to anon, authenticated;
grant execute on function public.player_set_total_rounds(uuid, uuid, integer) to anon, authenticated;
grant execute on function public.submit_answer(uuid, uuid, uuid, text) to anon, authenticated;
grant execute on function public.get_my_answer(uuid, uuid, uuid) to anon, authenticated;
grant execute on function public.start_game(uuid, integer, uuid, uuid) to anon, authenticated;
grant execute on function public.advance_room(uuid, text, uuid, text) to authenticated;
revoke execute on function public.advance_room(uuid, text, uuid, text) from public, anon;

-- Ask the Data API to pick up the new functions right away.
notify pgrst, 'reload schema';
