-- Olympus Night: baseline database structure.
--
-- Copied from the structure of the live database on 2026-12-23 (structure only, no data),
-- including everything in supabase/2026-12-23_secure_game.sql.
-- For NEW, empty databases only: it stops with an error if the tables already exist,
-- so it cannot change the live database.

create extension if not exists pgcrypto with schema extensions;
create extension if not exists "uuid-ossp" with schema extensions;

-- ── Tables ──────────────────────────────────────────────────────────────────

create table public.quiz_entries (
  id uuid not null default gen_random_uuid(),
  title text,
  artist text,
  category text,
  youtube_video_id text not null,
  clip_start_seconds integer not null default 0,
  clip_end_seconds integer not null default 15,
  playback_mode text not null default 'audio-video'::text,
  prompt_text text not null,
  answer_options jsonb not null default '[]'::jsonb,
  correct_answer text not null,
  is_active boolean not null default true,
  created_at timestamp with time zone not null default now(),
  creator text
);

create table public.rooms (
  id uuid not null default gen_random_uuid(),
  code text not null,
  status text not null default 'lobby'::text,
  current_round_id uuid,
  current_round_number integer not null default 0,
  created_at timestamp with time zone not null default now(),
  total_rounds integer not null default 5,
  phase_started_at timestamp with time zone,
  phase_ends_at timestamp with time zone,
  winner_name text,
  rounds_since_worthy integer not null default 0,
  previous_entry_ids uuid[] not null default '{}'::uuid[],
  last_active_at timestamp with time zone not null default now()
);

create table public.players (
  id uuid not null default gen_random_uuid(),
  nickname text not null,
  created_at timestamp with time zone not null default now()
);

create table public.room_players (
  id uuid not null default gen_random_uuid(),
  room_id uuid not null,
  player_id uuid not null,
  nickname text not null,
  is_host boolean not null default false,
  joined_at timestamp with time zone not null default now(),
  is_ready boolean not null default false,
  worthy_vote boolean
);

create table public.rounds (
  id uuid not null default gen_random_uuid(),
  room_id uuid not null,
  round_number integer not null,
  prompt_text text not null,
  answer_options jsonb not null default '[]'::jsonb,
  correct_answer text,
  state text not null default 'active'::text,
  created_at timestamp with time zone not null default now(),
  quiz_entry_id uuid,
  youtube_video_id text,
  clip_start_seconds integer not null default 0,
  clip_end_seconds integer not null default 15,
  playback_mode text not null default 'audio-video'::text,
  entry_title text,
  entry_artist text,
  entry_category text
);

create table public.answers (
  id uuid not null default gen_random_uuid(),
  room_id uuid not null,
  round_id uuid not null,
  player_id uuid not null,
  answer_text text not null,
  created_at timestamp with time zone not null default now(),
  answered_after_ms bigint
);

create table public.app_admins (
  user_id uuid not null,
  created_at timestamp with time zone not null default now()
);

create table public.player_secrets (
  room_player_id uuid not null,
  secret uuid not null default gen_random_uuid()
);

create table public.round_secrets (
  round_id uuid not null,
  correct_answer text,
  youtube_video_id text,
  entry_title text,
  entry_artist text
);

-- ── Keys, relationships and checks ──────────────────────────────────────────

