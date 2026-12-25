-- The Gathering of the Muses, part 2 of 2: who brings their songs, the Divine Mix, the protected
-- list of a game's songs, and the Muse's Rule. Run it after 20261226100000_accounts_and_libraries.sql.
--
-- Screens of the version before keep working, also in the middle of a game: every function they call
-- still exists with the parameters they send.

-- ── What a room and its players may choose ──────────────────────────────────

alter table public.rooms
  -- divine: 30 to 50 % from the players' libraries. grand: none. friends: about 70 %.
  add column catalogue text not null default 'divine' check (catalogue in ('divine', 'grand', 'friends'));

alter table public.room_players
  add column account_id uuid references auth.users(id) on delete set null,
  -- "Bring your music to Olympus tonight?" Never assumed: false until this player says yes.
  add column contributes boolean not null default false;
create unique index room_players_one_account on public.room_players (room_id, account_id) where account_id is not null;

-- ── The songs of a game ─────────────────────────────────────────────────────
-- Drawn when the game starts and complete in itself: whatever happens to a library, an account or a
-- phone afterwards, the game stays as it is. No screen can read it; rounds are copied from it one by one.
-- Negative round numbers are songs that are drawn but have no place yet (only inside _draw_game).

create table public.game_songs (
  room_id uuid not null references public.rooms(id) on delete cascade,
  round_number integer not null,
  quiz_entry_id uuid not null,        -- as it was; the song may be deleted since
  song_id uuid,
  work_key text,
  artist_key text,
  title text,
  artist text,
  category text,
  youtube_video_id text not null,
  clip_start_seconds integer not null,
  clip_end_seconds integer not null,
  playback_mode text not null,
  prompt_text text not null,
  answer_options jsonb not null,
  correct_answer text not null,       -- the letter
  source text not null check (source in ('grand', 'personal')),
  contributor_player_id uuid,         -- players.id, only for personal songs
  contributor_name text,
  author_ids uuid[] not null default '{}', -- every account that has ever written this same question
  primary key (room_id, round_number)
);
alter table public.game_songs enable row level security; -- and no policy
revoke all on public.game_songs from public, anon, authenticated;
grant all on public.game_songs to service_role;

alter table public.answers
  add column points integer,          -- null only for answers from before this step
  -- Why the Muse's Rule applied: 'contributed' this song tonight, or 'authored' the same question before.
  add column rule text check (rule in ('contributed', 'authored'));

-- The one song that was chosen ahead is now part of the whole list.
drop table public.next_songs;
drop function public._pick_song(uuid, uuid[]);

-- Draws the songs for the rounds p_from … p_total. Never leaves out a round as long as there is any song.
create function public._draw_game(p_room_id uuid, p_total integer, p_from integer, p_avoid uuid[])
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_catalogue text := (select catalogue from public.rooms where id = p_room_id);
  v_need integer := p_total - p_from + 1;
  v_wanted integer := 0;    -- personal songs aimed at
  v_drawn integer := 0;
  v_personal integer := 0;
  -- What the game has already, to avoid the same song under another address or in another library.
  v_entries uuid[] := '{}'; v_songs uuid[] := '{}'; v_works text[] := '{}'; v_videos text[] := '{}';
  v_mbids text[] := '{}'; v_isrcs text[] := '{}'; v_artists text[] := '{}';
  v_old_songs uuid[]; v_old_videos text[];
  -- The contributors: player, name, account, songs drawn so far, nothing left on this level.
  v_players uuid[]; v_names text[]; v_accounts uuid[]; v_counts integer[]; v_dry boolean[];
  v_people integer;
  v_step record;
  v_who integer;
  e public.quiz_entries;
  s public.songs;
  -- Putting them in order.
  g public.game_songs;
  v_left integer; v_left_personal integer; v_run integer := 0; v_most integer;
  v_last uuid; v_recent text[] := '{}'; v_take text;
