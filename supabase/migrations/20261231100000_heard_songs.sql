-- What a TV and the people with an account have already heard, across games, rooms and evenings.
-- A game takes what nobody present knows, and when that is used up, what was longest ago.
--
-- The time decides and not how often: a song added later would otherwise come back every evening
-- until it had caught up with the old ones.

create table public.heard_songs (
  -- The invisible guest pass of a TV, or the account of a player. Its memory goes with it.
  viewer_id uuid not null references auth.users(id) on delete cascade,
  quiz_entry_id uuid not null references public.quiz_entries(id) on delete cascade,
  heard_at timestamptz not null default now(),
  primary key (viewer_id, quiz_entry_id)
);
create index heard_songs_entry_idx on public.heard_songs (quiz_entry_id);
alter table public.heard_songs enable row level security; -- and no policy
revoke all on public.heard_songs from public, anon, authenticated;
grant all on public.heard_songs to service_role;

-- Written when the clip has been played: neither songs of a game that was left before, nor a video
-- that YouTube refused, count. Whoever comes later knows only what came after.
create function public.remember_heard()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.heard_songs (viewer_id, quiz_entry_id)
    select v.id, d.quiz_entry_id from public.rounds d cross join (
        select new.host_user_id as id where new.host_user_id is not null
        union select rp.account_id from public.room_players rp where rp.room_id = new.id and not rp.is_host and rp.removed_at is null and rp.account_id is not null
      ) v
    where d.id = new.current_round_id and d.quiz_entry_id is not null and exists (select 1 from auth.users u where u.id = v.id)
    order by v.id
  on conflict (viewer_id, quiz_entry_id) do update set heard_at = excluded.heard_at;
  return null;
end $$;
revoke all on function public.remember_heard() from public, anon, authenticated;
create trigger rooms_heard after update of status on public.rooms for each row
  when (new.status in ('answering', 'revealed') and old.status not in ('answering', 'revealed'))
  execute function public.remember_heard();

-- The games that were played before this memory existed.
insert into public.heard_songs (viewer_id, quiz_entry_id, heard_at)
  select v.id, d.quiz_entry_id, max(d.created_at) from public.rounds d join public.rooms r on r.id = d.room_id
    cross join lateral (select r.host_user_id as id union select rp.account_id from public.room_players rp where rp.room_id = r.id and not rp.is_host and rp.removed_at is null) v
    join auth.users u on u.id = v.id
  where d.quiz_entry_id is not null and d.state in ('answering', 'revealed', 'leaderboard', 'closed')
  group by v.id, d.quiz_entry_id;

-- As before (20261230100000_grand_is_nobodys.sql), with that memory: v_known, and the order of the choice.
create or replace function public._draw_game(p_room_id uuid, p_total integer, p_from integer, p_avoid uuid[])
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
  -- What this TV and these people know already: 1 longest ago … 4 most recently.
  v_known uuid[]; v_known_tier integer[];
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

  -- A song counts as known under any of its names, and as fresh as its last time with anybody here.
  -- Quarters rather than a strict order: otherwise every cycle would bring the same games again.
  with viewers as (
    select host_user_id as id from public.rooms where id = p_room_id and host_user_id is not null
    union select account_id from public.room_players where room_id = p_room_id and not is_host and removed_at is null and account_id is not null
  ), names as (
    select n.name, max(h.heard_at) as at from public.heard_songs h join viewers v on v.id = h.viewer_id join public.quiz_entries q on q.id = h.quiz_entry_id
      cross join lateral (values (q.song_id::text), (q.youtube_video_id)) as n(name) where n.name is not null group by n.name
  ), known as (
    select q.id, q.owner_id, max(n.at) as at from public.quiz_entries q join names n on n.name in (q.song_id::text, q.youtube_video_id)
      where q.is_active and (q.owner_id is null or q.owner_id = any (v_accounts)) group by q.id
  )
  select coalesce(array_agg(t.id), '{}'), coalesce(array_agg(t.tier), '{}') into v_known, v_known_tier
    from (select k.id, ntile(4) over (partition by k.owner_id order by k.at) as tier from known k) t;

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
        left join unnest(v_known, v_known_tier) as k(id, tier) on k.id = q.id
      where q.is_active
        and case when v_who is null then q.owner_id is null else q.owner_id = v_accounts[v_who] and public._playable(q) end
        and (v_step.level >= 4 or q.id <> all (v_entries))
        and (v_step.level >= 3 or ((q.song_id is null or q.song_id <> all (v_songs)) and q.youtube_video_id <> all (v_videos)
             and (q.recording_mbid is null or q.recording_mbid <> all (v_mbids)) and not q.isrcs && v_isrcs))
        and (v_step.level >= 2 or ((q.song_id is null or q.song_id <> all (v_old_songs)) and q.youtube_video_id <> all (v_old_videos) and q.id <> all (coalesce(p_avoid, '{}'))))
      -- Rather no second version of a song; what nobody here knows, then what was longest ago; and
      -- among those rather an artist who is not in the game yet.
      order by coalesce(w.work_key = any (v_works), false), coalesce(k.tier, 0), cardinality(array_positions(v_artists, w.artist_key)), random()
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
          -- The same question: about the same song, with the same right answer. The Grand Library belongs
          -- to nobody, so its songs count in full for everybody, also for whoever once wrote them.
          case when v_who is null then '{}'::uuid[] else array(select distinct a.account_id from public.authored_questions a
                where a.answer_key = e.answer_key and e.answer_key <> '' and (a.song_id = e.song_id or a.youtube_video_id = e.youtube_video_id)) end);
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