alter table public.answers add constraint answers_pkey PRIMARY KEY (id);
alter table public.app_admins add constraint app_admins_pkey PRIMARY KEY (user_id);
alter table public.player_secrets add constraint player_secrets_pkey PRIMARY KEY (room_player_id);
alter table public.players add constraint players_pkey PRIMARY KEY (id);
alter table public.quiz_entries add constraint quiz_entries_pkey PRIMARY KEY (id);
alter table public.room_players add constraint room_players_pkey PRIMARY KEY (id);
alter table public.rooms add constraint rooms_pkey PRIMARY KEY (id);
alter table public.round_secrets add constraint round_secrets_pkey PRIMARY KEY (round_id);
alter table public.rounds add constraint rounds_pkey PRIMARY KEY (id);
alter table public.answers add constraint answers_round_id_player_id_key UNIQUE (round_id, player_id);
alter table public.room_players add constraint room_players_room_id_player_id_key UNIQUE (room_id, player_id);
alter table public.rooms add constraint rooms_code_key UNIQUE (code);
alter table public.rounds add constraint rounds_room_id_round_number_key UNIQUE (room_id, round_number);
alter table public.quiz_entries add constraint quiz_entries_playback_mode_check CHECK ((playback_mode = ANY (ARRAY['audio-only'::text, 'video-only'::text, 'audio-video'::text])));
alter table public.rooms add constraint rooms_status_check CHECK ((status = ANY (ARRAY['lobby'::text, 'playing'::text, 'clip_playing'::text, 'answering'::text, 'revealed'::text, 'leaderboard'::text, 'worthy_playing'::text, 'finished'::text])));
alter table public.rounds add constraint rounds_state_check CHECK ((state = ANY (ARRAY['queued'::text, 'active'::text, 'clip_playing'::text, 'answering'::text, 'revealed'::text, 'leaderboard'::text, 'closed'::text])));
alter table public.answers add constraint answers_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;
alter table public.answers add constraint answers_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.rooms(id) ON DELETE CASCADE;
alter table public.answers add constraint answers_round_id_fkey FOREIGN KEY (round_id) REFERENCES public.rounds(id) ON DELETE CASCADE;
alter table public.app_admins add constraint app_admins_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.player_secrets add constraint player_secrets_room_player_id_fkey FOREIGN KEY (room_player_id) REFERENCES public.room_players(id) ON DELETE CASCADE;
alter table public.room_players add constraint room_players_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.players(id) ON DELETE CASCADE;
alter table public.room_players add constraint room_players_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.rooms(id) ON DELETE CASCADE;
alter table public.round_secrets add constraint round_secrets_round_id_fkey FOREIGN KEY (round_id) REFERENCES public.rounds(id) ON DELETE CASCADE;
alter table public.rounds add constraint rounds_quiz_entry_id_fkey FOREIGN KEY (quiz_entry_id) REFERENCES public.quiz_entries(id) ON DELETE SET NULL;
alter table public.rounds add constraint rounds_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.rooms(id) ON DELETE CASCADE;

CREATE INDEX quiz_entries_active_created_at_idx ON public.quiz_entries USING btree (is_active, created_at);
CREATE UNIQUE INDEX room_players_room_nickname_unique ON public.room_players USING btree (room_id, lower(nickname));

-- ── Functions ───────────────────────────────────────────────────────────────

set check_function_bodies = off;