begin
  if v_need < 1 then return; end if;

  select coalesce(array_agg(x.player_id order by x.n), '{}'), coalesce(array_agg(x.nickname order by x.n), '{}'), coalesce(array_agg(x.account_id order by x.n), '{}')
    into v_players, v_names, v_accounts
  from (select rp.player_id, rp.nickname, rp.account_id, random() as n from public.room_players rp
        where v_catalogue <> 'grand' and rp.room_id = p_room_id and not rp.is_host and rp.removed_at is null and rp.contributes and rp.account_id is not null
          and exists (select 1 from public.quiz_entries q where q.owner_id = rp.account_id and public._playable(q))) x;
  v_people := cardinality(v_players);
  v_counts := array_fill(0, array[greatest(v_people, 1)]);
  if v_people > 0 then
    -- What is left after the comma is decided by chance: 7.5 songs are 7 in one game and 8 in the next.
    v_wanted := floor(v_need * case when v_catalogue = 'friends' then 0.70 when v_people = 1 then 0.30 when v_people = 2 then 0.40 when v_people = 3 then 0.45 else 0.50 end + random());
  end if;

  -- The songs of the game before, by any of their names.
  select coalesce(array_agg(q.song_id) filter (where q.song_id is not null), '{}'), coalesce(array_agg(q.youtube_video_id), '{}')
    into v_old_songs, v_old_videos from public.quiz_entries q where q.id = any (coalesce(p_avoid, '{}'));
  -- A list that begins in the middle of a game knows the rounds that were played.
  if p_from > 1 then
    select coalesce(array_agg(q.id), '{}'), coalesce(array_agg(q.song_id) filter (where q.song_id is not null), '{}'), coalesce(array_agg(q.youtube_video_id), '{}')
      into v_entries, v_songs, v_videos from public.rounds r join public.quiz_entries q on q.id = r.quiz_entry_id where r.room_id = p_room_id;
  end if;

  -- In this order until there are enough. Level 1: new tonight and not in the game before.
  -- 2: songs of the game before. 3: the same song with another question. 4: anything.
  for v_step in select * from (values
      (1, true, 1, v_wanted), (2, false, 1, v_need), (3, true, 1, v_need), (4, true, 2, v_wanted), (5, false, 2, v_need),
      (6, true, 2, v_need), (7, false, 3, v_need), (8, true, 3, v_need), (9, false, 4, v_need), (10, true, 4, v_need)) as t(n, personal, level, upto) order by n
  loop
    continue when v_step.personal and v_people = 0;
    v_dry := array_fill(false, array[greatest(v_people, 1)]);
    loop
      exit when v_drawn >= v_need or (v_step.personal and v_personal >= v_step.upto);
      v_who := null;
      if v_step.personal then
        -- Whoever has given the fewest is next; among equals chance decides. So shares stay equal,
        -- however large a library is, and what one cannot give the others do.
        select i into v_who from generate_series(1, v_people) i where not v_dry[i] order by v_counts[i], random() limit 1;
        exit when v_who is null;
      end if;

      select q.* into e from public.quiz_entries q left join public.songs w on w.id = q.song_id
      where q.is_active
        and case when v_who is null then q.owner_id is null else q.owner_id = v_accounts[v_who] and public._playable(q) end
        and (v_step.level >= 4 or q.id <> all (v_entries))
        and (v_step.level >= 3 or ((q.song_id is null or q.song_id <> all (v_songs)) and q.youtube_video_id <> all (v_videos)
             and (q.recording_mbid is null or q.recording_mbid <> all (v_mbids)) and not q.isrcs && v_isrcs))
        and (v_step.level >= 2 or ((q.song_id is null or q.song_id <> all (v_old_songs)) and q.youtube_video_id <> all (v_old_videos) and q.id <> all (coalesce(p_avoid, '{}'))))
      -- Rather no second version of a song, and rather an artist who has not been heard yet.
      order by coalesce(w.work_key = any (v_works), false), cardinality(array_positions(v_artists, w.artist_key)), random()
      limit 1;
      if not found then
        exit when v_who is null;
        v_dry[v_who] := true;
        continue;
      end if;

      s := null;
      select * into s from public.songs where id = e.song_id;
      v_drawn := v_drawn + 1;
      if v_who is not null then v_personal := v_personal + 1; v_counts[v_who] := v_counts[v_who] + 1; end if;
      v_entries := v_entries || e.id; v_videos := v_videos || e.youtube_video_id; v_isrcs := v_isrcs || e.isrcs;
      if e.song_id is not null then v_songs := v_songs || e.song_id; v_works := v_works || s.work_key; v_artists := v_artists || s.artist_key; end if;
      if e.recording_mbid is not null then v_mbids := v_mbids || e.recording_mbid; end if;

      insert into public.game_songs (room_id, round_number, quiz_entry_id, song_id, work_key, artist_key, title, artist, category, youtube_video_id,
          clip_start_seconds, clip_end_seconds, playback_mode, prompt_text, answer_options, correct_answer, source, contributor_player_id, contributor_name, author_ids)
        values (p_room_id, -v_drawn, e.id, e.song_id, s.work_key, s.artist_key, e.title, e.artist, e.category, e.youtube_video_id,
          e.clip_start_seconds, e.clip_end_seconds, e.playback_mode, e.prompt_text, e.answer_options, public._right_letter(e.answer_options, e.correct_answer),
          case when v_who is null then 'grand' else 'personal' end, case when v_who is not null then v_players[v_who] end, case when v_who is not null then v_names[v_who] end,
          -- The same question: about the same song, with the same right answer.
          array(select distinct a.account_id from public.authored_questions a
                where a.answer_key = e.answer_key and e.answer_key <> '' and (a.song_id = e.song_id or a.youtube_video_id = e.youtube_video_id)));
    end loop;
  end loop;
  if v_drawn = 0 then raise exception 'no_songs'; end if;

  -- The order: by chance, but personal songs spread over the evening, nobody's twice in a row while
  -- there is a choice, and the same artist not right after themselves.
  v_left := v_drawn; v_left_personal := v_personal;
  v_most := greatest(1, ceil(v_personal::numeric / (v_drawn - v_personal + 1))::integer);
  -- With exactly one possible pattern the order could be foreseen; then two in a row are allowed.
  if v_personal > 1 and v_personal::numeric / v_drawn > 0.4 and v_most = 1 then v_most := 2; end if;
  for i in 1 .. v_drawn loop
    v_take := case
      when v_left_personal = 0 then 'grand'
      when v_left_personal = v_left then 'personal'
      when v_run >= v_most then 'grand'
      when v_left_personal > (v_left - v_left_personal) * v_most then 'personal'
      when random() < v_left_personal::numeric / v_left then 'personal' else 'grand' end;
    select * into g from public.game_songs t
      where t.room_id = p_room_id and t.round_number < 0 and t.source = v_take
      order by coalesce(t.contributor_player_id = v_last, false), coalesce(t.artist_key = any (v_recent), false),
        -- Whoever still has many songs waiting comes a little earlier, so that nobody is left over at the end.
        (select count(*) from public.game_songs o where o.room_id = p_room_id and o.round_number < 0 and o.contributor_player_id = t.contributor_player_id) + 1.5 * random() desc
      limit 1;
    update public.game_songs set round_number = p_from + i - 1 where room_id = p_room_id and round_number = g.round_number;
    v_run := case when v_take = 'personal' then v_run + 1 else 0 end;
    v_left := v_left - 1;
    if v_take = 'personal' then v_left_personal := v_left_personal - 1; v_last := g.contributor_player_id; end if;
    v_recent := (array[g.artist_key] || v_recent)[1:3];
  end loop;
end $$;

-- The song of a round. A game that began before this step gets the rest of its list here.
create function public._game_song(p_room public.rooms, p_round_number integer)
returns public.game_songs language plpgsql security definer set search_path = public, pg_temp as $$
declare
  g public.game_songs;
begin
  select * into g from public.game_songs where room_id = p_room.id and round_number = p_round_number;
  if not found then
    delete from public.game_songs where room_id = p_room.id and round_number >= p_round_number;
    perform public._draw_game(p_room.id, greatest(coalesce(p_room.total_rounds, 5), p_round_number), p_round_number, p_room.previous_entry_ids);
    select * into g from public.game_songs where room_id = p_room.id and round_number = p_round_number;
    -- Fewer songs exist than rounds: begin again with the first.
    if not found then select * into g from public.game_songs where room_id = p_room.id order by random() limit 1; end if;
  end if;
  return g;
end $$;

create or replace function public._create_round(p_room_id uuid, p_round_number integer, p_avoid uuid[])
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  g public.game_songs;
  v_round_id uuid;
begin
  g := public._game_song((select r from public.rooms r where r.id = p_room_id), p_round_number);
  insert into public.rounds (room_id, round_number, quiz_entry_id, prompt_text, answer_options, clip_start_seconds, clip_end_seconds, playback_mode, entry_category, state)
    values (p_room_id, p_round_number, (select id from public.quiz_entries where id = g.quiz_entry_id), g.prompt_text, g.answer_options,
      g.clip_start_seconds, g.clip_end_seconds, g.playback_mode, g.category, 'clip_playing')
    returning id into v_round_id;
  insert into public.round_secrets (round_id, correct_answer, youtube_video_id, entry_title, entry_artist)
    values (v_round_id, g.correct_answer, g.youtube_video_id, g.title, g.artist);
  return v_round_id;