CREATE OR REPLACE FUNCTION public._create_round(p_room_id uuid, p_round_number integer, p_avoid uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION public._finish_or_next(p_room_id uuid, p_winner_name text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION public._player_room(p_room_player_id uuid, p_secret uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
end $function$;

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
end $function$;

CREATE OR REPLACE FUNCTION public.get_my_answer(p_room_player_id uuid, p_secret uuid, p_round_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_answer text;
begin
  perform public._player_room(p_room_player_id, p_secret);
  select a.answer_text into v_answer
  from public.answers a
  join public.room_players rp on rp.player_id = a.player_id
  where rp.id = p_room_player_id and a.round_id = p_round_id;
  return v_answer;
end $function$;

CREATE OR REPLACE FUNCTION public.is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select exists (select 1 from public.app_admins where user_id = auth.uid());
$function$;

CREATE OR REPLACE FUNCTION public.join_room(p_code text, p_nickname text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION public.player_set_ready(p_room_player_id uuid, p_secret uuid, p_ready boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  perform public._player_room(p_room_player_id, p_secret);
  update public.room_players set is_ready = coalesce(p_ready, false) where id = p_room_player_id;
end $function$;

CREATE OR REPLACE FUNCTION public.player_set_total_rounds(p_room_player_id uuid, p_secret uuid, p_total_rounds integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_room_id uuid;
begin
  v_room_id := public._player_room(p_room_player_id, p_secret);
  if p_total_rounds not in (5, 25, 50) then
    raise exception 'rounds_invalid';
  end if;
  update public.rooms set total_rounds = p_total_rounds
  where id = v_room_id and status in ('lobby', 'finished');
end $function$;

CREATE OR REPLACE FUNCTION public.player_vote_worthy(p_room_player_id uuid, p_secret uuid, p_worthy boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_room_id uuid;
begin
  v_room_id := public._player_room(p_room_player_id, p_secret);
  if not exists (select 1 from public.rooms where id = v_room_id and status = 'revealed') then
    raise exception 'vote_closed';
  end if;
  update public.room_players set worthy_vote = p_worthy where id = p_room_player_id;
end $function$;

CREATE OR REPLACE FUNCTION public.reveal_round_secrets()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION public.server_now()
 RETURNS double precision
 LANGUAGE sql
AS $function$
  select extract(epoch from clock_timestamp()) * 1000;
$function$;

CREATE OR REPLACE FUNCTION public.start_game(p_room_id uuid, p_total_rounds integer DEFAULT NULL::integer, p_room_player_id uuid DEFAULT NULL::uuid, p_secret uuid DEFAULT NULL::uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION public.submit_answer(p_room_player_id uuid, p_secret uuid, p_round_id uuid, p_answer text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION public.touch_room()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  new.last_active_at := now();
  return new;
end $function$;

-- ── Triggers ────────────────────────────────────────────────────────────────

CREATE TRIGGER rooms_touch BEFORE UPDATE ON public.rooms FOR EACH ROW EXECUTE FUNCTION public.touch_room();
CREATE TRIGGER rounds_reveal_secrets BEFORE UPDATE ON public.rounds FOR EACH ROW EXECUTE FUNCTION public.reveal_round_secrets();

-- ── Row-level security ──────────────────────────────────────────────────────

alter table public.quiz_entries enable row level security;
alter table public.rooms enable row level security;
alter table public.players enable row level security;
alter table public.room_players enable row level security;
alter table public.rounds enable row level security;
alter table public.answers enable row level security;
alter table public.app_admins enable row level security;
alter table public.player_secrets enable row level security;
alter table public.round_secrets enable row level security;

create policy answers_public_read on public.answers for select to anon, authenticated
  using ((EXISTS ( SELECT 1
   FROM (rounds rd
     JOIN rooms r ON ((r.id = rd.room_id)))
  WHERE ((rd.id = answers.round_id) AND (rd.state = ANY (ARRAY['revealed'::text, 'leaderboard'::text, 'closed'::text])) AND (r.last_active_at > (now() - '24:00:00'::interval))))));
create policy answers_admin on public.answers for all to authenticated
  using (is_admin())
  with check (is_admin());
create policy players_admin on public.players for all to authenticated
  using (is_admin())
  with check (is_admin());
create policy rooms_public_read on public.rooms for select to anon, authenticated
  using ((last_active_at > (now() - '24:00:00'::interval)));
create policy rooms_admin on public.rooms for all to authenticated
  using (is_admin())
  with check (is_admin());
create policy room_players_public_read on public.room_players for select to anon, authenticated
  using ((EXISTS ( SELECT 1
   FROM rooms r
  WHERE ((r.id = room_players.room_id) AND (r.last_active_at > (now() - '24:00:00'::interval))))));
create policy room_players_admin on public.room_players for all to authenticated
  using (is_admin())
  with check (is_admin());
create policy rounds_public_read on public.rounds for select to anon, authenticated
  using ((EXISTS ( SELECT 1
   FROM rooms r
  WHERE ((r.id = rounds.room_id) AND (r.last_active_at > (now() - '24:00:00'::interval))))));
create policy rounds_admin on public.rounds for all to authenticated
  using (is_admin())
  with check (is_admin());
create policy quiz_entries_admin on public.quiz_entries for all to authenticated
  using (is_admin())
  with check (is_admin());
create policy round_secrets_admin on public.round_secrets for all to authenticated
  using (is_admin())
  with check (is_admin());

-- ── Permissions ─────────────────────────────────────────────────────────────

grant usage on schema public to anon, authenticated, service_role;

revoke all on public.quiz_entries from public, anon, authenticated, service_role;
grant references, trigger, maintain on public.quiz_entries to anon;
grant insert, select, update, delete, truncate, references, trigger, maintain on public.quiz_entries to authenticated;
grant insert, select, update, delete, truncate, references, trigger, maintain on public.quiz_entries to service_role;
revoke all on public.rooms from public, anon, authenticated, service_role;
grant select, references, trigger, maintain on public.rooms to anon;
grant insert, select, update, delete, truncate, references, trigger, maintain on public.rooms to authenticated;
grant insert, select, update, delete, truncate, references, trigger, maintain on public.rooms to service_role;
revoke all on public.players from public, anon, authenticated, service_role;
grant references, trigger, maintain on public.players to anon;
grant insert, select, update, delete, truncate, references, trigger, maintain on public.players to authenticated;
grant insert, select, update, delete, truncate, references, trigger, maintain on public.players to service_role;
revoke all on public.room_players from public, anon, authenticated, service_role;
grant select, references, trigger, maintain on public.room_players to anon;
grant insert, select, update, delete, truncate, references, trigger, maintain on public.room_players to authenticated;
grant insert, select, update, delete, truncate, references, trigger, maintain on public.room_players to service_role;
revoke all on public.rounds from public, anon, authenticated, service_role;
grant select, references, trigger, maintain on public.rounds to anon;
grant insert, select, update, delete, truncate, references, trigger, maintain on public.rounds to authenticated;
grant insert, select, update, delete, truncate, references, trigger, maintain on public.rounds to service_role;
revoke all on public.answers from public, anon, authenticated, service_role;
grant select, references, trigger, maintain on public.answers to anon;
grant insert, select, update, delete, truncate, references, trigger, maintain on public.answers to authenticated;
grant insert, select, update, delete, truncate, references, trigger, maintain on public.answers to service_role;
revoke all on public.app_admins from public, anon, authenticated, service_role;
grant insert, select, update, delete, truncate, references, trigger, maintain on public.app_admins to service_role;
revoke all on public.player_secrets from public, anon, authenticated, service_role;
grant insert, select, update, delete, truncate, references, trigger, maintain on public.player_secrets to service_role;
revoke all on public.round_secrets from public, anon, authenticated, service_role;
grant insert, select, update, delete, truncate, references, trigger, maintain on public.round_secrets to authenticated;
grant insert, select, update, delete, truncate, references, trigger, maintain on public.round_secrets to service_role;

revoke all on function public._create_round(uuid,integer,uuid[]) from public, anon, authenticated, service_role;
grant execute on function public._create_round(uuid,integer,uuid[]) to service_role;
revoke all on function public._finish_or_next(uuid,text) from public, anon, authenticated, service_role;
grant execute on function public._finish_or_next(uuid,text) to service_role;
revoke all on function public._player_room(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public._player_room(uuid,uuid) to service_role;
revoke all on function public.advance_room(uuid,text,uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.advance_room(uuid,text,uuid,text) to authenticated, service_role;
revoke all on function public.get_my_answer(uuid,uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_my_answer(uuid,uuid,uuid) to public, anon, authenticated, service_role;
revoke all on function public.is_admin() from public, anon, authenticated, service_role;
grant execute on function public.is_admin() to public, anon, authenticated, service_role;
revoke all on function public.join_room(text,text) from public, anon, authenticated, service_role;
grant execute on function public.join_room(text,text) to public, anon, authenticated, service_role;
revoke all on function public.player_set_ready(uuid,uuid,boolean) from public, anon, authenticated, service_role;
grant execute on function public.player_set_ready(uuid,uuid,boolean) to public, anon, authenticated, service_role;
revoke all on function public.player_set_total_rounds(uuid,uuid,integer) from public, anon, authenticated, service_role;
grant execute on function public.player_set_total_rounds(uuid,uuid,integer) to public, anon, authenticated, service_role;
revoke all on function public.player_vote_worthy(uuid,uuid,boolean) from public, anon, authenticated, service_role;
grant execute on function public.player_vote_worthy(uuid,uuid,boolean) to public, anon, authenticated, service_role;
revoke all on function public.reveal_round_secrets() from public, anon, authenticated, service_role;
grant execute on function public.reveal_round_secrets() to public, anon, authenticated, service_role;
revoke all on function public.server_now() from public, anon, authenticated, service_role;
grant execute on function public.server_now() to public, anon, authenticated, service_role;
revoke all on function public.start_game(uuid,integer,uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.start_game(uuid,integer,uuid,uuid) to public, anon, authenticated, service_role;
revoke all on function public.submit_answer(uuid,uuid,uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.submit_answer(uuid,uuid,uuid,text) to public, anon, authenticated, service_role;
revoke all on function public.touch_room() from public, anon, authenticated, service_role;
grant execute on function public.touch_room() to public, anon, authenticated, service_role;

-- ── Realtime ────────────────────────────────────────────────────────────────

alter publication supabase_realtime add table public.rooms;
alter publication supabase_realtime add table public.room_players;
alter publication supabase_realtime add table public.rounds;
alter publication supabase_realtime add table public.answers;
alter publication supabase_realtime add table public.quiz_entries;

notify pgrst, 'reload schema';