end $$;

-- For the TV: the clip after this one, or null. Not whose it is, nor anything about the question.
create or replace function public.host_next_song(p_room_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_room public.rooms := public._host_acts(p_room_id);
  g public.game_songs;
begin
  if v_room.status not in ('revealed', 'worthy_playing') or v_room.current_round_id is null
     or v_room.current_round_number >= coalesce(v_room.total_rounds, 5) then
    return null;
  end if;
  g := public._game_song(v_room, v_room.current_round_number + 1);
  return jsonb_build_object('after_round', v_room.current_round_id, 'youtube_video_id', g.youtube_video_id,
    'clip_start_seconds', g.clip_start_seconds, 'clip_end_seconds', g.clip_end_seconds, 'playback_mode', g.playback_mode);
end $$;

-- As before; new: the whole game is drawn here, from what the players have agreed to at this moment.
create or replace function public.start_game(p_room_id uuid, p_total_rounds integer default null, p_room_player_id uuid default null, p_secret uuid default null)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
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
  if not found or v_room.closed_at is not null then raise exception 'room_not_found'; end if;

  -- Someone else already started it (TV and phone pressed at once): do nothing.
  if not (v_room.status = 'lobby' or (v_is_host and v_room.status = 'finished')) then
    return json_build_object('started', false, 'status', v_room.status);
  end if;

  v_total := coalesce(p_total_rounds, v_room.total_rounds, 5);
  if v_total not in (5, 25, 50) then v_total := 5; end if;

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

-- ── Joining with an account ─────────────────────────────────────────────────

create function public._session_of(p_room_player_id uuid)
returns json language sql stable security definer set search_path = public, pg_temp as $$
  select json_build_object('room_id', r.id, 'room_code', r.code, 'player_id', rp.player_id, 'room_player_id', rp.id, 'nickname', rp.nickname, 'secret', s.secret)
  from public.room_players rp join public.rooms r on r.id = rp.room_id join public.player_secrets s on s.room_player_id = rp.id
  where rp.id = p_room_player_id;
$$;

-- As before for guests. A registered player is recognised: whoever is in this room already comes back
-- as the same player, on this phone, instead of taking a second place.
drop function public.enter_room(text, text);
create function public.enter_room(p_code text, p_nickname text, p_contribute boolean default false)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_nickname text := public._tidy_name(p_nickname);
  v_account uuid := public._account();
  v_room public.rooms;
  v_known public.room_players;
  v_player_id uuid;
  v_room_player_id uuid;
begin
  if char_length(v_nickname) < 2 or char_length(v_nickname) > 16 then raise exception 'nickname_invalid'; end if;
  v_room := public._find_room(p_code);
  if v_room.id is null then return json_build_object('error', 'room_not_found'); end if;

  if v_account is not null then
    select * into v_known from public.room_players where room_id = v_room.id and account_id = v_account;
    if found and v_known.removed_at is not null then -- the host decides about a return
      return json_build_object('error', 'nickname_taken', 'can_return', true, 'nickname', v_known.nickname);
    elsif found then
      insert into public.player_secrets (room_player_id) values (v_known.id) on conflict (room_player_id) do update set secret = gen_random_uuid();
      if v_room.status in ('lobby', 'finished') and p_contribute is not null then
        update public.room_players set contributes = p_contribute where id = v_known.id;
      end if;
      return public._session_of(v_known.id);
    end if;
  end if;

  select * into v_known from public.room_players where room_id = v_room.id and lower(nickname) = lower(v_nickname);
  if found then
    return json_build_object('error', 'nickname_taken', 'can_return', not v_known.is_host);
  end if;
  if public._players_in(v_room.id) >= 8 then return json_build_object('error', 'room_full'); end if;

  insert into public.players (nickname) values (v_nickname) returning id into v_player_id;
  insert into public.room_players (room_id, player_id, nickname, is_host, account_id, contributes)
    values (v_room.id, v_player_id, v_nickname, false, v_account, v_account is not null and coalesce(p_contribute, false)) returning id into v_room_player_id;
  insert into public.player_secrets (room_player_id) values (v_room_player_id);
  return public._session_of(v_room_player_id);
end $$;

-- A guest who signs in while waiting becomes a registered player. Not in the middle of a game: who
-- knows which question was settled when it began. Without an answer about their songs, the one from
-- before counts, and that was no.
create function public.player_sign_in(p_room_player_id uuid, p_secret uuid, p_contribute boolean default false)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_room public.rooms := public._player_acts(p_room_player_id, p_secret);
  v_account uuid := public._account();
begin
  if v_account is null or v_room.status not in ('lobby', 'finished') then return false; end if;
  if exists (select 1 from public.room_players where room_id = v_room.id and account_id = v_account and id <> p_room_player_id) then return false; end if;
  update public.room_players set account_id = v_account, contributes = coalesce(p_contribute, account_id is not null and contributes)
    where id = p_room_player_id and (account_id is null or account_id = v_account);
  return found;
end $$;

-- Between games everybody may change their mind; while one is played its songs are settled.
create function public.player_set_contribution(p_room_player_id uuid, p_secret uuid, p_contribute boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_room public.rooms := public._player_acts(p_room_player_id, p_secret);
begin
  if v_room.status not in ('lobby', 'finished') then raise exception 'game_running'; end if;
  update public.room_players set contributes = coalesce(p_contribute, false) where id = p_room_player_id and account_id is not null;
  if not found then raise exception 'no_account'; end if;
end $$;

create function public.host_set_catalogue(p_room_id uuid, p_catalogue text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._host_acts(p_room_id);
  if p_catalogue is null or p_catalogue not in ('divine', 'grand', 'friends') then raise exception 'catalogue_invalid'; end if;
  update public.rooms set catalogue = p_catalogue where id = p_room_id and status in ('lobby', 'finished');
end $$;

-- ── Points ──────────────────────────────────────────────────────────────────

-- The rule of the game, as it always was (lib/room.ts): 100 for a right answer and up to 50 for speed,
-- calculated with the same kind of numbers as in the browser, so that both agree to the last point.
-- The Muse's Rule: whoever brought or wrote the question gets half of the most there is to win, 75,
-- however fast they are.
create function public._points(p_ms bigint, p_clip_start integer, p_clip_end integer, p_ruled boolean)
returns integer language plpgsql immutable set search_path = public, pg_temp as $$
declare
  v_start integer := greatest(0, coalesce(p_clip_start, 0));
  v_window double precision := (greatest(5, greatest(v_start + 1, coalesce(p_clip_end, v_start + 15)) - v_start) + 6) * 1000 - 2000;
  v_ms double precision := greatest(0, p_ms);
begin
  if p_ruled then return 75; end if;
  if v_ms >= v_window then return 100; end if;
  return floor(floor((100::double precision + 50::double precision * (1 - v_ms / v_window)) * 100 + 0.5) / 100 + 0.5);
end $$;

create or replace function public.submit_answer(p_room_player_id uuid, p_secret uuid, p_round_id uuid, p_answer text)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_now timestamptz := clock_timestamp();  -- the moment it arrived, before waiting for anyone else
  v_room public.rooms;
  v_player public.room_players;
  v_letter text := upper(btrim(coalesce(p_answer, '')));
  v_existing public.answers;
  v_round public.rounds;
  g public.game_songs;
  v_ms bigint;
  v_rule text;
  v_right boolean;
begin
  v_room := public._player_acts(p_room_player_id, p_secret);
  select * into v_player from public.room_players where id = p_room_player_id;

  if v_letter !~ '^[A-D]$' then
    raise exception 'answer_invalid';
  end if;

  select * into v_existing from public.answers where round_id = p_round_id and player_id = v_player.player_id;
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

  -- Settled here, once and for all. Nothing a phone sends has any influence on it, and the phone is
  -- told neither the points nor the rule before the answer is revealed.
  select * into v_round from public.rounds where id = p_round_id;
  select * into g from public.game_songs where room_id = v_room.id and round_number = v_round.round_number;
  v_rule := case when g.contributor_player_id = v_player.player_id then 'contributed'
                 when v_player.account_id = any (g.author_ids) then 'authored' end;
  v_right := coalesce((select s.correct_answer = v_letter from public.round_secrets s where s.round_id = p_round_id), false);

  insert into public.answers (room_id, round_id, player_id, answer_text, answered_after_ms, points, rule)
  values (v_room.id, p_round_id, v_player.player_id, v_letter, v_ms,
    case when v_right then public._points(v_ms, v_round.clip_start_seconds, v_round.clip_end_seconds, v_rule is not null) else 0 end, v_rule)
  on conflict (round_id, player_id) do nothing;

  return json_build_object('accepted', true, 'answer_text', v_letter, 'answered_after_ms', v_ms);
end $$;

-- ── What the screens are told ───────────────────────────────────────────────
-- As in 20261224180000_lighter_readings.sql. New, and only once an answer is revealed: the points of
-- every answer, to its player why the Muse's Rule applied, and from whose library the song came. New while waiting for
-- a game: the host's choice of music and how many players bring theirs.

create or replace function public._room_picture(r public.rooms, p_host boolean, p_player_id uuid, p_round uuid, p_people text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  -- The finished rounds up to this number are on the screen already.
  v_from integer := coalesce((select d.round_number from public.rounds d where d.id = p_round and d.room_id = r.id and d.state = 'closed'), 0);
  v_players jsonb;
  v_people text;
begin
  select coalesce(jsonb_agg(jsonb_build_object('id', rp.id, 'player_id', rp.player_id, 'nickname', rp.nickname, 'is_ready', rp.is_ready,
      'worthy_vote', case when p_host or rp.player_id = p_player_id then rp.worthy_vote end,
      'removed', rp.removed_at is not null) order by rp.joined_at, rp.id), '[]')
    into v_players
  from public.room_players rp
  where rp.room_id = r.id and not rp.is_host and (rp.removed_at is null or (rp.in_results and r.status = 'finished'));
  v_people := left(md5(v_players::text), 12);

  return jsonb_build_object(
    'room', jsonb_build_object('id', r.id, 'code', r.code, 'status', r.status, 'current_round_id', r.current_round_id,
      'current_round_number', r.current_round_number, 'total_rounds', r.total_rounds, 'phase_started_at', r.phase_started_at,
      'phase_ends_at', r.phase_ends_at, 'last_active_at', r.last_active_at)
      || case when r.status in ('lobby', 'finished') then jsonb_build_object('catalogue', r.catalogue, 'libraries', (
           select count(*) from public.room_players rp where rp.room_id = r.id and rp.removed_at is null and rp.contributes and rp.account_id is not null)) else '{}'::jsonb end,
    'from', v_from,
    'people', v_people,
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
             || case when d.state in ('revealed', 'leaderboard', 'closed') then coalesce((select jsonb_build_object('library', g.contributor_name)
                  from public.game_songs g where g.room_id = r.id and g.round_number = d.round_number and g.source = 'personal'), '{}'::jsonb) else '{}'::jsonb end
           end order by d.round_number)
      -- The current round is always sent: the last one of a game is finished and still on the screen.
      from public.rounds d where d.room_id = r.id and (d.round_number > v_from or d.id = r.current_round_id)), '[]'),
    -- [round number, player, letter, milliseconds], and once revealed: points. Phones: revealed
    -- rounds, and their own answer, with the Muse's Rule if it applied to them.
    'answers', coalesce((
      select jsonb_agg(jsonb_build_array(d.round_number, a.player_id, a.answer_text, a.answered_after_ms)
        || case when d.state not in ('revealed', 'leaderboard', 'closed') then '[]'::jsonb
           when a.rule is null or a.player_id is distinct from p_player_id then jsonb_build_array(a.points) else jsonb_build_array(a.points, a.rule) end)
      from public.rounds d join public.answers a on a.round_id = d.id
      where d.room_id = r.id and d.round_number > v_from
        and (p_host or a.player_id = p_player_id or d.state in ('revealed', 'leaderboard', 'closed'))), '[]'))
    || case when p_people = v_people then '{}'::jsonb else jsonb_build_object('players', v_players) end;
end $$;

create or replace function public.player_state(p_room_player_id uuid, p_secret uuid, p_known bigint default null, p_round uuid default null, p_people text default null)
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
  return public._room_picture(r, false, p.player_id, p_round, p_people) || jsonb_build_object('revision', r.public_revision,
    -- Somebody else says they are this player; whoever really is should know.
    'claimed', exists (select 1 from public.return_requests q where q.room_player_id = p.id and q.status = 'pending' and q.created_at > now() - interval '10 minutes'))
    -- This player's own library, while the choice is still open.
    || case when p.account_id is null or r.status not in ('lobby', 'finished') then '{}'::jsonb else jsonb_build_object('mine', jsonb_build_object('contributes', p.contributes,
         'songs', (select count(*) from public.quiz_entries q where q.owner_id = p.account_id and public._playable(q)))) end;
end $$;

-- ── Permissions ─────────────────────────────────────────────────────────────

revoke all on function public._draw_game(uuid, integer, integer, uuid[]), public._game_song(public.rooms, integer), public._create_round(uuid, integer, uuid[]),
  public._session_of(uuid), public._points(bigint, integer, integer, boolean), public._room_picture(public.rooms, boolean, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.enter_room(text, text, boolean), public.player_sign_in(uuid, uuid, boolean), public.player_set_contribution(uuid, uuid, boolean), public.host_set_catalogue(uuid, text) from public;
grant execute on function public.enter_room(text, text, boolean), public.player_set_contribution(uuid, uuid, boolean) to anon, authenticated, service_role;
grant execute on function public.player_sign_in(uuid, uuid, boolean), public.host_set_catalogue(uuid, text) to authenticated, service_role;
revoke all on function public.player_sign_in(uuid, uuid, boolean), public.host_set_catalogue(uuid, text) from anon;

notify pgrst, 'reload schema';
